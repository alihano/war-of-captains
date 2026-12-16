#!/usr/bin/env sh
# Safe (re)deploy on the VPS, run from the project directory after updating the source:
#   1. backup the database   2. keep the running image as :previous   3. build   4. migrate + restart
#   5. wait for /api/health — on failure, run ./deploy/rollback.sh
#   6. copy the JS/CSS out for nginx (deploy/sync-static.sh)
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Missing .env (copy .env.example and fill it in)"; exit 1; }

if docker compose ps --status running db >/dev/null 2>&1 && [ -n "$(docker compose ps -q db)" ]; then
  ./deploy/backup.sh
fi

if docker image inspect war-of-captains-app:latest >/dev/null 2>&1; then
  docker tag war-of-captains-app:latest war-of-captains-app:previous
  docker tag war-of-captains-tools:latest war-of-captains-tools:previous 2>/dev/null || true
fi

docker compose build
docker compose up -d

echo "Waiting for the app to become healthy..."
i=0
while [ $i -lt 45 ]; do
  if docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    echo "Healthy. Deployed $(date -u)."
    # JS/CSS for nginx to serve from disk (falls back to the app if this fails)
    ./deploy/sync-static.sh || echo "Warning: static sync failed; nginx falls back to the app for those files."
    docker image prune -f >/dev/null 2>&1 || true
    exit 0
  fi
  i=$((i + 1))
  sleep 2
done
echo "App did not become healthy. Inspect: docker compose logs --tail=200 app"
echo "Roll back with: ./deploy/rollback.sh"
exit 1
