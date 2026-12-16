#!/usr/bin/env sh
# Roll the app container back to the image that was running before the last deploy.
# Database migrations are additive and are NOT reverted automatically; if a migration must be undone,
# restore the backup taken by deploy.sh (./deploy/restore.sh backups/<file>.dump).
set -eu
cd "$(dirname "$0")/.."
docker image inspect war-of-captains-app:previous >/dev/null 2>&1 || { echo "No previous image to roll back to."; exit 1; }
docker tag war-of-captains-app:previous war-of-captains-app:latest
docker compose up -d --no-build --no-deps app
echo "Rolled back app to the previous image."
