#!/bin/bash
# Runs on the VPS from the repo clone: bash ./deploy/deploy.sh. The workflow pulls first, so
# this script is never replaced while bash is still reading it.
# Reads /srv/ticket-onsale/db.env (database passwords, compose only) and
# /srv/ticket-onsale/.env (app secrets, handed to the containers).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
compose=(docker compose --env-file /srv/ticket-onsale/db.env -f "$root/deploy/docker-compose.prod.yml")

"${compose[@]}" build

# Data stores first, so the migration runs before the API and worker touch the schema.
"${compose[@]}" up -d --wait postgres redis
"${compose[@]}" run --rm --no-deps migrate
"${compose[@]}" up -d --wait

# git writes a changed Caddyfile as a new file, and a running container keeps the old one.
"${compose[@]}" up -d --wait --force-recreate --no-deps caddy

# The seed sells through the public URL, so it waits until that answers: nginx on the host,
# then Caddy, then a replica. On a first deploy the A record may still be propagating.
"${compose[@]}" run --rm --no-deps --entrypoint node seed -e '
  const url = process.env.PUBLIC_API_URL + "/health";
  (async () => {
    for (let i = 1; i <= 60; i++) {
      try {
        if ((await fetch(url, { signal: AbortSignal.timeout(5000) })).ok) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 5000));
    }
    console.error("gave up waiting for " + url);
    process.exit(1);
  })();
'

# Any non-zero exit fails the deploy. The seed itself tells a finished demo (exit 0,
# "already seeded") from a half-sold one (it finishes the selling) from a database it
# must not touch (refuses, exit 1).
"${compose[@]}" run --rm --no-deps seed

"${compose[@]}" run --rm --no-deps smoke
