"""Runs the Mishwar web app for the portfolio and keeps it on the team commit the portfolio pins
(tools/magym-live/source.sha), from the team repository, Adam-Ahmed1/magym-logistics.

Starts SQL Server and gunicorn, then asks GitHub for the pinned commit every POLL seconds.
magym-live-follow.yml moves the pin only after a new team commit passes check.py, so a broken
push never reaches visitors. With PIN_URL set to empty it follows the team's newest commit
instead (check.py tests updates that way).
A new commit is built beside the running one: its code, its Python packages and a fresh
database from the project's own SQL files. It replaces the running version only if the
database builds without errors and the app answers; otherwise the running version stays.
Nothing in the project is changed: only the database name is chosen here, so two copies can
exist while one replaces the other.

    python live.py --bake   build the newest commit into the image (Dockerfile)
    python live.py          run the site (container start)
"""
import io
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import time
import urllib.request

import pyodbc

# the team repository (the workflow reads this line too)
REPO = os.environ.get('SOURCE_REPO', 'Adam-Ahmed1/magym-logistics')
BRANCH = os.environ.get('SOURCE_BRANCH', 'main')
POLL = int(os.environ.get('POLL_SECONDS', '20'))
PIN_URL = os.environ.get('PIN_URL', 'https://raw.githubusercontent.com/MM6111/mm6111.github.io/main/tools/magym-live/source.sha')
RETRY = 600
PORT = os.environ.get('PORT', '7860')
DATA = '/data'
RELEASES = f'{DATA}/releases'
STATE = f'{DATA}/current.json'
VENV_PY = '/opt/venv/bin/python'
HERE = os.path.dirname(os.path.abspath(__file__))

APP_DIR = 'milestones/ms3'
# The order a fresh server needs: the official Milestone 2 model creates the database,
# the seed fills it, Team_44.sql adds the Milestone 3 helpers the app calls.
SQL_FILES = ['milestones/ms2/official/ms2_model.sql',
             'milestones/ms2/official/seed_data.sql',
             'milestones/ms3/Team_44.sql']
PROJECT_DB = 'LocalDeliveryMarketplace_Team_44'
SLOTS = ('magym_a', 'magym_b')
GO_LINE = re.compile(r"^[ \t]*GO[ \t]*(?:--[^\r\n]*)?\r?$", re.IGNORECASE | re.MULTILINE)


def log(*parts):
    print('[live]', *parts, flush=True)


def sa_password():
    return open('/opt/live/sa_password').read().strip()


def connect(database='master'):
    return pyodbc.connect('DRIVER={ODBC Driver 18 for SQL Server};SERVER=127.0.0.1;'
                          f'DATABASE={database};UID=sa;PWD={sa_password()};'
                          'Encrypt=no;TrustServerCertificate=yes;', autocommit=True, timeout=10)


# ---------- SQL Server ----------

