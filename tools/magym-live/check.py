"""Checks a running live container (http://localhost:7860) before it is published.

1. The container was built one commit behind main: it must move to main by itself while
   the site keeps answering every request.
2. Every role signs in with a seed account and opens every page it can reach by links;
   no page may fail with a server error.
3. Static files are linked as /static/...?v=<hash> and cached for a year on the public site,
   and /__wake answers. On the public site, requests that change data from other sites are refused.
4. Prints how fast the container started and how fast the landing page answers.

    python check.py <sha of main>
"""
import http.cookiejar
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

BASE = 'http://localhost:7860'
ACCOUNTS = [('admin', 'mona.hassan', 'Pass@001'), ('partner', 'tarek.fouad', 'Pass@004'),
            ('rider', 'ali.ibrahim', 'Pass@012'), ('customer', 'ahmed.salem', 'Pass@017')]
SKIP = ('/logout', '/lang/', '/static/')
problems = []


def opener():
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def get(op, path, data=None):
    try:
        r = op.open(BASE + path, data=urllib.parse.urlencode(data).encode() if data else None, timeout=30)
        return r.status, r.geturl(), r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.geturl(), e.read().decode('utf-8', 'replace')


def wait_up():
    start = time.time()
    for _ in range(3000):
        try:
            if get(opener(), '/')[0] == 200:
                print(f'::notice::first page {time.time() - start:.1f} s after the container started')
                return
        except OSError:
            pass
        time.sleep(0.1)
    sys.exit('::error::The site did not answer within 5 minutes')


def crawl(op, start, limit=250):
    seen, queue, n = set(), [start], 0
    while queue and n < limit:
        path = queue.pop(0)
        if path in seen:
            continue
        seen.add(path)
        try:
            status, _, body = get(op, path)
        except OSError as e:
            problems.append(f'{path}: {e}')
            continue
        n += 1
        if status >= 500:
            problems.append(f'{status} on {path}')
        for href in re.findall(r'href="(/[^"#]*)"', body):
            href = href.replace('&amp;', '&')
            if not href.startswith(SKIP) and href not in seen:
                queue.append(href)
    return n


def check_pages():
    op = opener()
    for path in ('/', '/register/customer', '/login/admin'):
        status = get(op, path)[0]
        if status != 200:
            problems.append(f'{status} on {path} (signed out)')
    get(op, '/lang/ar')
    status, _, body = get(op, '/')
    if status != 200 or 'dir="rtl"' not in body:
        problems.append('Arabic landing page did not render right to left')
    for role, user, password in ACCOUNTS:
        op = opener()
        status, url, _ = get(op, f'/login/{role}', {'username': user, 'password': password})
        path = urllib.parse.urlparse(url).path
        if status != 200 or not path.startswith(f'/{role}'):
            problems.append(f'{role} sign-in ended on {path} ({status})')
            continue
        print(f'::notice::{role}: opened {crawl(op, path)} pages')


def check_cache():
    """Static links carry ?v=<hash>; on the public site (any other Host) that file is kept a year."""
    body = get(opener(), '/')[2]
    links = re.findall(r'"(/static/[^"?]+\?v=[0-9a-f]{12})"', body)
    if not links:
        problems.append('the landing page links no versioned static file')
        return
    for path, want in ((links[0], 'immutable'), (links[0].split('?')[0], 'max-age=300')):
        r = urllib.request.urlopen(urllib.request.Request(BASE + path, headers={'Host': 'mishwar-live.vercel.app'}), timeout=30)
        if want not in r.headers.get('Cache-Control', ''):
            problems.append(f'{path}: Cache-Control {r.headers.get("Cache-Control")!r}, expected {want}')
    # /__anon/ (where vercel.json sends visitors without cookies) may be kept by the CDN and is
    # the landing page; with a cookie, or at the plain address, never
    for path, cookie, want in (('/__anon/', '', True), ('/__anon/', 'magym_lang=ar', False), ('/', '', False)):
        req = urllib.request.Request(BASE + path, headers={'Host': 'mishwar-live.vercel.app', **({'Cookie': cookie} if cookie else {})})
        r = urllib.request.urlopen(req, timeout=30)
        body = r.read().decode('utf-8', 'replace')
        if bool(r.headers.get('Vercel-CDN-Cache-Control')) != want or '<html' not in body:
            problems.append(f'{path} with cookie {cookie!r}: Vercel-CDN-Cache-Control {r.headers.get("Vercel-CDN-Cache-Control")!r}')
        if cookie and 'dir="rtl"' not in body:
            problems.append(f'{path} with the Arabic cookie did not render Arabic')
    if get(opener(), '/__wake')[0] != 204:
        problems.append('/__wake did not answer 204')


