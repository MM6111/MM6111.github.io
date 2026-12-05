# mm6111.github.io

Source of [mm6111.github.io](https://mm6111.github.io), the portfolio of Mohamed Mostafa Hassan.

Plain HTML, CSS and a little JavaScript, served by GitHub Pages from `main`. No build step.

- `index.html` is the home page. `assets/site.js` reads public data from the GitHub API to show when each project was last updated and to list repositories.
- `projects/` holds a page per project. `projects/restaurant-planner/demo/` is the interactive Prolog demo from [restaurant-planning-system](https://github.com/MM6111/restaurant-planning-system).
- `projects/magym-logistics/live/` shows the live web app of Mishwar (formerly MAGYM Logistics), which runs on Vercel and follows the team repository [Adam-Ahmed1/magym-logistics](https://github.com/Adam-Ahmed1/magym-logistics) by itself. `tools/magym-live/` is what runs there; `.github/workflows/magym-live.yml` checks it when it changes. See the README there.
- The picture in the Mishwar tab is a screenshot of that live app, taken by `tools/magym-shot/shot.py`. To refresh it, run the "MAGYM screenshot" workflow from the Actions tab.
- `projects/doordash/play/` is the browser version of [doordash-board-game](https://github.com/MM6111/doordash-board-game). `tools/doordash-play/` rebuilds its data and images from the game repository and checks its engine against the Java one; see the README there.
- `assets/og/` holds the 1200×630 pictures shown when a page is shared on LinkedIn, WhatsApp and elsewhere. `tools/og/make.py` draws them (needs `pip install playwright` and `python -m playwright install chromium`); edit its `CARDS` list and run it after changing a title.
- `cv/` holds the CV linked from the site. Replace the PDF with a new one under the same name to update it.

To change the styles or script, edit `assets/site.css` or `assets/site.js`, then run `python3 tools/inline.py` to copy them into every page.
