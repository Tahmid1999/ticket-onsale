#!/bin/bash
# Runs the real Caddyfile with no API behind it, so Caddy logs an error for every request,
# and checks that the log says what failed but not who asked.
# Needs Docker: bash deploy/caddy-log.test.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would rewrite the container paths

image=caddy:2.10-alpine
name=caddy-log-test-$$
here="$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })"
visitor=203.0.113.7

cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "FAIL: $1"
  docker logs --tail 20 "$name" 2>&1 || true
  exit 1
}

docker run -d --name "$name" --network none \
  -v "$here/Caddyfile:/etc/caddy/Caddyfile:ro" "$image" >/dev/null

# Until the first health check fails, Caddy still tries the API and logs a different error.
logs=
for _ in $(seq 1 20); do
  docker exec "$name" wget -qO /dev/null --header "X-Forwarded-For: $visitor" \
    http://127.0.0.1/shows/demo 2>/dev/null || true
  logs=$(docker logs "$name" 2>&1)
  [[ $logs == *'no upstreams available'* ]] && break
  sleep 0.5
done

[[ $logs == *'no upstreams available'* ]] || fail 'no error was logged'
[[ $logs == *'"uri":"/shows/demo"'* ]] || fail 'the error does not say which request failed'
[[ $logs != *"$visitor"* ]] || fail "the visitor's address is in the log"
echo "ok: errors are logged without the visitor's address"
