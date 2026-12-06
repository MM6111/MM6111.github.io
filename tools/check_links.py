"""Fails if any page links to a file or #anchor of this site that does not exist.

    python3 tools/check_links.py

Checks href and src (and srcset) on every page against the files in the repository, the way
GitHub Pages serves them (/dir/ means /dir/index.html). Links to other sites are not checked:
they fail for reasons that are not ours (rate limits, LinkedIn refusing bots).
"""
import pathlib
import re
import sys
from urllib.parse import unquote, urldefrag, urlsplit

ROOT = pathlib.Path(__file__).resolve().parent.parent
ATTR = re.compile(r'\s(?:href|src)="([^"]*)"|\ssrcset="([^"]*)"')
IDS = re.compile(r'\s(?:id|name)="([^"]+)"')


def target(page, url):
    """The file a same-site URL points to, or None for other sites and non-file links."""
    parts = urlsplit(url)
    if parts.scheme or parts.netloc or url.startswith(('mailto:', 'tel:', 'data:', 'javascript:')):
        if parts.netloc in ('mm6111.github.io',):  # absolute links to this site, e.g. canonical
            return ROOT / unquote(parts.path).lstrip('/')
        return None
    path = unquote(parts.path)
    if not path:
        return page
    return (ROOT / path.lstrip('/')) if path.startswith('/') else (page.parent / path)


def resolve(file):
    if file.is_dir():
        file = file / 'index.html'
    return file if file.is_file() else None


def main():
    pages = [p for p in ROOT.rglob('*.html') if '.git' not in p.parts]
    ids = {p.resolve(): set(IDS.findall(p.read_text(encoding='utf-8'))) for p in pages}
    bad = []
    for page in pages:
        html = re.sub(r'<script.*?</script>', '', page.read_text(encoding='utf-8'), flags=re.S)  # URLs built in code
        for href, srcset in ATTR.findall(html):
            urls = [s.split()[0] for s in srcset.split(',') if s.strip()] if srcset else [href]
            for url in urls:
                url = url.replace('&amp;', '&')
                bare, frag = urldefrag(url)
                t = target(page, bare)
                if t is None:
                    continue
                f = resolve(t)
                rel = page.relative_to(ROOT)
                if f is None:
                    bad.append(f'{rel}: {url} (no such file)')
                elif frag and f.suffix == '.html' and frag not in ids.get(f.resolve(), ()):
                    bad.append(f'{rel}: {url} (no #{frag} there)')
    print('\n'.join(bad) or f'all same-site links work on {len(pages)} pages')
    return 1 if bad else 0


if __name__ == '__main__':
    # self-check: a missing file and a missing anchor are caught, a folder link resolves to its index
    assert resolve(ROOT) == ROOT / 'index.html'
    assert target(ROOT / 'index.html', 'https://example.com/x') is None
    assert resolve(target(ROOT / 'index.html', '/no-such-page/')) is None
    sys.exit(main())
