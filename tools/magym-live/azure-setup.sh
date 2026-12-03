#!/usr/bin/env bash
# Puts the MAGYM live app on Azure Container Apps. Run it once in Azure Cloud Shell (Bash):
#   curl -fsSL https://raw.githubusercontent.com/MM6111/MM6111.github.io/main/tools/magym-live/azure-setup.sh | bash
# Running it again is safe: it reuses what exists and loads the newest image.
set -euo pipefail

GROUP=magym-live
ENV=magym-env
APP=magym-live
IMAGE=ghcr.io/mm6111/magym-live:latest
# Closest to Egypt first. Student subscriptions only allow some regions, so try them in turn.
REGIONS="uaenorth italynorth francecentral germanywestcentral westeurope northeurope swedencentral eastus"

# Azure pulls the image without signing in, so the package must be public.
token=$(curl -fsS "https://ghcr.io/token?scope=repository:mm6111/magym-live:pull" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
if ! curl -fsS -o /dev/null -H "Authorization: Bearer $token" \
     -H "Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.v2+json" \
     https://ghcr.io/v2/mm6111/magym-live/manifests/latest; then
  echo "The image is not public yet. Open https://github.com/users/MM6111/packages/container/package/magym-live,"
  echo "then Package settings > Change visibility > Public, and run this again."
  exit 1
fi

echo "Preparing Azure (a minute or two the first time)..."
az extension add --name containerapp --upgrade --only-show-errors >/dev/null
az provider register --namespace Microsoft.App --wait

if ! az group show -n "$GROUP" -o none 2>/dev/null; then
  for r in $REGIONS; do
    az group create -n "$GROUP" -l "$r" -o none 2>/dev/null && break
  done
fi

if ! az containerapp env show -n "$ENV" -g "$GROUP" -o none 2>/dev/null; then
  made=""
  for r in $REGIONS; do
    echo "Creating the environment in $r..."
    # no Log Analytics workspace: it is billed by the gigabyte and the app needs none
    if az containerapp env create -n "$ENV" -g "$GROUP" -l "$r" --logs-destination none -o none 2>/tmp/magym-err; then
      made=yes; break
    fi
    tail -n 2 /tmp/magym-err
  done
  [ -n "$made" ] || { echo "No allowed region worked; send the messages above to Claude."; exit 1; }
fi

# One replica at most: each replica would hold its own database.
# Scale to zero when nobody visits, so the monthly free grant covers it.
SETTINGS=(--image "$IMAGE" --cpu 1.5 --memory 3.0Gi --min-replicas 0 --max-replicas 1)
if az containerapp show -n "$APP" -g "$GROUP" -o none 2>/dev/null; then
  echo "Loading the newest image..."
  az containerapp update -n "$APP" -g "$GROUP" "${SETTINGS[@]}" --revision-suffix "r$(date +%s)" -o none
else
  echo "Creating the app..."
  az containerapp create -n "$APP" -g "$GROUP" --environment "$ENV" "${SETTINGS[@]}" \
    --ingress external --target-port 7860 -o none
fi

URL="https://$(az containerapp show -n "$APP" -g "$GROUP" --query properties.configuration.ingress.fqdn -o tsv)"
echo
echo "Done. Send this address to Claude:"
echo "  $URL"
echo "(the first visit can take a minute or two while the app starts)"
