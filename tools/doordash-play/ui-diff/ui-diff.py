"""Browser half of the UI equivalence check: same actions, same dice, same dump format as UiDiff.java."""
import asyncio, sys
from playwright.async_api import async_playwright

URL, ACTIONS, OUT, SEED, DICE = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5])

JS = r"""
window.__dd = (() => {
  const base = (url) => {
    if (!url) return '-';
    const p = decodeURIComponent(new URL(url, location.href).pathname).replace(/ /g, '_').split('/');
    const b = p[p.length - 1].replace(/\.(png|jpeg|webp)$/, ''), d = p[p.length - 2];
    return (d === 'assets' ? '' : d + '/') + b;
  };
  const full = (n) => n._shown === n.textContent && n._full != null ? n._full : n.textContent;
  const walk = (n, out) => {
    if (n.classList.contains('fx-label')) { out.push('T:' + full(n)); return; }
    if (n.classList.contains('fx-button')) { out.push('T:' + n.textContent); return; }
    if (n.tagName === 'IMG') { out.push('I:' + (n.getAttribute('src') ? base(n.src) : '-')); return; }
    if (n.classList.contains('fx-progress')) { out.push('P:' + Number(n.firstChild.style.getPropertyValue('--p')).toFixed(4)); return; }
    if (n.tagName === 'TEXTAREA') { out.push('A:' + n.value.replace(/\n/g, '|')); return; }
    for (const c of n.children) walk(c, out);
  };
  const main = () => document.querySelector('.fx-window.main');
  const root = () => main().querySelector('.fx-scene > .fx-root');
  const isGame = () => !!root().querySelector(':scope > .fx-borderpane > .center-wrapper');
  const win = () => root().querySelector(':scope > .fx-borderpane');
  const dump = () => {
    let s = 'TITLE ' + main().querySelector('.fx-title').textContent + '\n';
    if (isGame()) {
      const w = win(), bottom = w.querySelector(':scope > .bottom-panel'), left = bottom.children[0], cv = bottom.querySelector('.card-viewer');
      s += 'SCENE game\n';
      s += 'HEADER ' + full(w.querySelector(':scope > .bp-top')) + '\n';
      s += 'DICE ' + left.children[2].textContent + '\n';
      s += 'ROLLDIS ' + left.children[0].disabled + '\n';
      s += 'CARD ' + cv.children[1].textContent + ' | ' + cv.children[2].textContent + '\n';
      s += 'LOG ' + bottom.querySelector('textarea').value.replace(/\n/g, '|') + '\n';
      for (const side of ['LEFT', 'RIGHT']) {
        const o = []; walk(w.querySelector(':scope > .bp-' + side.toLowerCase()), o);
        s += side + ' ' + o.join(' ; ') + '\n';
      }
      let b = 'BOARD';
      for (const c of w.querySelector('.grid').children) {
        const icon = c.children[2], h = c.lastElementChild;
        b += ' ' + c._col + ',' + c._row + ':' + (icon._id ?? '') + ':' + (icon.getAttribute('src') ? base(icon.src) : '-') + ':';
        for (const t of h.children) b += '[' + t._id + ']';
      }
      s += b + '\n';
    } else {
      const o = []; walk(root(), o);
      s += 'SCENE other\nTEXT ' + o.join(' ; ') + '\n';
    }
    for (const w of document.querySelectorAll('.fx-window:not(.main)')) {
      const o = []; walk(w.querySelector('.fx-scene > .fx-root'), o);
      s += 'WINDOW ' + w.querySelector('.fx-title').textContent + ' : ' + o.join(' ; ') + '\n';
    }
    return s;
  };
  const busy = () => isGame() && (!!document.querySelector('.overlay .ghost') || win().previousElementSibling.children.length > 0 || win().style.transform !== '');
  const btn = (text) => [...main().querySelectorAll('.fx-button')].find(b => b.textContent === text);
  const act = (a) => {
    if (a === 'S') btn('Play as SCARER').click();
    else if (a === 'L') btn('Play as LAUGHER').click();
    else if (a === 'B') btn('Return to Main Menu').click();
    else if (a === 'R') btn('Roll Dice').click();
    else if (a === 'P') btn('Use Power Up').click();
    else dispatchEvent(new KeyboardEvent('keydown', { code: 'Key' + a, key: a.toLowerCase(), bubbles: true }));
  };
  const closePopups = () => document.querySelectorAll('.fx-window:not(.main) .fx-button').forEach(b => b.click());
  return { dump, busy, act, closePopups };
})();
"""

async def main():
    actions = open(ACTIONS).read().split()
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 1300, 'height': 800})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        await pg.goto(URL, wait_until='load')
        await pg.wait_for_selector('.fx-window.main')
        await pg.evaluate(("""import('./engine.js').then(m => { m.Collections.r = new m.JavaRandom(%dn); let n = %dn; m.Game.newRandom = () => new m.JavaRandom(n++); })""") % (SEED, DICE))
        await pg.evaluate(JS)
        out, scarer, lastB = [], (sys.argv[6] if len(sys.argv) > 6 else 'S') != 'L', False
        for i, a in enumerate(actions):
            d = await pg.evaluate('__dd.dump()')
            scene = 'game' if 'SCENE game' in d else 'victory' if 'Return to Main Menu' in d else 'menu'
            if scene == 'victory' and lastB: break
            act = 'B' if scene == 'victory' else ('S' if scarer else 'L') if scene == 'menu' else a
            if act in 'SL': scarer = not scarer
            lastB = act == 'B'
            await pg.evaluate(f'__dd.act({act!r})')
            prev = ''
            while True:
                await pg.wait_for_timeout(250)
                cur = await pg.evaluate('__dd.busy() ? null : __dd.dump()')
                if cur is not None and cur == prev: break
                prev = cur or ''
            out.append(f'== {i} {act}\n{cur}')
            await pg.evaluate('__dd.closePopups()')
        open(OUT, 'w').write(''.join(out))
        print('browser errors:', errors or 'none')
        await b.close()

asyncio.run(main())
