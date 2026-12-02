# ticket-onsale

A ticket on-sale that holds up when everyone clicks at once: a queue, seat holds, Stripe checkout in test mode and signed tickets. Live at **https://tickets.tahmidalavi.com**.

The home page runs a race. 2,000 bots go after 500 seats in two stores at the same moment. The **naive store** is a deliberately broken copy I built the way a lot of ticket sites are, so the bug can be watched next to the fix. **This store** is the real one.

https://github.com/user-attachments/assets/ddeb6811-5067-46eb-9203-19d9fbbbe7ee

A 1-minute demo. A race on the live site, then one fan buying a seat with a test card. Also on [YouTube](https://youtu.be/ewH1yoQGwY4).

## A race on the live server

| | naive store | this store |
|---|---|---|
| tickets issued for 500 seats | 704 | 500 |
| oversold | 204 | 0 |
| charged for a seat they didn't get | 136 | 0 |

The numbers move a little from race to race. The naive column has never come out at zero. This store always does.

## How it works

https://github.com/user-attachments/assets/eaef523e-b332-4012-88bd-b3df97c82728

The technical walkthrough, about 4 minutes, also on [YouTube](https://youtu.be/WNOsSjDxdUw) with chapters. The short version:

- **Queue.** Every fan joins a Redis sorted set. A worker job admits a fixed number each second and hands out a signed pass that lasts 10 minutes. A tab that stops checking in for 2 minutes loses its place. Before the sale opens, places are drawn at random.
- **Who gets a seat.** One write: `UPDATE "Seat" SET status = 'held' ... WHERE id = ANY($seats) AND status = 'free'`. Two fans clicking the same seat can't both win, so there is nothing to clean up afterwards. The naive store reads first and writes later, which is the whole bug.
- **Holds.** 8 minutes, then 5 to pay. A sweep job releases expired holds every 5 s. Changes go out over Socket.IO through the Redis adapter, so both API copies reach every browser.
- **Payment.** The card is authorized first. The ticket is written, then the money is captured. If the seat can't be confirmed, the authorization is cancelled.
- **Webhooks.** Stripe's signature is checked, then each event becomes a BullMQ job with a fixed id, so a repeated delivery is handled once. Failed steps retry with growing delays.
- **Ledger.** Every payment is posted to a double-entry ledger. The lines of an entry must sum to zero, and the same reference posted twice is a no-op.
- **Tickets.** The QR payload is signed with Ed25519 and kept on the device, so it opens without signal and the door only checks the signature.

The web app is Next.js 15 (English and German), with the hall drawn in CSS 3D over a real ARIA grid, so it works with a keyboard and a screen reader. `/en/ops` is a read-only ops view (sales, holds, webhooks, ledger, races) and `/en/hood` streams live system events.

## How it runs

- Web on Vercel. API on one shared 8-core server that also runs other services: host nginx ends TLS, Caddy balances two API copies, then a worker, Postgres and Redis. Each container has a CPU and memory cap, 5.25 cores in total. A full race peaked at a load of 7.2, and the other services on the box kept answering.
- CI on every push: lint, types, 49 unit and 166 end-to-end API tests against real Postgres and Redis, 44 Playwright tests on a production build (phone widths, keyboard only, German, the API down), and `terraform validate`.
- Deploy is a manual GitHub Actions workflow. It logs in as a `deploy` user with no sudo, pulls `main`, builds, runs migrations, waits for every container to report healthy, seeds the demo and runs 6 smoke checks against the public URLs. `deploy/deploy.sh` holds the steps.
- `infra/` is Terraform for two Cloudflare DNS records and nothing else in the zone. `deploy/host/install.sh` adds one nginx site and its certificate to a box that already runs other things, and `uninstall.sh` takes exactly that back out.
- Secrets are generated on the server and never leave it. The API refuses to start without an `sk_test_` key, and the web app ignores a live publishable key, so no real card can be charged.

## Run it locally

Needs Node 22 and Docker.

```sh
docker compose up -d                 # Postgres on 5450, Redis on 6390
cp .env.example api/.env             # fill the secrets; the comments say how
cd api && npm ci && npm run migrate && npm run seed
npm run start:dev                    # API on 4130
npm run start:worker                 # queue, sweeps, races (second terminal)
cd ../web && npm ci && npm run dev   # web on 3150
```

Tests: `npm test` and `npm run test:e2e` in `api/`, `npm run test:e2e` in `web/`. Don't run the API and web end-to-end suites at the same time; both use port 4130.

## Known limits

- The race runs on compressed times: a hold lasts 20 s instead of 8 minutes.
- While a race is running, "charged for a lost seat" also counts charges whose ticket hasn't been written yet, so it can overshoot before it settles. The number at the end is right.
- The queue screen only shows a line when there is one. On a quiet demo you're admitted straight away.
- One box, one Postgres, one Redis. It shows the design holds under a burst on modest hardware; it is not a multi-region setup.
- Payments are Stripe test mode only, by design.
