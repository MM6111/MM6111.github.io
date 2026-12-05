"""Inline assets/site.css (minified) and assets/site.js into every page.

Run after editing either file:  python3 tools/inline.py
Saves the round trip a separate stylesheet costs before the first paint.
Safe to run again: it replaces what an earlier run inlined.
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent


def minify_css(css: str) -> str:
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = re.sub(r"\s+", " ", css)
    css = re.sub(r"\s*([{};,>])\s*", r"\1", css)
    css = re.sub(r":\s+", ":", css)
    return css.replace(";}", "}").strip()


CSS = minify_css((ROOT / "assets/site.css").read_text(encoding="utf-8"))
JS = (ROOT / "assets/site.js").read_text(encoding="utf-8").strip()
STYLE = f'<style data-src="site.css">{CSS}</style>'
SCRIPT = f'<script data-src="site.js">\n{JS}\n</script>'

# demo/, play/ and live/ are standalone pages with their own styles.
# Pages that only send visitors to a page's new address are skipped too.
pages = [p for p in ROOT.rglob("*.html") if not {"demo", "play", "live"} & set(p.parts)
         and 'http-equiv="refresh"' not in p.read_text(encoding="utf-8")]
for page in pages:
    html = page.read_text(encoding="utf-8")
    new = re.sub(r'<link rel="stylesheet" href="/assets/site\.css[^"]*">|<style data-src="site\.css">.*?</style>',
                 lambda _: STYLE, html, flags=re.S)
    new = re.sub(r'<script src="/assets/site\.js[^"]*" defer></script>|<script data-src="site\.js">.*?</script>',
                 lambda _: SCRIPT, new, flags=re.S)
    if new != html:
        page.write_text(new, encoding="utf-8")
        print("inlined", page.relative_to(ROOT))

assert all('data-src="site.css"' in p.read_text(encoding="utf-8") for p in pages), "a page lost its styles"
