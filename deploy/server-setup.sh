#!/bin/bash
# One-time setup of a fresh Ubuntu 24.04 server for OCTO (EC2, Lightsail or any VPS).
# Installs: 2 GB swap, Node.js 24, git, Caddy (HTTPS). Safe to run twice.
# Run as the default user (ubuntu):  bash deploy/server-setup.sh
set -euo pipefail

echo "== Timezone: India (log times match the app's IST) =="
sudo timedatectl set-timezone Asia/Kolkata

echo "== Swap: 2 GB so the build never runs out of memory =="
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

echo "== System updates + git =="
sudo apt-get update
sudo DEBIAN_FRONTEND=noninteractive apt-get -y upgrade
sudo apt-get install -y git curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https unattended-upgrades

echo "== Node.js 24 (NodeSource) =="
if ! node -v 2>/dev/null | grep -q '^v24'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node -v && npm -v

echo "== Caddy (automatic HTTPS) =="
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
  sudo apt-get update
  sudo apt-get install -y caddy
fi

echo "== App folder + log folder =="
sudo mkdir -p /opt/octo /var/log/getocto
sudo chown "$USER":"$USER" /opt/octo /var/log/getocto
sudo chmod 750 /var/log/getocto

echo "Done. Next: clone the repo into /opt/octo (see docs/deploy.md step 9)."
