"""Screenshots of the browser version of DooRDasH for its project page.

    python3 -m http.server 8080        # from the repository root
    python3 tools/doordash-shot/shot.py

Saves assets/img/doordash/<name>.webp (1440 wide) and <name>-720.webp. Dice are random,
so the script plays until each scene happens.
"""
import io
import pathlib

from PIL import Image
from playwright.sync_api import sync_playwright

URL = 'http://localhost:8080/projects/doordash/play/'
OUT = pathlib.Path(__file__).resolve().parents[2] / 'assets/img/doordash'
OUT.mkdir(parents=True, exist_ok=True)
CLIP = None  # the game window's box on the board screen


def popups(pg):
    return pg.query_selector_all('.fx-window:not(.main)')


def window_box(pg):
    r = pg.evaluate("document.querySelector('.fx-window.main').getBoundingClientRect().toJSON()")
    return {k: r[k] for k in ('x', 'y', 'width', 'height')}


def save(pg, name, own=False):
    """own: clip to the window as it is now (the menu and victory windows are wider)."""
    png = pg.screenshot(clip=window_box(pg) if own else CLIP)
    img = Image.open(io.BytesIO(png)).convert('RGB')
    w = 1440
    img.resize((w, round(img.height * w / img.width)), Image.LANCZOS).save(OUT / f'{name}.webp', quality=82, method=6)
    img.resize((w // 2, round(img.height * w / 2 / img.width)), Image.LANCZOS).save(OUT / f'{name}-720.webp', quality=84, method=6)
    print('saved', name)


def start(pg, side):
    pg.goto(URL)
    pg.wait_for_selector('text=Play as SCARER')
    pg.evaluate('document.fonts.ready')
    pg.wait_for_timeout(1500)
    pg.click(f'text=Play as {side}')
    pg.wait_for_timeout(1800)


def player(pg):
    return pg.evaluate("document.querySelector('.fx-window.main').innerText")


def roll(pg):
    """One roll, closing any popup first. Returns the popups seen after it."""
    for p in popups(pg):
        p.query_selector_all('button')[-1].click()
        pg.wait_for_timeout(900)
    btn = pg.query_selector('text=Roll Dice')
    if not btn or btn.is_disabled():
        pg.wait_for_timeout(1500)
        return []
    btn.click()
    pg.wait_for_timeout(3200)
    return popups(pg)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--font-render-hinting=none'])
    pg = b.new_page(viewport={'width': 1600, 'height': 1000}, device_scale_factor=2)

    # The menu, and the window box used for every shot.
    pg.goto(URL)
    pg.wait_for_selector('text=Play as SCARER')
    pg.evaluate('document.fonts.ready')
    pg.wait_for_timeout(2000)
    start(pg, 'SCARER')
    CLIP = window_box(pg)
    pg.goto(URL)
    pg.wait_for_selector('text=Play as SCARER')
    pg.wait_for_timeout(2500)
    save(pg, 'menu', own=True)

    # Mid-game: both monsters moved, a card drawn, a full log.
    while True:
        start(pg, 'SCARER')
        for _ in range(16):
            roll(pg)
        t = player(pg)
        if not popups(pg) and 'Last Card Drawn\nNone' not in t and t.count('Current Position: 0') == 0:
            save(pg, 'mid-game')
            break

    # A power-up in use: Focus Mode leaves a badge with the moves left.
    while True:
        start(pg, 'LAUGHER')
        if '(MultiTasker)' in player(pg).split('OPPONENT')[0]:
            break
    pg.keyboard.press('e')
    pg.wait_for_timeout(600)
    pg.click('text=Use Power Up')
    pg.wait_for_timeout(2500)
    save(pg, 'power-up')

    # Energy Freeze: the opponent's turn is skipped.
    done = False
    while not done:
        while True:
            start(pg, 'SCARER')
            if '(Dynamo)' in player(pg).split('OPPONENT')[0]:
                break
        pg.keyboard.press('e')
        pg.wait_for_timeout(600)
        pg.click('text=Use Power Up')
        pg.wait_for_timeout(2000)
        for _ in range(3):
            roll(pg)
            pg.wait_for_timeout(1500)
            if any('frozen' in x.inner_text() for x in popups(pg)):
                save(pg, 'frozen')
                done = True
                break

    # The victory screen, through the W and E test keys.
    start(pg, 'LAUGHER')
    for k in 'eew':
        pg.keyboard.press(k)
        pg.wait_for_timeout(700)
    pg.wait_for_selector('text=WINS!')
    pg.wait_for_timeout(2000)
    save(pg, 'victory', own=True)
    b.close()
