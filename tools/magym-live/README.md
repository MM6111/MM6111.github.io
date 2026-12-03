---
title: MAGYM Logistics
emoji: 🚚
colorFrom: blue
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
short_description: The MAGYM Logistics web app, live
---

# MAGYM Logistics, live

The live copy of the Milestone 3 web app from the team repository, [Adam-Ahmed1/magym-logistics](https://github.com/Adam-Ahmed1/magym-logistics), shown on [mm6111.github.io](https://mm6111.github.io/projects/magym-logistics/live/).
These files only run the project; they change none of its files. They live in `tools/magym-live/` of the portfolio repository and are published to the Hugging Face Space.

- One container on a Hugging Face Space: SQL Server Express and the Flask app from `milestones/ms3`, served by gunicorn.
- The database is built from the project's SQL files, in the order a fresh server needs: `ms2/official/ms2_model.sql`, `ms2/official/seed_data.sql`, `ms3/Team_44.sql`.
- `live.py` asks GitHub for the newest commit on `main` every 20 seconds. A new commit is built next to the running one (code, packages, a fresh database) and replaces it only if every SQL batch runs and the app answers; until then the running version keeps serving. Changes reach the site in about a minute, and the database starts again from the SQL files each time.
- `serve.py` loads the project's `app.py` with two differences: it signs in to SQL Server with a password instead of Windows sign-in, and on the public site it marks cookies so sign-in still works inside the portfolio's frame.

`.github/workflows/magym-live.yml` in the portfolio repository checks these files on every change (every role signs in and opens every page it can reach, an update happens with no failed request) and then publishes it to the Space. It needs the portfolio repository's `HF_TOKEN` secret: a Hugging Face access token with write permission. The same workflow opens the app twice a day, because a free Space falls asleep after 48 hours without a visit.
