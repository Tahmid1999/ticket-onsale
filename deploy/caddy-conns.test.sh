#!/bin/bash
# Runs the real Caddyfile in front of a small server and counts the connections Caddy opens.
# A busy API takes new connections slowly, and the line for them has an end. So plain requests
# have to share open ones. If they don't, the fans' live connections wait longer or are turned away.
# Needs Docker: bash deploy/caddy-conns.test.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would rewrite the container paths

name=caddy-conns-test-$$
here="$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })"

cleanup() {
  docker rm -f "$name" "$name-api" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$name" >/dev/null

# Stands in for both API servers. Like them it hangs up an idle connection after 5 seconds.
docker run -d --name "$name-api" --network "$name" --network-alias api1 --network-alias api2 \
  node:22-slim node -e '
    let opened = 0;
    let hungUp = 0;
    const server = require("http").createServer((req, res) => {
      if (req.url === "/counts") return res.end(JSON.stringify({ opened, hungUp }));
      setTimeout(() => res.end("ok"), req.url === "/health" ? 0 : 200);
    });
    server.on("connection", () => opened++);
    server.on("timeout", (socket) => {
      hungUp++;
      socket.destroy();
    });
    server.listen(4130);
  ' >/dev/null
docker run -d --name "$name" --network "$name" \
  -v "$here/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.10-alpine >/dev/null

docker exec -i -e CADDY="http://$name" "$name-api" node - <<'JS' || {
const http = require('http');

const get = (url) =>
  new Promise((done, fail) => {
    http
      .get(url, { agent: false }, (res) => {
        let body = '';
        res.on('data', (part) => (body += part));
        res.on('end', () => done({ status: res.statusCode, body }));
      })
      .on('error', fail);
  });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function main() {
  for (let i = 0; i < 60; i++) {
    const up = await get(`${process.env.CADDY}/health`).catch(() => null);
    if (up?.status === 200) break;
    await sleep(500);
  }
  for (let wave = 0; wave < 4; wave++) {
    const fans = Array.from({ length: 300 }, () => get(`${process.env.CADDY}/shows`));
    const refused = (await Promise.all(fans)).filter((res) => res.status !== 200);
    if (refused.length) throw new Error(`${refused.length} requests failed`);
  }
  await sleep(8000);
  const { opened, hungUp } = JSON.parse((await get('http://api1:4130/counts')).body);
  console.log(`4 times 300 requests at once: ${opened} connections opened, ${hungUp} closed by the API`);
  // 300 are needed. A few more come from the uneven split between the two servers.
  if (opened > 450) throw new Error('requests do not share connections');
  // A POST that lands on a connection the API has just closed is lost; Caddy does not repeat it.
  if (hungUp) throw new Error('the API hangs up before Caddy does');
  console.log('ok: requests share connections and Caddy is the one that closes them');
}

main().catch((err) => {
  console.log(`FAIL: ${err.message}`);
  process.exit(1);
});
JS
  docker logs --tail 20 "$name" 2>&1 || true
  exit 1
}
