#!/bin/bash
# Runs the real Caddyfile in front of two small servers that become busy, then one of them dies.
# A busy server answers Caddy's health check late. If Caddy takes that for dead, it sends nobody
# there any more, and with both servers busy every fan gets a 503.
# Needs Docker: bash deploy/caddy-busy.test.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would rewrite the container paths

name=caddy-busy-test-$$
here="$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })"

cleanup() {
  docker rm -f "$name" "$name-api1" "$name-api2" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$name" >/dev/null

for api in api1 api2; do
  docker run -d --name "$name-$api" --network "$name" --network-alias "$api" \
    node:22-slim node -e '
      let wait = 0;
      const server = require("http").createServer((req, res) => {
        if (req.url === "/be-busy") wait = 8000;
        if (req.url === "/die") {
          server.close();
          // close() leaves busy connections open, and the health check would go on over one of them.
          server.closeAllConnections();
        }
        if (req.url !== "/health") return res.end("ok");
        setTimeout(() => res.end("ok"), wait);
      });
      server.listen(4130);
      // Keeps the container, and with it the address, when the server is gone.
      setInterval(() => {}, 1000);
    ' >/dev/null
done
docker run -d --name "$name" --network "$name" \
  -v "$here/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.10-alpine >/dev/null

docker exec -i -e CADDY="http://$name" "$name-api1" node - <<'JS' || {
const http = require('http');

const get = (url) =>
  new Promise((done) => {
    http
      .get(url, { agent: false }, (res) => res.resume().on('end', () => done(res.statusCode)))
      .on('error', (err) => done(err.code));
  });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Four fans a second, each a new one without a cookie. Returns the answers that were not a 200.
async function failures(seconds) {
  const bad = [];
  for (let i = 0; i < seconds * 4; i++) {
    const status = await get(`${process.env.CADDY}/shows`);
    if (status !== 200) bad.push(status);
    await sleep(250);
  }
  return bad;
}

async function main() {
  for (let i = 0; i < 60; i++) {
    if ((await get(`${process.env.CADDY}/shows`)) === 200) break;
    await sleep(500);
  }

  await get('http://api1:4130/be-busy');
  await get('http://api2:4130/be-busy');
  // Two rounds of health checks and the time for an answer.
  const busy = await failures(30);
  console.log(`both servers busy for 30 seconds: ${busy.length} of 120 requests failed`);
  if (busy.length) throw new Error(`a busy server is taken for dead: ${[...new Set(busy)]}`);

  await get('http://api2:4130/die');
  await sleep(11_000);
  const dead = await failures(5);
  console.log(`one server gone for 11 seconds: ${dead.length} of 20 requests failed`);
  if (dead.length) throw new Error(`a dead server still gets requests: ${[...new Set(dead)]}`);
  console.log('ok: a busy server stays in, a dead one is out after one round');
}

main().catch((err) => {
  console.log(`FAIL: ${err.message}`);
  process.exit(1);
});
JS
  docker logs --tail 20 "$name" 2>&1 || true
  exit 1
}