def check_security():
    """On the public site a sign-in started by another site is refused, the app's own goes through,
    and every answer says only the portfolio may frame it."""
    role, user, password = ACCOUNTS[-1]
    form = urllib.parse.urlencode({'username': user, 'password': password}).encode()
    for headers, want in (({'Sec-Fetch-Site': 'cross-site', 'Origin': 'https://evil.example'}, 403),
                          ({'Origin': 'https://evil.example'}, 403),
                          ({'Sec-Fetch-Site': 'same-origin', 'Origin': 'https://mishwar-live.vercel.app'}, 200)):
        req = urllib.request.Request(BASE + f'/login/{role}', data=form, headers={'Host': 'mishwar-live.vercel.app', **headers})
        try:
            r = opener().open(req, timeout=30)
            status, csp = r.status, r.headers.get('Content-Security-Policy', '')
        except urllib.error.HTTPError as e:
            status, csp = e.code, e.headers.get('Content-Security-Policy', '')
        if status != want or 'frame-ancestors' not in csp:
            problems.append(f'sign-in with {headers}: {status} (expected {want}), CSP {csp!r}')


def check_update(main_sha):
    """Four clients hit the site nonstop while the container moves to main; every answer must be 200."""
    done, results = threading.Event(), []

    def hammer():
        op = opener()
        while not done.is_set():
            try:
                results.append(get(op, '/')[0])
            except OSError as e:
                results.append(str(e))

    clients = [threading.Thread(target=hammer) for _ in range(4)]
    for c in clients:
        c.start()
    deadline = time.time() + 600
    try:
        while time.time() < deadline:
            logs = subprocess.run(['docker', 'logs', 'live'], capture_output=True, text=True).stdout
            if f'update done {main_sha}' in logs:  # swapped, old database dropped, SQL Server restarted
                time.sleep(5)
                break
            if 'update skipped' in logs:
                problems.append('update failed: ' + logs[logs.index('update skipped'):][:300])
                return
            time.sleep(0.5)
        else:
            problems.append('the container did not move to main within 10 minutes')
            return
    finally:
        done.set()
        for c in clients:
            c.join()
    failures = [r for r in results if r != 200]
    if failures:
        problems.append(f'{len(failures)} of {len(results)} requests failed during the update: {failures[:3]}')
    print(f'::notice::update to {main_sha[:7]}: {len(results)} requests during the switch, {len(failures)} failed')


def memory(label):
    """Note the container's memory, so a 2 GB problem shows where it starts."""
    out = subprocess.run(['docker', 'exec', 'live', 'sh', '-c',
                          "ps -eo rss,comm --sort=-rss | head -4 | tr '\\n' ' '; "
                          "grep '^anon ' /sys/fs/cgroup/memory.stat"], capture_output=True, text=True).stdout
    clerks = subprocess.run(['docker', 'exec', 'live', '/opt/venv/bin/python', '-c',
                             "import live; c=live.connect(); print(c.execute(\"SELECT (SELECT physical_memory_kb/1024 FROM sys.dm_os_sys_info), "
                             "(SELECT committed_kb/1024 FROM sys.dm_os_sys_info), (SELECT committed_target_kb/1024 FROM sys.dm_os_sys_info), "
                             "(SELECT STRING_AGG(type + ':' + CAST(mb AS varchar), ' ') FROM (SELECT TOP 5 type, SUM(pages_kb)/1024 mb "
                             "FROM sys.dm_os_memory_clerks GROUP BY type ORDER BY 2 DESC) t)\").fetchone())"],
                            capture_output=True, text=True)
    print(f'::notice::memory {label}: {out.strip()} | sql (physical, committed, target MB, clerks): {clerks.stdout.strip() or clerks.stderr[-200:]}')


def check_speed():
    op = opener()
    times = []
    for _ in range(20):
        t = time.perf_counter()
        get(op, '/')
        times.append(time.perf_counter() - t)
    times.sort()
    print(f'::notice::landing page: median {times[10] * 1000:.0f} ms, slowest {times[-1] * 1000:.0f} ms')


wait_up()
memory('after start')
check_update(sys.argv[1])
memory('after update')
check_pages()
check_cache()
check_security()
memory('after pages')
check_speed()
for p in problems[:20]:
    print(f'::error::{p}')
sys.exit(1 if problems else 0)
