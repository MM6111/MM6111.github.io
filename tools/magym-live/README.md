# MAGYM Logistics, live

The live copy of the Milestone 3 web app from the team repository, [Adam-Ahmed1/magym-logistics](https://github.com/Adam-Ahmed1/magym-logistics), shown on [mm6111.github.io](https://mm6111.github.io/projects/magym-logistics/live/).
These files only run the project; they change none of its files. They live in `tools/magym-live/` of the portfolio repository.

- One container on Vercel (free Hobby plan, project `magym-live`): SQL Server Express and the Flask app from `milestones/ms3`, served by gunicorn. `Dockerfile.vercel` builds it. Vercel stops it after 5 minutes without visits; the next visit waits while it starts.
- The database is built from the project's SQL files, in the order a fresh server needs: `ms2/official/ms2_model.sql`, `ms2/official/seed_data.sql`, `ms3/Team_44.sql`.
- `live.py` asks GitHub for the newest commit on `main` every 20 seconds. A new commit is built next to the running one (code, packages, a fresh database) and replaces it only if every SQL batch runs and the app answers; until then the running version keeps serving. Changes reach the site in about a minute, and the database starts again from the SQL files each time. Once the new version serves, the old database is dropped and SQL Server restarts to give back the memory the build used (it keeps it otherwise, and the instance has only 2 GB); requests wait a few seconds during the restart instead of failing.
- `serve.py` loads the project's `app.py` with three differences: it signs in to SQL Server with a password instead of Windows sign-in, it waits for SQL Server during that restart, and on the public site it marks cookies so sign-in still works inside the portfolio's frame.

`.github/workflows/magym-live.yml` in the portfolio repository checks these files on every change, in 2 GB of memory as on Vercel: every role signs in and opens every page it can reach, and an update happens with no failed request. Project commits never need a new deployment; the running app picks them up itself. After a change to these files, redeploy the Vercel project.
