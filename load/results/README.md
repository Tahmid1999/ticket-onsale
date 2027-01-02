# Load test results

One folder per commit that ran, and in it one folder per number of fans. Nothing in here is
edited by hand except this page.

`summary.md` is the short version. It is made from `k6.json` (what the fans saw), `stats.csv`
(CPU, memory, Postgres and Redis, one sample about every 2 seconds) and `check.json` (counted in
the database after the run). `containers.txt` says how often each container was stopped by its
own CPU limit, `top.txt` and `machine.txt` describe the machine, and every container has its log,
cut to the last 5,000 lines.

## 1 January 2027, `28d565f`: before any fix

GitHub machines with 4 cores that run the fans and the whole stack together. They show what
breaks first. They do not show what the live server can carry.

| fans | requests | failed | errors | hold p95 | queue wait p95 | seats sold | sold twice | paid, no ticket | Caddy stopped by its CPU limit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [50](2027-01-01-28d565f/50/summary.md) | 733 | 0 | 2 | 23 ms | 0.95 s | 76 | 0 | 0 | 5 of 554 periods |
| [500](2027-01-01-28d565f/500/summary.md) | 5,404 | 0 | 4 | 95 ms | 1.0 s | 444 | 0 | 0 | 20 of 1,370 |
| [2,000](2027-01-01-28d565f/2000/summary.md) | 15,250 | 1,058 (7%) | 1,258 | 2.8 s | 16.2 s | 446 | 0 | 0 | 698 of 1,289 |
| [5,000](2027-01-01-28d565f/5000/summary.md) | 17,469 | 6,513 (37%) | 5,912 | 17.4 s | 30.8 s | 259 | 0 | 0 | 796 of 1,318 |
| [10,000](2027-01-01-28d565f/10000/summary.md) | 22,100 | 13,352 (60%) | 10,539 | 9.2 s | 64.7 s | 305 | 0 | 0 | 706 of 1,372 |

An error is one step of a fan's visit that went wrong. Most are failed requests; a live
connection that was refused is an error too, but k6 does not count it as a request. A period is
0.1 s. The queue wait counts only fans who were let in, and only they can try for a
seat, so at 5,000 and 10,000 fans both times leave out everybody who never got that far. The CPU
model differs from run to run and is in `machine.txt`.

## 2 January 2027, `8d95250`: after the fixes

The same test on the same kind of machine.

| fans | requests | failed | errors | hold p95 | queue wait p95 | seats sold | sold twice | paid, no ticket | Caddy stopped by its CPU limit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [50](2027-01-02-8d95250/50/summary.md) | 761 | 0 | 0 | 19 ms | 0.97 s | 114 | 0 | 0 | 0 of 569 periods |
| [500](2027-01-02-8d95250/500/summary.md) | 5,795 | 0 | 0 | 71 ms | 0.95 s | 452 | 0 | 0 | 0 of 1,288 |
| [2,000](2027-01-02-8d95250/2000/summary.md) | 18,078 | 0 | 0 | 2.3 s | 3.9 s | 449 | 0 | 0 | 0 of 1,789 |
| [5,000](2027-01-02-8d95250/5000/summary.md) | 64,481 | 25 | 923 | 5.0 s | 37.9 s | 454 | 0 | 0 | 0 of 2,134 |
| [10,000](2027-01-02-8d95250/10000/summary.md) | 144,308 | 6,354 (4%) | 10,118 | 9.1 s | 79.9 s | 420 | 0 | 0 | 0 of 2,809 |

Two more runs with one thing set back, to see what each change did:

| run | requests | failed | errors | hold p95 | queue wait p95 | seats sold | sold twice | paid, no ticket | Caddy stopped by its CPU limit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [2,000, old limits for Caddy](2027-01-02-8d95250/2000-old-caddy/summary.md) | 14,733 | 1,506 (10%) | 1,660 | 1.9 s | 20.2 s | 442 | 0 | 0 | 620 of 1,256 |
| [5,000, API of `28d565f`](2027-01-02-8d95250/5000-old-api/summary.md) | 60,178 | 30 | 1,725 | 9.5 s | 36.9 s | 457 | 0 | 0 | 0 of 2,122 |

