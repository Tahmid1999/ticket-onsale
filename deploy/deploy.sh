#!/bin/bash
# Runs on the VPS, from a clone of the repo. Reads /srv/ticket-onsale/.env.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
compose=(docker compose --env-file /srv/ticket-onsale/.env -f "$root/deploy/docker-compose.prod.yml")

git -C "$root" pull --ff-only

"${compose[@]}" build

# Data stores first, so the migration runs before the API and worker touch the schema.
"${compose[@]}" up -d --wait postgres redis
"${compose[@]}" run --rm --no-deps api1 npm run migrate
"${compose[@]}" up -d --wait

# The seed sells tickets through the live API and the worker's bots, so it goes after
# `up`. It refuses when a workspace exists, which is how a second deploy skips it.
set +e
seed_out="$("${compose[@]}" run --rm --no-deps api1 node dist/seed/seed.js 2>&1)"
seed_rc=$?
set -e
echo "$seed_out"
if [ "$seed_rc" -ne 0 ]; then
  if grep -q "seed refused" <<<"$seed_out"; then
    echo "seed skipped: already seeded"
  else
    echo "seed failed" >&2
    exit "$seed_rc"
  fi
fi

# Inside the worker container so BOT_KEY never leaves the VPS and Node is not needed on the host.
"${compose[@]}" run --rm --no-deps \
  -v "$root/deploy/smoke.mjs:/app/smoke.mjs:ro" \
  worker sh -c 'node smoke.mjs "$WEB_ORIGIN" "$PUBLIC_API_URL"'
