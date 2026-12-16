#!/usr/bin/env bash
# One-time preparation of a fresh Ubuntu 22.04/24.04 VPS (run as root or with sudo).
# Installs Docker Engine + Compose plugin from Docker's official apt repository, enables a firewall
# (SSH, HTTP, HTTPS only), adds swap for builds on small plans, and turns on security updates.
#
# On a server that is already configured (firewall, swap, updates — e.g. one that also hosts another
# site behind nginx), run with --docker-only to install Docker and nothing else.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then echo "Run with sudo"; exit 1; fi
DOCKER_ONLY=false
[ "${1:-}" = "--docker-only" ] && DOCKER_ONLY=true

apt-get update
apt-get install -y ca-certificates curl gnupg

# Docker (official repository)
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker

mkdir -p /opt/war-of-captains
if [ "$DOCKER_ONLY" = true ]; then
  echo "Docker installed (--docker-only: firewall, swap and updates left untouched)."
  exit 0
fi

apt-get install -y ufw unattended-upgrades

# Firewall: only SSH + web. Postgres is never published (internal Docker network).
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

# 2 GB swap helps `next build` on 4 GB plans (skipped if swap already exists).
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-swappiness.conf
fi

dpkg-reconfigure -f noninteractive unattended-upgrades

echo "Done. Upload the project to /opt/war-of-captains, create .env, then run ./deploy/deploy.sh"
