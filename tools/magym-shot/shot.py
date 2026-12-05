"""Screenshot of the live Mishwar app (formerly MAGYM Logistics) for its tab on the home page.

Saves assets/img/magym-app.webp (1440 x 1080) and magym-app-720.webp (720 x 540).
Run by .github/workflows/magym-shot.yml; it needs network access to the app.
"""
import io
import pathlib

from PIL import Image
from playwright.sync_api import sync_playwright

APP = 'https://magym-live.vercel.app/'
OUT = pathlib.Path(__file__).resolve().parents[2] / 'assets/img'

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
            page.goto(APP, wait_until='networkidle', timeout=180_000)
            break
        except Exception:
            if attempt == 2:
                raise
    # A cold instance first serves the commit baked into its image, then moves to the newest one
    # within a minute or two; wait for the current app (named Mishwar since Dec 2026).
    for _ in range(12):
        if 'Mishwar' in page.title():
            break
        page.wait_for_timeout(20_000)
        page.reload(wait_until='networkidle', timeout=180_000)
    assert 'Mishwar' in page.title(), page.title()
    page.evaluate('document.fonts.ready')
    page.wait_for_timeout(3000)
    png = page.screenshot()
    browser.close()

img = Image.open(io.BytesIO(png)).convert('RGB')
assert img.size == (2880, 2160), img.size  # drawn at 2x, then scaled down for sharper text
img.resize((1440, 1080), Image.LANCZOS).save(OUT / 'magym-app.webp', quality=80, method=6)
img.resize((720, 540), Image.LANCZOS).save(OUT / 'magym-app-720.webp', quality=82, method=6)
print('saved', [(f.name, f.stat().st_size) for f in OUT.glob('magym-app*.webp')])
