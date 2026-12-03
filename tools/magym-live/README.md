# MAGYM Logistics, live

The live copy of the Milestone 3 web app from the team repository, [Adam-Ahmed1/magym-logistics](https://github.com/Adam-Ahmed1/magym-logistics), shown on [mm6111.github.io](https://mm6111.github.io/projects/magym-logistics/live/).
These files only run the project; they change none of its files. They live in `tools/magym-live/` of the portfolio repository.

- One container on Azure Container Apps: SQL Server Express and the Flask app from `milestones/ms3`, served by gunicorn. It sleeps when nobody visits (so the monthly free grant covers it); the first visit after that waits a minute or two while it starts.
- The database is built from the project's SQL files, in the order a fresh server needs: `ms2/official/ms2_model.sql`, `ms2/official/seed_data.sql`, `ms3/Team_44.sql`.
- `live.py` asks GitHub for the newest commit on `main` every 20 seconds. A new commit is built next to the running one (code, packages, a fresh database) and replaces it only if every SQL batch runs and the app answers; until then the running version keeps serving. Changes reach the site in about a minute, and the database starts again from the SQL files each time.
- `serve.py` loads the project's `app.py` with two differences: it signs in to SQL Server with a password instead of Windows sign-in, and on the public site it marks cookies so sign-in still works inside the portfolio's frame.

`.github/workflows/magym-live.yml` in the portfolio repository checks these files on every change (every role signs in and opens every page it can reach, an update happens with no failed request) and then publishes the image `ghcr.io/mm6111/magym-live`. Project commits never need a new image; the running app picks them up itself.

## Setting it up, or loading a changed image

Run `azure-setup.sh` in [Azure Cloud Shell](https://shell.azure.com) (Bash):

```
curl -fsSL https://raw.githubusercontent.com/MM6111/MM6111.github.io/main/tools/magym-live/azure-setup.sh | bash
```

The first time it creates the app and prints its address, which goes in `projects/magym-logistics/live/index.html`. After a change to these files, run it again once the workflow has published the new image.
