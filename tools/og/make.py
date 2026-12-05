"""Renders the 1200x630 social preview cards into assets/og/ with the site's own font and logo."""
import asyncio, base64, html, pathlib
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'assets/og'; OUT.mkdir(parents=True, exist_ok=True)
LOGO = '<path d="M64 200L107 180V287H64Z"/><path d="M123 180H166V287H123Z"/><path d="M181 180H196Q224 180 224 208V287H181Z"/><path d="M251 180H295V287H251Z"/><path d="M310 180H354V287H310Z"/><path d="M368 180H380Q412 180 412 210V264L368 286Z"/>'
CARDS = {
 'home':  ('', 'Mohamed Mostafa<br>Hassan', 'Computer Science and Engineering student at the German University in Cairo', 'Java · Python · SQL · AI and data science'),
 'magym': ('Project · formerly MAGYM Logistics', 'Mishwar', 'A multi-vendor delivery platform: one basket, a part and a rider for each shop', 'SQL Server · T-SQL · Python · Flask'),
 'magym-live': ('Live app', 'Mishwar', 'Try the delivery platform in your browser, on its own SQL Server database', 'SQL Server · T-SQL · Python · Flask'),
 'doordash': ('Project', 'DooRDasH', 'A two-player board game in Java with a JavaFX interface and 165 JUnit tests', 'Java · JavaFX · JUnit'),
 'doordash-play': ('Play in the browser', 'DooRDasH', 'The two-player board game, ported line by line from Java to JavaScript', 'Java · JavaFX · JavaScript'),
 'restaurant': ('Project', 'Restaurant Planning System', 'Reservations in Prolog, supplies and expenses in Haskell', 'Prolog · Haskell'),
 'restaurant-demo': ('Live demo', 'Restaurant Planning System', 'The original Prolog scheduler, running in your browser', 'Prolog · Haskell · WebAssembly'),
}
CSS = f'''@font-face{{font-family:A;src:url(data:font/woff2;base64,{base64.b64encode((ROOT / "assets/archivo.woff2").read_bytes()).decode()}) format("woff2");font-weight:400 800;font-stretch:100% 125%}}
*{{margin:0;box-sizing:border-box}}html,body{{width:1200px;height:630px;background:#000;color:#fff;font-family:A,sans-serif;overflow:hidden}}
.c{{position:absolute;inset:0;padding:64px 72px;display:flex;flex-direction:column}}
.top{{display:flex;align-items:flex-end;gap:0}}.top svg{{width:150px;height:47px;fill:#fff;flex:none}}.top i{{flex:1;height:2px;background:#fff;margin-right:-72px}}
.eye{{margin-top:auto;font-size:26px;font-weight:600;color:#a8a8a8;letter-spacing:.01em}}
h1{{font-weight:800;font-variation-settings:"wdth" 125;letter-spacing:-.025em;line-height:.92;margin:10px 0 22px}}
.sub{{font-size:30px;line-height:1.3;max-width:1056px}}
.foot{{display:flex;justify-content:space-between;margin-top:34px;padding-top:20px;border-top:1px solid #444;font-size:23px;color:#a8a8a8}}'''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 1200, 'height': 630})
        for name, (eye, title, sub, stack) in CARDS.items():
            size = 104 if name == 'home' else (92 if len(title) > 20 else 112)
            doc = f'''<!doctype html><html><head><style>{CSS}</style></head><body><div class="c">
<div class="top"><svg viewBox="64 180 348 108">{LOGO}</svg><i></i></div>
<p class="eye">{html.escape(eye) or "&nbsp;"}</p><h1 style="font-size:{size}px">{title}</h1><p class="sub">{html.escape(sub)}</p>
<div class="foot"><span>{"Mohamed Mostafa Hassan · " if name != "home" else ""}{html.escape(stack)}</span><span>mm6111.github.io</span></div></div></body></html>'''
            await pg.set_content(doc); await pg.evaluate('document.fonts.ready'); assert await pg.evaluate('document.fonts.check("800 40px A")'), 'font missing'
            over = await pg.evaluate('document.querySelector(".c").scrollHeight>630 || [...document.querySelectorAll("h1,.sub,.foot")].some(e=>e.scrollWidth>e.clientWidth)')
            assert not over, name + ' overflows'
            await pg.screenshot(path=str(OUT / f'{name}.png'))
            print(name)
        await b.close()
asyncio.run(main())
