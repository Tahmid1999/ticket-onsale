# Load test

Many fans, one 500-seat show. Each fan is a guest who joins the queue, keeps a socket on the
seat map, holds 1 to 4 seats, and either pays through the stub or walks away.

A fan asks the API for what a browser tab asks for: the page's three reads, then the socket and
the join together, then its place in the queue every 3 s until a push or a poll brings the pass.
Two things differ. The socket opens as a WebSocket, where a browser starts with long polling and
upgrades, which is a few requests more per fan. And a dropped socket counts as an error and is
not opened again.

## Run it locally

Needs k6 2.x, Docker and Node 22. Start the stack as described at the top of
`deploy/docker-compose.local.yml`, then, from the repo root:

```sh
dc="docker compose -p tonsale-local --env-file <db.env> \
  -f deploy/docker-compose.prod.yml -f deploy/docker-compose.local.yml"

# The database is only reachable inside the stack, hence --i-mean-it (the host is "postgres").
tool="$dc run --rm -T -v $PWD/load:/app/load:ro seed node"
show=$($tool load/setup.mjs --i-mean-it)

load/collect.sh stats.csv tonsale-local &    # stop it after the run
BOT_KEY=... k6 run --summary-export=k6.json \
  -e API_URL=http://127.0.0.1:8480 -e SHOW_ID=$show -e FANS=50 load/onsale.js

$tool load/check.mjs $show > check.json
node load/summary.mjs k6.json stats.csv check.json > summary.md
$tool load/setup.mjs --clean $show --i-mean-it
```

In Git Bash, put `MSYS_NO_PATHCONV=1` in front of the `$tool` commands.

k6 reads `BOT_KEY` from the environment; do not pass it with `-e`, and do not use
`--http-debug`, which would print it.

`.github/workflows/load.yml` does all of this on a GitHub machine, with the server's nginx site
in front of Caddy, and keeps what it measured as an artifact:

```sh
gh workflow run load.yml --ref slice-5 -f fans=500
```

Add `-f limits="caddy=0.25:128m redis=0.5:256m"` to try other CPU and memory limits than the
server's, and `-f api_ref=<full commit id>` to run the API of an older commit. `machine.txt` of a
run names both. Runs that count are kept in [results/](results/README.md).

| variable | default | meaning |
| --- | --- | --- |
| `FANS` | 50 | fans, one iteration and one socket each |
| `RAMP` | 60 | seconds over which they arrive |
| `ABANDON` | 0.1 | share who hold seats and do not pay |
| `WATCH` | 120, or `FANS/50 + 60` if larger | seconds a socket stays, and the longest queue wait |

## What it measures

- `queue_wait`: join to admission.
- `hold_ms`: each hold request, refused ones included. `hold_conflicts` counts lost races.
- `pay_ms`: pay to ticket, including the card typing pause and the stub's bank delay.
- `diff_lag`: from the commit of the oldest change in a seat update to its arrival, so the
  250 ms batching is included. Run k6 on a clock synced with the server, or it is off by
  the difference.
- `push_gap`: between two queue positions pushed to the same waiting fan. The queue moves once
  a second, so gaps well over 1 s, and short ones right after them, mean the API cannot keep up
  with its sockets.
- `sold_out_at`: when a fan first found no free seat. Abandoned seats stay held for 8 minutes.
- `errors`, by step. The run fails if they exceed 1% of fans.
- After the run, `check.mjs` reads the database: seats sold twice, payments with no ticket,
  sold seats with no ticket and the ledger sum must all be zero. Wait until `in_flight` is 0.
- `collect.sh`: CPU and memory per container, Postgres connections and lock waits, Redis
  operations and clients, connections waiting for each API server and those turned away, open
  files of `docker-proxy`. Also the whole machine, and k6 when it runs on the same one: if either
  is full, the run says nothing about the app.

`setup.mjs --clean` removes the show, its keys in Redis, and every bot guest made since the show
went on sale from the address the run came from. Do not clean one show while another run from
the same address is going: its waiting guests would go too.
