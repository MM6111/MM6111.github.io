"""WSGI entry for gunicorn: loads the project's own app.py from the release live.py chose.

Three things differ from running the project on a laptop, all without touching its files:
- the connection string: config.py uses Windows sign-in (Trusted_Connection), which Linux has
  no account for, so it signs in to the local SQL Server with a password instead;
- cookies: the portfolio shows the app inside a frame on another site, where browsers only
  keep cookies marked SameSite=None; Secure (and Partitioned for browsers that block
  third-party cookies), so the sign-in session and language choice stay remembered there; and
- a connection to SQL Server waits up to 30 seconds for it: live.py starts the app while SQL Server
  is still booting, and restarts SQL Server after an update.
Three more additions, outside the project's code: every url_for('static', ...) gets ?v=<hash of the file>,
so browsers and Vercel's CDN keep those files for a year and a changed file is fetched at once
under its new address; pages for visitors without cookies are kept by Vercel's CDN (served at
once, refreshed in the background); and /__wake answers 204, so the portfolio can start a
sleeping instance early.
"""
import hashlib
import json
import os
import re
import sys
import time
from urllib.parse import parse_qs

from werkzeug.security import safe_join

state = json.load(open(os.environ.get('LIVE_STATE', '/data/current.json')))
os.environ['DB_NAME'] = state['db']
sys.path.insert(0, state['app'])
os.chdir(state['app'])  # the team runs `python app.py` from milestones/ms3

import config  # noqa: E402

PASSWORD = open('/opt/live/sa_password').read().strip()
config.Config.get_connection_string = classmethod(lambda cls: (
    f'DRIVER={{{cls.DB_DRIVER}}};SERVER=127.0.0.1;DATABASE={cls.DB_NAME};'
    f'UID=sa;PWD={PASSWORD};Encrypt=no;TrustServerCertificate=yes;'))

import db  # noqa: E402
import pyodbc  # noqa: E402

open_connection = db.get_connection


def get_connection():
    # live.py restarts SQL Server after an update; wait for it rather than fail the request
    for _ in range(120):
        try:
            return open_connection()
        except pyodbc.Error:
            time.sleep(0.25)
    return open_connection()


db.get_connection = get_connection

from app import app as flask_app  # noqa: E402

file_hashes = {}  # a release's files never change, so each is hashed once


def file_hash(name):
    if name not in file_hashes:
        try:
            with open(safe_join(flask_app.static_folder, name) or '', 'rb') as f:
                file_hashes[name] = hashlib.sha256(f.read()).hexdigest()[:12]
        except OSError:
            return None  # not cached, so made-up addresses cannot grow the dict
    return file_hashes[name]


@flask_app.url_defaults
def static_version(endpoint, values):
    if endpoint == 'static' and 'v' not in values and 'filename' in values and file_hash(values['filename']):
        values['v'] = file_hash(values['filename'])


SAMESITE = re.compile(r';\s*SameSite=[^;]*', re.IGNORECASE)


def embeddable(v):
    return SAMESITE.sub('', v) + '; SameSite=None; Secure; Partitioned'


# SameSite=None cookies go along with requests that other sites start, and the project has no
# CSRF tokens, so a form or fetch from another site could act as the signed-in visitor.
# Browsers say where a request comes from (Sec-Fetch-Site, Origin); only same-origin may change things.
def same_origin(environ):
    if environ.get('REQUEST_METHOD') in ('GET', 'HEAD', 'OPTIONS'):
        return True
    site, origin = environ.get('HTTP_SEC_FETCH_SITE'), environ.get('HTTP_ORIGIN')
    if site:
        return site == 'same-origin'
    if origin:
        hosts = {environ.get('HTTP_HOST'), environ.get('HTTP_X_FORWARDED_HOST')}
        return origin.startswith('https://') and origin[len('https://'):] in hosts
    return True  # not a browser, so no visitor's cookies to misuse


# Only the portfolio may frame the app; nosniff and the referrer policy cost nothing.
SECURITY_HEADERS = [
    ('Content-Security-Policy', "frame-ancestors 'self' https://mm6111.github.io"),
    ('X-Content-Type-Options', 'nosniff'),
    ('Referrer-Policy', 'strict-origin-when-cross-origin'),
]


def app(environ, start_response):
    path = environ.get('PATH_INFO', '')
    if path == '/__wake':
        # The portfolio calls this when a visitor is likely to open the app, so a sleeping
        # instance boots while they are still reading. Answers once SQL Server takes connections.
        try:
            get_connection().close()
        except pyodbc.Error:
            pass
        start_response('204 No Content', [('Cache-Control', 'no-store')])
        return [b'']
    # Plain cookies for the local checks (http://localhost); frame-friendly ones on the public https site.
    if environ.get('HTTP_HOST', '').split(':')[0] in ('localhost', '127.0.0.1'):
        return flask_app(environ, start_response)
    if not same_origin(environ):
        start_response('403 Forbidden', [('Content-Type', 'text/plain'), ('Cache-Control', 'no-store')] + SECURITY_HEADERS)
        return [b'Requests that change data must come from the app itself.']

    # vercel.json sends visitors without cookies (signed out, default language) to /__anon/...:
    # they all get the same page, so Vercel's CDN keeps it under that address. The first page
    # then opens at once even while the instance sleeps, and the CDN's background refresh wakes
    # it. Visitors with cookies never reach /__anon, so they never get the shared copy.
    # (Vary: Cookie would do the same, but Vercel's CDN does not cache responses that carry it.)
    shareable = False
    if path.startswith('/__anon/'):
        path = environ['PATH_INFO'] = path[len('/__anon'):]
        shareable = environ.get('REQUEST_METHOD') in ('GET', 'HEAD') and not environ.get('HTTP_COOKIE')
    static = path.startswith('/static/')
    # Only when the asked-for version is this instance's file: during an update another
    # instance may still hold the old one, which must not be kept under the new address.
    versioned = static and 'v=' in environ.get('QUERY_STRING', '') and parse_qs(environ.get('QUERY_STRING', '')).get('v') == [file_hash(path[len('/static/'):])]

    def start(status, headers, exc_info=None):
        headers = [(k, embeddable(v) if k.lower() == 'set-cookie' else v) for k, v in headers] + SECURITY_HEADERS
        if static and status.startswith('200'):
            # Versioned files (?v=<hash>) never change under their address: browsers and Vercel's
            # CDN keep them a year, so a visit asks the instance only for the page itself.
            # The few addresses written by hand (the service worker's icon) keep 5 minutes.
            headers = [(k, v) for k, v in headers if k.lower() != 'cache-control']
            headers.append(('Cache-Control', 'public, max-age=31536000, immutable' if versioned
                            else 'public, max-age=300, s-maxage=300'))
        names = {k.lower() for k, _ in headers}
        if (shareable and status.startswith('200') and 'set-cookie' not in names
                and dict((k.lower(), v) for k, v in headers).get('content-type', '').startswith('text/html')):
            headers = [(k, v) for k, v in headers if k.lower() != 'vary']
            headers.append(('Vercel-CDN-Cache-Control', 's-maxage=60, stale-while-revalidate=31536000'))
        return start_response(status, headers, exc_info)
    return flask_app(environ, start)
