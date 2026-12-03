"""WSGI entry for gunicorn: loads the project's own app.py from the release live.py chose.

Two settings differ from running the project on a laptop, both without touching its files:
- the connection string: config.py uses Windows sign-in (Trusted_Connection), which Linux has
  no account for, so it signs in to the local SQL Server with a password instead; and
- cookies: the portfolio shows the app inside a frame on another site, where browsers only
  keep cookies marked SameSite=None; Secure (and Partitioned for browsers that block
  third-party cookies), so the sign-in session and language choice stay remembered there.
"""
import json
import os
import re
import sys

state = json.load(open(os.environ.get('LIVE_STATE', '/data/current.json')))
os.environ['DB_NAME'] = state['db']
sys.path.insert(0, state['app'])
os.chdir(state['app'])  # the team runs `python app.py` from milestones/ms3

import config  # noqa: E402

PASSWORD = open('/opt/live/sa_password').read().strip()
config.Config.get_connection_string = classmethod(lambda cls: (
    f'DRIVER={{{cls.DB_DRIVER}}};SERVER=127.0.0.1;DATABASE={cls.DB_NAME};'
    f'UID=sa;PWD={PASSWORD};Encrypt=no;TrustServerCertificate=yes;'))

from app import app as flask_app  # noqa: E402

SAMESITE = re.compile(r';\s*SameSite=[^;]*', re.IGNORECASE)


def embeddable(v):
    return SAMESITE.sub('', v) + '; SameSite=None; Secure; Partitioned'


def app(environ, start_response):
    # Plain cookies for the local checks (http://localhost); frame-friendly ones on the public https site.
    if environ.get('HTTP_HOST', '').split(':')[0] in ('localhost', '127.0.0.1'):
        return flask_app(environ, start_response)

    def start(status, headers, exc_info=None):
        headers = [(k, embeddable(v) if k.lower() == 'set-cookie' else v) for k, v in headers]
        return start_response(status, headers, exc_info)
    return flask_app(environ, start)
