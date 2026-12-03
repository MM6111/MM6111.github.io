"""WSGI entry for gunicorn: loads the project's own app.py from the release live.py chose.

Three things differ from running the project on a laptop, all without touching its files:
- the connection string: config.py uses Windows sign-in (Trusted_Connection), which Linux has
  no account for, so it signs in to the local SQL Server with a password instead;
- cookies: the portfolio shows the app inside a frame on another site, where browsers only
  keep cookies marked SameSite=None; Secure (and Partitioned for browsers that block
  third-party cookies), so the sign-in session and language choice stay remembered there; and
- a connection to SQL Server waits up to 30 seconds for it, because live.py restarts it after an update.
On the public site the CSS and scripts are also cached for 5 minutes by Vercel's CDN.
"""
import json
import os
import re
import sys
import time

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
    for _ in range(30):
        try:
            return open_connection()
        except pyodbc.Error:
            time.sleep(1)
    return open_connection()


db.get_connection = get_connection

from app import app as flask_app  # noqa: E402

SAMESITE = re.compile(r';\s*SameSite=[^;]*', re.IGNORECASE)


def embeddable(v):
    return SAMESITE.sub('', v) + '; SameSite=None; Secure; Partitioned'


def app(environ, start_response):
    # Plain cookies for the local checks (http://localhost); frame-friendly ones on the public https site.
    if environ.get('HTTP_HOST', '').split(':')[0] in ('localhost', '127.0.0.1'):
        return flask_app(environ, start_response)

    static = environ.get('PATH_INFO', '').startswith('/static/')

    def start(status, headers, exc_info=None):
        headers = [(k, embeddable(v) if k.lower() == 'set-cookie' else v) for k, v in headers]
        if static and status.startswith('200'):
            # Let Vercel's CDN serve the CSS and scripts for 5 minutes, so a visit is fast and
            # does not wake extra instances; a changed file shows within those 5 minutes.
            headers = [(k, v) for k, v in headers if k.lower() != 'cache-control']
            headers.append(('Cache-Control', 'public, max-age=300, s-maxage=300'))
        return start_response(status, headers, exc_info)
    return flask_app(environ, start)
