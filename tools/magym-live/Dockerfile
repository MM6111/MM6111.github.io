# MAGYM Logistics, live for the portfolio: SQL Server Express and the project's Flask app
# in one container. Hugging Face Spaces runs it as user 1000 and sends traffic to port 7860.
FROM mcr.microsoft.com/mssql/server:2022-latest

USER root
ENV ACCEPT_EULA=Y MSSQL_PID=Express DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates curl gnupg unixodbc \
 && (dpkg -s msodbcsql18 >/dev/null 2>&1 || ( \
      curl -fsSL https://packages.microsoft.com/keys/microsoft.asc | gpg --dearmor -o /usr/share/keyrings/microsoft-prod.gpg \
      && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/ubuntu/22.04/prod jammy main" > /etc/apt/sources.list.d/mssql-release.list \
      && apt-get update && apt-get install -y --no-install-recommends msodbcsql18 )) \
 && rm -rf /var/lib/apt/lists/* \
 # reuse database connections instead of opening one per query (db.py connects for every call)
 && sed -i '/^\[ODBC Driver 18 for SQL Server\]/a CPTimeout=120' /etc/odbcinst.ini \
 && printf '\n[ODBC]\nPooling=Yes\n' >> /etc/odbcinst.ini

COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv
ENV UV_PYTHON_INSTALL_DIR=/opt/python UV_CACHE_DIR=/tmp/uv-cache
RUN uv venv /opt/venv --python 3.12 \
 && uv pip install --python /opt/venv/bin/python pyodbc gunicorn

RUN (id -u 1000 >/dev/null 2>&1 || useradd -m -u 1000 user) \
 && mkdir -p /data /opt/live /home/user /tmp/uv-cache \
 && /opt/venv/bin/python -c "import secrets; print('Aa1!' + secrets.token_urlsafe(24))" > /opt/live/sa_password \
 && chown -R 1000:0 /data /opt/live /home/user /var/opt/mssql /opt/venv /tmp/uv-cache

COPY --chown=1000:0 live.py serve.py /opt/live/
USER 1000
ENV HOME=/home/user PORT=7860
WORKDIR /opt/live

# Build the newest commit and its database into the image, so a start only has to boot.
# A cached rebuild can hold an older commit; live.py moves to the newest one right after start.
# BAKE_SHA bakes a given commit instead (the check workflow uses it to test an update).
ARG CACHE_BUST=0 BAKE_SHA=
RUN BAKE_SHA="$BAKE_SHA" MSSQL_SA_PASSWORD="$(cat /opt/live/sa_password)" /opt/venv/bin/python live.py --bake

EXPOSE 7860
CMD ["sh", "-c", "MSSQL_SA_PASSWORD=\"$(cat /opt/live/sa_password)\" exec /opt/venv/bin/python live.py"]