The queue waits are longer than before because now nearly everybody gets in, and the show admits
50 fans a second. From 5,000 fans on the machine was full: k6 alone took up to 2.8 of the 4
cores, and 3.9 at 10,000. Those rows say as much about the test machine as about the app.

## 2 January 2027, `123a105`: why live connections are refused

The same app as `8d95250`. Only `collect.sh` changed: it now also counts the connections that wait
for each API server.

| fans | requests | failed | errors | hold p95 | queue wait p95 | longest line, api1 / api2 | turned away | connections opened | seats sold | sold twice | paid, no ticket |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [3,500](2027-01-02-123a105/3500/summary.md) | 33,406 | 0 | 0 | 2.1 s | 10.5 s | 210 / 165 | 0 | 6,046 | 467 | 0 | 0 |
| [5,000, first run](2027-01-02-123a105/5000-1/summary.md) | 68,254 | 0 | 0 | 2.0 s | 38.3 s | 336 / 372 | 0 | 8,249 | 449 | 0 | 0 |
| [5,000, second run](2027-01-02-123a105/5000-2/summary.md) | 46,579 | 16 | 2,550 | 8.4 s | 26.1 s | 512 / 512 | 48,904 | 15,830 | 456 | 0 | 0 |

New connections wait in a line until the API takes them. Node takes one each time it goes round
its loop, so a busy API takes them slowly. The line is full at 512. After that Linux ignores new
attempts, and Caddy gives up on one after 3 seconds.

Only live connections are refused this way. Each of them needs a new connection, while a plain
request can use one that is already open. But Caddy kept no more than 32 open per API server, so
plain requests stood in the same line: 15,830 connections for 5,000 fans.

The 16 failed requests are a different fault. The API hangs up on a connection after 5 idle
seconds, and a POST that Caddy sends at that moment is lost.

The two runs at 5,000 fans had the same code and different CPUs: a Xeon 6975P-C in the first, an
EPYC 7763 in the second.

## 2 January 2027, `5804d53`: Caddy keeps its connections

Caddy now keeps up to 1,000 idle connections open per API server instead of 32. It closes them
after 3 seconds, before the API does.

| fans | requests | failed | errors | hold p95 | queue wait p95 | longest line, api1 / api2 | turned away | connections opened | seats sold | sold twice | paid, no ticket |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [5,000, first run](2027-01-02-5804d53/5000-1/summary.md) | 52,866 | 0 | 1,347 | 9.3 s | 34.1 s | 512 / 512 | 26,297 | 11,605 | 447 | 0 | 0 |
| [5,000, second run](2027-01-02-5804d53/5000-2/summary.md) | 59,950 | 0 | 547 | 5.8 s | 36.4 s | 513 / 512 | 12,804 | 9,878 | 452 | 0 | 0 |
| [5,000, third run](2027-01-02-5804d53/5000-3/summary.md) | 40,761 | 4,681 (11%) | 4,545 | 6.8 s | 14.6 s | 512 / 512 | 7,266 | 7,301 | 411 | 0 | 0 |
| [5,000, fourth run](2027-01-02-5804d53/5000-4/summary.md) | 68,683 | 0 | 0 | 1.9 s | 38.5 s | 303 / 365 | 0 | 7,163 | 434 | 0 | 0 |
| [10,000](2027-01-02-5804d53/10000/summary.md) | 76,280 | 5,478 (7%) | 10,849 | 15.9 s | 46.7 s | 512 / 513 | 156,985 | 11,782 | 365 | 0 | 0 |

It helped and was not enough. In three of the four runs at 5,000 fans no request failed at all, but
in two of them the line still filled up and live connections were refused. Only the fourth run
never filled it. Its CPU was faster: k6 took 1.8 cores there and 2.4 to 2.7 in the others.

The third run shows how bad a full line can get. Caddy's health check has to stand in it too. When
it got no answer within 3 seconds, Caddy took both API servers for dead, and for 7 seconds every
request got an error. The log line of that check is cut off. What points to it is the time, both
lines being full just then, and that Caddy has no other way here to mark a server as down.

The CPUs were an EPYC 7763, two times an EPYC 9V74 and an EPYC 9V45, and an EPYC 7763 at 10,000.
There k6 took 3.8 of the 4 cores.
