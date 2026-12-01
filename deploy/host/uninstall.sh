#!/bin/sh
# Removes the stack and everything install.sh added, and nothing else. Run as root.
# The database volume goes too: every ticket and order on this box is lost.
set -u
if [ -d /srv/ticket-onsale/repo ]; then
  docker compose --env-file /srv/ticket-onsale/db.env -f /srv/ticket-onsale/repo/deploy/docker-compose.prod.yml down --volumes
fi
rm -f /etc/nginx/sites-enabled/ticket-onsale /etc/nginx/sites-available/ticket-onsale
nginx -t && systemctl reload nginx
certbot delete --cert-name tickets-api.tahmidalavi.com --non-interactive 2>/dev/null
rm -rf /var/www/ticket-onsale-acme
echo "ticket-onsale removed; /srv/ticket-onsale and the deploy user are left for you to delete"
