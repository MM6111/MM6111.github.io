"""Fails if the interactive parts stop working: project tabs, the game's popups and spoken events,
the Mishwar live page, and accessibility (axe) in states Lighthouse never sees (other tab, open popup).

    pip install playwright==1.63.0 && playwright install chromium
    npm i --no-save axe-core@4.10.3
    python3 tools/check_ui.py

Other sites are never asked: GitHub's API and the live app are answered with fixed replies,
so the result does not depend on the network.
"""
import functools
import http.server
import pathlib
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
AXE = (ROOT / 'node_modules/axe-core/axe.min.js').read_text()
problems = []


def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok:
        problems.append(what)


def axe(page, what):
    page.add_script_tag(content=AXE)
    found = page.evaluate("""async () => (await axe.run(document, {runOnly: ['wcag2a', 'wcag2aa']})).violations
        .filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id + ': ' + v.nodes[0].target)""")
    check(not found, f'axe, {what}' + (f': {found}' if found else ''))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
SITE = f'http://127.0.0.1:{server.server_port}'

with sync_playwright() as p:
    browser = p.chromium.launch()

    def page(app=None, **options):
        # bypass_csp: only so axe can be added to the page; the pages' own scripts still run as usual
        pg = browser.new_context(bypass_csp=True, **options).new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.errors = errors
        pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(SITE) else r.abort())
        pg.route('https://api.github.com/**', lambda r: r.fulfill(status=403, body='{}'))
        if app:
            pg.route('https://mishwar-live.vercel.app/**', app)
        return pg

    # Home: tabs by mouse and keyboard; the GitHub list keeps its written content when the API refuses.
    pg = page()
    pg.goto(SITE + '/')
    tabs = pg.get_by_role('tab')
    tabs.nth(1).click()
    check(tabs.nth(1).get_attribute('aria-selected') == 'true' and pg.locator('[role=tabpanel]:visible').count() == 1
          and pg.locator('#panel-doordash').is_visible(), 'a clicked tab shows its own panel only')
    pg.keyboard.press('ArrowRight')
    check(pg.evaluate('document.activeElement.id') == 'tab-restaurant' and pg.locator('#panel-restaurant').is_visible(),
          'ArrowRight moves to the next tab')
    pg.keyboard.press('End')
    check(pg.locator('#panel-filter').is_visible(), 'End selects the last tab')
    pg.keyboard.press('Home')
    check(pg.locator('#panel-magym').is_visible(), 'Home selects the first tab')
    pg.locator('#github').scroll_into_view_if_needed()
    pg.wait_for_timeout(500)
    check(pg.locator('#repo-list li').count() > 0, 'the repo list stays when GitHub refuses')
    check(not pg.errors, f'home has no script errors {pg.errors}')

    pg = page(reduced_motion='reduce')
    pg.goto(SITE + '/')
    check(pg.evaluate('getComputedStyle(document.documentElement).scrollBehavior') == 'auto',
          'reduced motion turns smooth scrolling off')
    # with motion off, axe sees final colours, not a fade caught halfway
    pg.get_by_role('tab').nth(2).click()
    axe(pg, 'home with another tab open')

    # Game: a popup closes with Escape and gives focus back; events reach screen readers.
    pg = page(viewport={'width': 1400, 'height': 900})
    pg.goto(SITE + '/projects/doordash/play/')
    pg.get_by_role('button', name='Instructions').click()
    pg.get_by_role('dialog', name='How to Play').wait_for()
    axe(pg, 'game with the How to Play popup open')
    pg.keyboard.press('Escape')
    check(pg.get_by_role('dialog', name='How to Play').count() == 0, 'Escape closes the popup')
    check(pg.evaluate('document.activeElement.textContent') == 'Instructions', 'focus goes back to the button that opened it')
    pg.keyboard.press('Escape')
    check(pg.url.endswith('/play/'), 'Escape leaves the game window open')
    pg.get_by_role('button', name='Play as SCARER').click()
    pg.get_by_role('button', name='Roll Dice').click()
    pg.wait_for_function("document.querySelectorAll('[role=log] p').length > 0", timeout=10000)
    check(True, 'a roll is spoken in the game events log')
    check(not pg.errors, f'game has no script errors {pg.errors}')

    # Live page: covered only when the app cannot be reached.
    for reachable in (True, False):
        pg = page(app=(lambda r: r.fulfill(status=200, body='<title>app</title>', content_type='text/html'))
                  if reachable else (lambda r: r.abort()))
        pg.goto(SITE + '/projects/mishwar/live/')
        pg.wait_for_timeout(1500)
        down = pg.locator('.starting.down').count() == 1
        check(down != reachable, 'live page ' + ('stays open when the app answers' if reachable
                                                  else 'says so when the app cannot be reached'))
        check(not pg.errors, f'live page has no script errors {pg.errors}')

    browser.close()
server.shutdown()
sys.exit(f'{len(problems)} problem(s)' if problems else 0)
