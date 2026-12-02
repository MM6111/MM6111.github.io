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
    const repos = (await res.json()).map(r => ({
      name: r.name, url: r.html_url, description: r.description,
      language: r.language, pushed: r.pushed_at, fork: r.fork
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

  load().then(repos => { showDates(repos); showList(repos); }).catch(() => { /* static content stays */ });
})();
