#!/usr/bin/env sh
# Logical backup of the War of Captains database (custom format, compressed).
# Two pools, so deploys can't push the nightly backups out:
#   BACKUP_KIND=nightly (the cron)  → backups/war-of-captains-nightly-<ts>.dump, the newest 7 kept
#   otherwise (deploys, restores)   → backups/war-of-captains-<ts>.dump,         the newest 3 kept
# Cron (daily 03:15 UTC):  15 3 * * * root cd /opt/war-of-captains && BACKUP_KIND=nightly ./deploy/backup.sh >> backups/backup.log 2>&1
set -eu
cd "$(dirname "$0")/.."
mkdir -p backups
chmod 700 backups
ts=$(date -u +%Y%m%dT%H%M%SZ)
if [ "${BACKUP_KIND:-}" = nightly ]; then
  out="backups/war-of-captains-nightly-$ts.dump"
  pool="backups/war-of-captains-nightly-*.dump"
  keep=7
else
  out="backups/war-of-captains-$ts.dump"
  pool="backups/war-of-captains-2*.dump" # deploy/restore dumps start with the year; never matches the nightly pool
  keep=3
fi
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --compress=9' > "$out"
chmod 600 "$out"
# Rotate within the pool. BACKUP_NO_ROTATE=1 skips it (restore.sh: the dump being restored may be the oldest).
# shellcheck disable=SC2086 # $pool is a glob on purpose
[ "${BACKUP_NO_ROTATE:-}" = 1 ] || ls -1t $pool 2>/dev/null | tail -n +$((keep + 1)) | xargs -r rm --
echo "Backup written: $out ($(du -h "$out" | cut -f1))"
