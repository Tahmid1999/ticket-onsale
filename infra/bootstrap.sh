#!/bin/bash
# Docker from Docker's own apt repository, a firewall that lets in only SSH and web
# traffic, key-only SSH, and the directory deploy.sh expects. Safe to run twice.
#
# Make sure your own SSH key logs in before this runs: it turns password logins off, and
# without a working key the only way back in is Hostinger's browser console.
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

# Key-only SSH. A drop-in named to sort first, because sshd keeps the first value it reads
# and cloud images ship their own file that turns passwords on.
cat > /etc/ssh/sshd_config.d/01-keys-only.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
CONF
sshd -t
# try-reload-or-restart: on a fresh socket-activated Ubuntu 24.04 ssh.service isn't running
# yet, and a plain reload would exit non-zero and stop the script under set -e.
systemctl try-reload-or-restart ssh
