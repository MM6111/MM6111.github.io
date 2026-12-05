"""Inline assets/site.css (minified) and assets/site.js into every page.

Run after editing either file:  python3 tools/inline.py
Saves the round trip a separate stylesheet costs before the first paint.
Safe to run again: it replaces what an earlier run inlined.
"""
import base64
import hashlib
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

# Content-Security-Policy for every page (GitHub Pages sends no headers, so it goes in a <meta>).
# Inline scripts run only if their exact text is hashed here, so run this after editing any of them.
# Styles keep 'unsafe-inline': pages use style="" attributes, and CSS cannot run code.
EXTRA = {  # what a page needs beyond the base policy
    "projects/mishwar/live/index.html": "; frame-src https://mishwar-live.vercel.app",
    "projects/restaurant-planner/demo/index.html": "; worker-src 'self'",
}
INLINE_JS = re.compile(r"<script(?![^>]*\ssrc=)(?![^>]*application/ld\+json)[^>]*>(.*?)</script>", re.S)
CSP_META = re.compile(r'<meta http-equiv="Content-Security-Policy" content="[^"]*">')
for page in ROOT.rglob("*.html"):
    html = CSP_META.sub("", page.read_text(encoding="utf-8"))
    rel = page.relative_to(ROOT).as_posix()
    assert not re.search(r"<[^>]+\son[a-z]+=", html), f"{rel}: inline event handlers are blocked by the CSP"
    hashes = "".join(f" 'sha256-{base64.b64encode(hashlib.sha256(js.encode()).digest()).decode()}'"
                     for js in INLINE_JS.findall(html))
    wasm = " 'wasm-unsafe-eval'" if "demo/" in rel else ""  # the Prolog engine is WebAssembly
    csp = (f"default-src 'none'; script-src 'self'{wasm}{hashes}; style-src 'self' 'unsafe-inline'; "
           "img-src 'self' data: https://avatars.githubusercontent.com; font-src 'self'; "
           "connect-src 'self' https://api.github.com https://mishwar-live.vercel.app; "
           f"base-uri 'none'; form-action 'none'{EXTRA.get(rel, '')}")
    new = html.replace('<meta charset="utf-8">', f'<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="{csp}">', 1)
    assert "Content-Security-Policy" in new, f"{rel}: no <meta charset> to put the CSP after"
    if new != page.read_text(encoding="utf-8"):
        page.write_text(new, encoding="utf-8")
        print("csp", rel)