def start_sql_server():
    started = time.time()
    proc = subprocess.Popen(['/opt/mssql/bin/sqlservr'], stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    while time.time() - started < 180:
        if proc.poll() is not None:
            sys.exit(f'SQL Server stopped with code {proc.returncode}')
        try:
            conn = connect()
        except pyodbc.Error:
            time.sleep(0.1)  # a visitor may be waiting: notice it is up within a tenth of a second
            continue
        # The data is small; capping the buffer pool keeps SQL Server and the web app inside 2 GB.
        run_batch(conn, "EXEC sp_configure 'show advanced options', 1; RECONFIGURE; "
                        "EXEC sp_configure 'max server memory (MB)', 384; RECONFIGURE;")
        conn.close()
        log(f'SQL Server is up after {time.time() - started:.1f} s')
        return proc
    sys.exit('SQL Server did not start in 3 minutes')


def restart_sql_server(proc):
    """Building a database leaves SQL Server holding memory it does not give back: on Linux it
    sizes itself for at least 2 GB, the whole instance here. A restart returns it; serve.py makes
    requests wait the few seconds instead of failing."""
    proc.terminate()
    proc.wait()
    return start_sql_server()


def read_sql(path):
    """Same decoding as the course grader (grader.py)."""
    raw = open(path, 'rb').read()
    if raw.startswith((b'\xff\xfe', b'\xfe\xff')):
        return raw.decode('utf-16').replace('\r\n', '\n')
    try:
        return raw.decode('utf-8-sig').replace('\r\n', '\n')
    except UnicodeDecodeError:
        return raw.decode('cp1252', errors='replace')


def batches(text):
    out, start, pos = [], 1, 0
    for m in GO_LINE.finditer(text):
        if text[pos:m.start()].strip():
            out.append((start, text[pos:m.start()]))
        start = text.count('\n', 0, m.end()) + 2
        pos = m.end()
    if text[pos:].strip():
        out.append((start, text[pos:]))
    return out


def run_batch(conn, sql):
    cur = conn.cursor()
    try:
        cur.execute(sql)
        while True:
            if cur.description:
                cur.fetchall()
            if not cur.nextset():
                break
    finally:
        cur.close()


def drop_db(conn, name):
    run_batch(conn, f"IF DB_ID('{name}') IS NOT NULL BEGIN "
                    f"ALTER DATABASE [{name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{name}]; END")


def build_db(release, name):
    """Fresh database `name` from the release's SQL files, like the grader: every batch must succeed."""
    conn = connect()
    try:
        drop_db(conn, name)
        for rel in SQL_FILES:
            text = read_sql(os.path.join(release, rel)).replace(PROJECT_DB, name)
            for line, sql in batches(text):
                try:
                    run_batch(conn, sql)
                except pyodbc.Error as e:
                    raise RuntimeError(f'{rel}, batch at line {line}: {e}') from None
            # seed_data.sql can switch execution off (SET NOEXEC ON); never carry that into the next file
            run_batch(conn, 'SET NOEXEC OFF')
    finally:
        conn.close()


# ---------- code ----------

def newest_sha():
    if PIN_URL:
        with urllib.request.urlopen(PIN_URL, timeout=30) as r:
            sha = r.read().decode().strip()
        if not re.fullmatch(r'[0-9a-f]{40}', sha):  # only a commit id may reach the download URL
            raise RuntimeError(f'pin is not a commit id: {sha[:60]!r}')
        return sha
    out = subprocess.run(['git', 'ls-remote', f'https://github.com/{REPO}', f'refs/heads/{BRANCH}'],
                         capture_output=True, text=True, timeout=30, check=True).stdout.split()
    if not out:
        raise RuntimeError(f'branch {BRANCH} not found in {REPO}')
    return out[0]


def fetch_release(sha):
    dest = f'{RELEASES}/{sha}'
    if os.path.isdir(dest):
        return dest
    url = f'https://codeload.github.com/{REPO}/tar.gz/{sha}'
    with urllib.request.urlopen(url, timeout=120) as r:
        data = r.read()
    tmp = dest + '.tmp'
    shutil.rmtree(tmp, ignore_errors=True)
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        tar.extractall(tmp, filter='data')
    (top,) = os.listdir(tmp)  # the archive holds one folder, <repo>-<sha>
    os.rename(os.path.join(tmp, top), dest)
    os.rmdir(tmp)
    return dest


def install_packages(release):
    subprocess.run(['uv', 'pip', 'install', '--quiet', '--python', VENV_PY,
                    '-r', os.path.join(release, APP_DIR, 'requirements.txt')], check=True, timeout=600)


def check_app(state_file):
    """Load the app exactly as gunicorn will and ask it for real pages; any error fails the update."""
    code = (
        "import os, serve, db\n"
        "db.query_all('SELECT TOP 1 zone_id FROM dbo.Zone')\n"
        "c = serve.flask_app.test_client()\n"
        "for path in ('/', '/login/customer'):\n"
        "    r = c.get(path)\n"
        "    assert r.status_code == 200, (path, r.status_code)\n"
    )
    subprocess.run([VENV_PY, '-c', code], cwd=HERE, env={**os.environ, 'LIVE_STATE': state_file},
                   check=True, timeout=120)


def write_state(path, state):
    tmp = path + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(state, f)
    os.replace(tmp, path)


def current_state():
    try:
        return json.load(open(STATE))
    except FileNotFoundError:
        return None


def prepare(sha):
    """Build `sha` next to the running version. Returns its state; the running version is untouched."""
    running = current_state()
    db_name = SLOTS[1] if running and running['db'] == SLOTS[0] else SLOTS[0]
    release = fetch_release(sha)
    install_packages(release)
    build_db(release, db_name)
    state = {'sha': sha, 'db': db_name, 'app': os.path.join(release, APP_DIR)}
    candidate = STATE + '.candidate'
    write_state(candidate, state)
    check_app(candidate)
    return state


def cleanup(keep):
    for name in os.listdir(RELEASES):
        if name not in keep:
            shutil.rmtree(os.path.join(RELEASES, name), ignore_errors=True)


# ---------- web server ----------

def start_gunicorn():
    return subprocess.Popen(['/opt/venv/bin/gunicorn', '--bind', f'0.0.0.0:{PORT}', '--chdir', HERE,
                             '--workers', '1', '--threads', '8', '--worker-class', 'gthread',
                             '--timeout', '60', '--graceful-timeout', '30', '--access-logfile', '-',
                             'serve:app'])


def main():
    os.makedirs(RELEASES, exist_ok=True)
    os.environ.setdefault('SECRET_KEY', os.urandom(32).hex())
    # A start is a visitor waiting: load the baked app while SQL Server boots, not after.
    # serve.py holds requests until SQL Server takes connections.
    web = start_gunicorn() if '--bake' not in sys.argv and current_state() else None
    sql = start_sql_server()

    if '--bake' in sys.argv:
        state = prepare(os.environ.get('BAKE_SHA') or newest_sha())
        write_state(STATE, state)
        log('baked', state['sha'])
        sql.terminate()
        sql.wait()
        return

    if web is None:  # image without a baked version
        write_state(STATE, prepare(newest_sha()))
        web = start_gunicorn()
    log('serving', current_state()['sha'])

    procs = {'sql': sql, 'web': web}

    def stop(*_):
        for p in procs.values():
            p.terminate()
        for p in procs.values():
            p.wait()
        sys.exit(0)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)

    failed = {}  # commit -> when it failed; retried every RETRY seconds in case the cause was passing
    while True:
        for name, p in procs.items():
            if p.poll() is not None:
                sys.exit(f'{name} stopped with code {p.returncode}')
        sha = None
        try:
            sha = newest_sha()
            running = current_state()
            if sha != running['sha'] and time.time() - failed.get(sha, 0) > RETRY:
                log('new commit', sha, '- building')
                state = prepare(sha)
                write_state(STATE, state)
                web.send_signal(signal.SIGHUP)  # new workers load the new code; old ones finish their requests
                log('now serving', sha)
                time.sleep(35)  # gunicorn's graceful timeout, so no request still uses the old database
                conn = connect()
                drop_db(conn, running['db'])
                conn.close()
                procs['sql'] = restart_sql_server(procs['sql'])
                cleanup({sha})
                log('update done', sha)
        except Exception as e:  # keep serving the running version whatever went wrong
            log('update skipped:', e)
            if sha:
                failed[sha] = time.time()
        time.sleep(POLL)


if __name__ == '__main__':
    main()
