#!/usr/bin/env sh
# Restore a backup made by deploy/backup.sh.  Usage: ./deploy/restore.sh backups/war-of-captains-YYYYmmddTHHMMSSZ.dump
# The app is stopped during the restore so no writes race with it.
set -eu
cd "$(dirname "$0")/.."
file=${1:?usage: deploy/restore.sh <backup.dump>}
[ -f "$file" ] || { echo "No such file: $file"; exit 1; }
printf 'This REPLACES the current database with %s. Type "restore" to continue: ' "$file"
read -r answer
[ "$answer" = "restore" ] || { echo "Aborted."; exit 1; }
BACKUP_NO_ROTATE=1 ./deploy/backup.sh   # safety copy of the current state first; rotating here could delete $file
docker compose stop app
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --single-transaction' < "$file"
docker compose start app
echo "Restore complete."
