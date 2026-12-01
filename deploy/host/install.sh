#!/bin/sh
# Puts the API behind the box's own nginx, on a box that already runs other sites.
# Run as root from this folder once the tickets-api A record points here:
#   sh install.sh
# It touches only what uninstall.sh removes: one nginx site, its certificate and
# the ACME folder. No firewall rule changes: 80 and 443 are open already, and the
# compose stack publishes Caddy on 127.0.0.1 only.
set -eu
HOST=tickets-api.tahmidalavi.com
here=$(cd "$(dirname "$0")" && pwd)
site=/etc/nginx/sites-available/ticket-onsale
link=/etc/nginx/sites-enabled/ticket-onsale
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# deploy.sh needs Compose v2. Ubuntu's docker.io ships without it; the matching
# package comes from the same archive.
if ! docker compose version >/dev/null 2>&1; then
  apt-get update
  apt-get install -y docker-compose-v2
fi

# 8180 is Caddy's loopback port; something else on it would take the API's traffic.
if ss -Htln 'sport = :8180' | grep -q . && ! docker ps --format '{{.Names}}' | grep -q '^ticket-onsale-caddy-'; then
  echo "port 8180 is taken by something else; pick another in both compose and nginx-https.conf" >&2
  exit 1
fi

# nginx is shared. A new site file is tested before it replaces the old one; if
# nginx rejects it, the previous file goes back (or, on a first install, the site
# stays off), so the other sites never see a broken config.
apply_site() {
  [ -f "$site" ] && cp "$site" "$tmp/site.previous"
  cp "$1" "$site"
  ln -sf "$site" "$link"
  if ! nginx -t 2>/dev/null; then
    if [ -f "$tmp/site.previous" ]; then
      cp "$tmp/site.previous" "$site"
    else
      rm -f "$link" "$site"
    fi
    nginx -t
    echo "nginx rejected the new $site; the previous state is back" >&2
    exit 1
  fi
  systemctl reload nginx
}

install -d -m 755 /var/www/ticket-onsale-acme
if [ ! -f "/etc/letsencrypt/live/$HOST/fullchain.pem" ]; then
  apply_site "$here/nginx-http.conf"
  # Uses the box's existing ACME account; with several accounts certbot would ask
  # which one, so pass --account then.
  certbot certonly --webroot -w /var/www/ticket-onsale-acme -d "$HOST" \
    --non-interactive --keep-until-expiring --deploy-hook 'systemctl reload nginx'
fi
cat "$here/nginx-http.conf" "$here/nginx-https.conf" > "$tmp/site.new"
apply_site "$tmp/site.new"

install -d -m 750 /srv/ticket-onsale
echo "done: https://$HOST goes to 127.0.0.1:8180 once the stack is up"
