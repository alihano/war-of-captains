#!/usr/bin/env sh
# Copies the running app's hashed JS/CSS (.next/static) to the host, where nginx serves it straight from disk with a
# year-long cache and pre-gzipped copies — the app doesn't spend its CPU on these files. Files from earlier builds are kept for 14 days so pages
# that are already open keep loading; anything missing on disk still falls back to the app (nginx try_files).
# Run by deploy.sh after the app is healthy; safe to run by hand.
set -eu
cd "$(dirname "$0")/.."
dest=/var/www/war-of-captains-static/_next/static
mkdir -p "$dest"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
docker compose cp app:/app/.next/static/. "$tmp/"
cp -r "$tmp/." "$dest/"
find "$dest" -type f \( -name '*.js' -o -name '*.css' -o -name '*.json' -o -name '*.svg' \) -exec gzip -kf9 {} \;
find "$dest" -type f -mtime +14 -delete
find "$dest" -type d -empty -delete
chmod -R a+rX /var/www/war-of-captains-static
echo "Static files synced to $dest ($(du -sh "$dest" | cut -f1))"
