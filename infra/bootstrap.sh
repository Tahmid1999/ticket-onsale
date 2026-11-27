#!/bin/bash
# Docker from Docker's own apt repository, a firewall that lets in only SSH and web
# traffic, and the directory deploy.sh expects. Safe to run twice.
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git ufw

if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi

ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

mkdir -p /srv/ticket-onsale
