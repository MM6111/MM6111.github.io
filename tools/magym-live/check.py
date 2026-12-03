"""Checks a running live container (http://localhost:7860) before it is published.

1. The container was built one commit behind main: it must move to main by itself while
   the site keeps answering every request.
2. Every role signs in with a seed account and opens every page it can reach by links;
   no page may fail with a server error.
3. Prints how fast the landing page answers.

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
    for _ in range(300):
        try:
            if get(opener(), '/')[0] == 200:
                return
        except OSError:
            pass
        time.sleep(1)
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
            if f'now serving {main_sha}' in logs:
                time.sleep(5)  # old workers finish, new ones take over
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
check_update(sys.argv[1])
check_pages()
check_speed()
for p in problems[:20]:
    print(f'::error::{p}')
sys.exit(1 if problems else 0)
