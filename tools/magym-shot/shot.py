"""Screenshots of the live Mishwar app for the portfolio.

- assets/img/magym-app.webp (1440 x 1080) and magym-app-720.webp: the landing page, for the
  home page tab and the top of the project page.
- assets/img/mishwar/<name>.webp (1440 x 900) and <name>-720.webp: signed-in pages for the
  project page, listed in PAGES below.

Run by .github/workflows/magym-shot.yml; it needs network access to the app. The seed
accounts are the public ones from the team's seed_data.sql.
"""
import io
import pathlib

from PIL import Image
from playwright.sync_api import sync_playwright

APP = 'https://mishwar-live.vercel.app'
OUT = pathlib.Path(__file__).resolve().parents[2] / 'assets/img'
ACCOUNTS = {'admin': ('mona.hassan', 'Pass@001'), 'customer': ('ahmed.salem', 'Pass@017'),
            'partner': ('tarek.fouad', 'Pass@004'), 'rider': ('ali.ibrahim', 'Pass@012')}
SEPT = 'from=2026-09-01&to=2026-09-30'  # the month the seed orders are in

# name, role, path, language, colour scheme, and optionally a heading to scroll to the top
PAGES = [
    ('admin-home', 'admin', '/admin/home', 'en', 'light'),
    ('admin-zones', 'admin', '/admin/zones', 'en', 'light'),
    ('admin-zone-comparison', 'admin', f'/admin/zone-comparison?{SEPT}', 'en', 'light'),
    ('admin-daily-revenue', 'admin', '/admin/daily-revenue', 'en', 'light'),
    ('admin-riders', 'admin', f'/admin/riders?{SEPT}', 'en', 'light'),
    ('admin-market', 'admin', '/admin/market', 'en', 'light'),
    # order 6 has a part from a restaurant and a part from a pharmacy
    ('customer-order', 'customer', '/customer/orders/6', 'en', 'light', 'Where each part is now'),
    ('customer-home-ar', 'customer', '/customer/home', 'ar', 'light'),
    ('partner-home-night', 'partner', '/partner/home', 'en', 'dark'),
    ('rider-home', 'rider', '/rider/home', 'en', 'light'),
]

# The first-visit tour would cover the page; tell it it has been seen.
NO_TOUR = """(() => {
  const get = Storage.prototype.getItem;
  Storage.prototype.getItem = function (k) {
    return String(k).startsWith('mishwar-tour:') ? 'done' : get.call(this, k);
  };
})();"""


def save(png, size, name):
    img = Image.open(io.BytesIO(png)).convert('RGB')
    assert img.size == (size[0] * 2, size[1] * 2), img.size  # drawn at 2x for sharper text
    img.resize(size, Image.LANCZOS).save(OUT / f'{name}.webp', quality=80, method=6)
    img.resize((size[0] // 2, size[1] // 2), Image.LANCZOS).save(
        OUT / f'{name}-{size[0] // 2}.webp', quality=82, method=6)


def settle(page):
    page.evaluate('document.fonts.ready')
    page.wait_for_timeout(2500)


with sync_playwright() as p:
    # Without this flag headless Chrome on Linux squeezes the spaces between words.
    browser = p.chromium.launch(args=['--font-render-hinting=none'])
    # 4:3, the shape of the tab's picture frame. Reduced motion shows the page's settled state.
    page = browser.new_page(viewport={'width': 1440, 'height': 1080}, color_scheme='light',
                            reduced_motion='reduce', locale='en-US',
                            device_scale_factor=2)
    # The app sleeps after 5 idle minutes on Vercel, so the first visit can take a while.
    for attempt in range(3):
        try:
            page.goto(APP + '/', wait_until='networkidle', timeout=180_000)
            break
        except Exception:
            if attempt == 2:
                raise
    # A cold instance first serves the commit baked into its image, then moves to the newest one
    # within a minute or two; wait for the current app (its title says Mishwar).
    for _ in range(12):
        if 'Mishwar' in page.title():
            break
        page.wait_for_timeout(20_000)
        page.reload(wait_until='networkidle', timeout=180_000)
    assert 'Mishwar' in page.title(), page.title()
    settle(page)
    save(page.screenshot(), (1440, 1080), 'magym-app')
    page.close()

    (OUT / 'mishwar').mkdir(exist_ok=True)
    sessions = {}
    for name, role, path, lang, scheme, *heading in PAGES:
        key = (role, lang, scheme)
        if key not in sessions:
            ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, color_scheme=scheme,
                                      reduced_motion='reduce', locale='en-US', device_scale_factor=2)
            ctx.add_init_script(NO_TOUR)
            ctx.add_cookies([{'name': 'magym_lang', 'value': lang, 'url': APP}])
            pg = ctx.new_page()
            pg.goto(f'{APP}/login/{role}', wait_until='networkidle', timeout=180_000)
            user, password = ACCOUNTS[role]
            pg.fill('#username', user)
            pg.fill('#password', password)
            with pg.expect_navigation(wait_until='networkidle', timeout=120_000):
                pg.click('form button[type=submit]')
            assert f'/{role}/' in pg.url, pg.url  # signed in; this page used up the "Signed in" toast
            sessions[key] = pg
        pg = sessions[key]
        pg.goto(APP + path, wait_until='networkidle', timeout=120_000)
        assert path.split('?')[0] in pg.url, (name, pg.url)
        if heading:
            pg.get_by_role('heading', name=heading[0]).evaluate(
                'h => window.scrollTo(0, h.getBoundingClientRect().top + scrollY - 150)')  # below the app's sticky menu
        settle(pg)
        save(pg.screenshot(), (1440, 900), f'mishwar/{name}')
    browser.close()

print('saved', sorted((f.name, f.stat().st_size) for f in OUT.rglob('*.webp')
                      if 'magym-app' in f.name or f.parent.name == 'mishwar'))
