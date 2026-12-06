// A mailto link does nothing on computers without a mail app, so clicking it also copies the address.
document.querySelectorAll('a[href^="mailto:"]').forEach(a => {
  a.addEventListener('click', () => {
    const note = document.getElementById('email-copied');
    if (!navigator.clipboard || !note) return;
    navigator.clipboard.writeText(a.href.slice(7)).then(() => {
      note.textContent = 'Email address copied. If no mail app opened, paste it into your email.';
    }, () => {});
  });
});

// Project tabs. Without JavaScript every panel stays visible.
(() => {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  if (!tabs.length) return;
  // One black bar for all tabs (site.css: .tab-ink). It moves into the chosen tab, then slides from where it was
  // (FLIP: only transform animates, on the compositor). Read before the change, so a click mid-slide carries on from there.
  const ink = document.createElement('span');
  ink.className = 'tab-ink';
  ink.setAttribute('aria-hidden', 'true');
  tabs[0].parentElement.classList.add('inked');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const select = (tab, focus) => {
    const from = ink.isConnected && ink.getBoundingClientRect();
    tabs.forEach(t => {
      const on = t === tab;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    ink.getAnimations().forEach(a => a.cancel());
    tab.append(ink);
    if (from && from.width && !still.matches && ink.animate) {
      const to = ink.getBoundingClientRect();
      ink.animate([
        { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
        { transform: 'none' }
      ], { duration: 460, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
    if (focus) { tab.focus(); tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  };
  const pick = (tab, focus) => { if (tab.getAttribute('aria-selected') !== 'true') select(tab, focus); };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => pick(t));
    t.addEventListener('keydown', e => {
      const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (n === undefined) return;
      e.preventDefault();
      pick(tabs[(n + tabs.length) % tabs.length], true);
    });
  });
  select(tabs.find(t => t.getAttribute('aria-selected') === 'true') || tabs[0]);
})();

// Pulls live data from the public GitHub API. The page already works without it.
(() => {
  const USER = 'MM6111';
  const KEY = 'mm-repos-v1';
  const fmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  const cached = () => {
    try {
      const c = JSON.parse(sessionStorage.getItem(KEY));
      return c && Date.now() - c.t < 30 * 60 * 1000 ? c.repos : null;
    } catch { return null; }
  };

  const load = async () => {
    const hit = cached();
    if (hit) return hit;
    const res = await fetch(`https://api.github.com/users/${USER}/repos?sort=pushed&per_page=100`, {
      headers: { Accept: 'application/vnd.github+json' }
    });
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const repos = (await res.json()).filter(r => /^https:\/\/github\.com\//.test(r.html_url)).map(r => ({
      name: r.name, url: r.html_url, description: r.description,
      language: r.language === 'TSQL' ? 'T-SQL' : r.language, pushed: r.pushed_at, fork: r.fork
    }));
    try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), repos })); } catch {}
    return repos;
  };

  const showDates = repos => {
    document.querySelectorAll('[data-repo]').forEach(el => {
      const r = repos.find(x => x.name.toLowerCase() === el.dataset.repo.toLowerCase());
      if (!r) return;
      el.textContent = `Last updated on GitHub ${fmt.format(new Date(r.pushed))}`;
      el.hidden = false;
    });
  };

  const showList = repos => {
    const list = document.getElementById('repo-list');
    if (!list) return;
    // Keep the hand-written descriptions; GitHub's are often empty.
    const known = {};
    list.querySelectorAll('li').forEach(li => {
      known[li.querySelector('a').textContent.toLowerCase()] = li.querySelector('p').textContent;
    });
    const shown = repos.filter(r => r.name.toLowerCase() !== USER.toLowerCase());
    if (!shown.length) return;
    list.replaceChildren(...shown.map(r => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = r.url;
      a.textContent = r.name;
      const p = document.createElement('p');
      const desc = known[r.name.toLowerCase()] || r.description || '';
      const bits = [r.language, `updated ${fmt.format(new Date(r.pushed))}`].filter(Boolean).join(', ');
      p.textContent = desc ? `${desc} ${bits.charAt(0).toUpperCase() + bits.slice(1)}.` : `${bits.charAt(0).toUpperCase() + bits.slice(1)}.`;
      li.append(a, p);
      return li;
    }));
  };

  // Ask GitHub only when the projects or the repo list come near the screen, not during page load.
  const run = () => load().then(repos => { showDates(repos); showList(repos); }).catch(() => { /* static content stays */ });
  const targets = [document.querySelector('.tabs'), document.getElementById('github')].filter(Boolean);
  if (!targets.length) return;
  if (!('IntersectionObserver' in window)) return run();
  const io = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) { io.disconnect(); run(); }
  }, { rootMargin: '100px' });
  targets.forEach(t => io.observe(t));
})();

// The live Mishwar app sleeps when nobody uses it and takes a few seconds to start.
// As soon as a "Try the live app" link comes on screen, ask for its first page without cookies:
// that puts the page in Vercel's cache near this visitor (so the frame opens at once) and wakes
// the app in the same request, so it is ready by the time they sign in.
(() => {
  const links = document.querySelectorAll('a[href="/projects/mishwar/live/"]');
  if (!links.length) return;
  const wake = () => {
    try {
      // an instance stays up 5 minutes after its last request
      if (Date.now() - (+sessionStorage.getItem('mishwar-wake') || 0) < 4 * 60 * 1000) return;
      sessionStorage.setItem('mishwar-wake', Date.now());
    } catch {}
    fetch('https://mishwar-live.vercel.app/', { mode: 'no-cors', credentials: 'omit', keepalive: true }).catch(() => {});
  };
  if (!('IntersectionObserver' in window)) return wake();
  const io = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) { io.disconnect(); wake(); }
  }, { rootMargin: '300px' });  // a link just below the fold counts too: every second helps
  links.forEach(a => io.observe(a));
})();
