# Load test results

One folder per commit that ran, and in it one folder per number of fans. Nothing in here is
edited by hand except this page.

`summary.md` is the short version. It is made from `k6.json` (what the fans saw), `stats.csv`
(CPU, memory, Postgres and Redis, one sample about every 2 seconds) and `check.json` (counted in
the database after the run). `containers.txt` says how often each container was stopped by its
own CPU limit, `top.txt` and `machine.txt` describe the machine, and every container has its log,
cut to the last 5,000 lines. nginx writes one line for every refused request, so its log is zipped
where it got big.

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

## 2 January 2027, `160260d`: each API server listens on 8 sockets

Node takes in one waiting connection per socket each time it goes round its loop. Each API server
now opens its port 8 times, and the kernel spreads the new connections over the 8 lines.

| fans | requests | failed | errors | hold p95 | queue wait p95 | longest line, api1 / api2 | turned away | connections opened | seats sold | sold twice | paid, no ticket |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [50](2027-01-02-160260d/50/summary.md) | 724 | 0 | 0 | 0.01 s | 0.9 s | 0 / 0 | 0 | 147 | 113 | 0 | 0 |
| [500](2027-01-02-160260d/500/summary.md) | 5,658 | 0 | 0 | 0.05 s | 0.9 s | 0 / 0 | 0 | 631 | 450 | 0 | 0 |
| [2,000](2027-01-02-160260d/2000/summary.md) | 17,634 | 0 | 1 | 1.0 s | 1.0 s | 26 / 9 | 0 | 2,370 | 449 | 0 | 0 |
| [5,000, first run](2027-01-02-160260d/5000-1/summary.md) | 48,861 | 0 | 1,782 | 15.4 s | 26.5 s | 1,183 / 2,781 | 0 | 14,520 | 444 | 0 | 0 |
| [5,000, second run](2027-01-02-160260d/5000-2/summary.md) | 59,466 | 0 | 1 | 4.6 s | 37.0 s | 453 / 403 | 0 | 9,660 | 441 | 0 | 0 |
| [5,000, third run](2027-01-02-160260d/5000-3/summary.md) | 50,080 | 0 | 1,038 | 10.1 s | 26.7 s | 1,165 / 945 | 0 | 12,677 | 453 | 0 | 0 |
| [5,000, fourth run](2027-01-02-160260d/5000-4/summary.md) | 68,942 | 0 | 0 | 3.6 s | 38.5 s | 306 / 374 | 0 | 7,926 | 451 | 0 | 0 |
| [10,000](2027-01-02-160260d/10000/summary.md) | 225,348 | 183,955 (82%) | 187,295 | 15.8 s | 46.3 s | 2,947 / 3,015 | 0 | 16,868 | 280 | 0 | 0 |

Nobody is turned away any more, and up to 5,000 fans no request failed. The second run at 5,000 had
the same CPU model as two of the runs above, an EPYC 9V74: 1 error now, 547 and 4,545 before.

The errors left at 5,000 are nearly all live connections that came late. The test gives a fan 15
seconds from opening the connection to being in the room of the show. The first and the third run were
on an Intel Xeon 8573C, where opening alone took more than 6 seconds for half of the fans and up to 22
for the last ones. A late fan is not lost, because the page also asks every 3 seconds. In the third run
k6 started 4,953 fans and not 5,000.

The run at 10,000 broke in a new place. When all fans had arrived, after about a minute, every
connection from nginx to Caddy was refused, and that stayed so until the end. Caddy itself was fine.
nginx reaches it through docker-proxy, a small program of Docker's that passes connections into a
container. `top.txt` shows it running until that moment and not after it.

## 2 January 2027, `c99d327`: two more runs at 10,000, counting docker-proxy's open files

The API and Caddy are the same as above. Only the recording is new.

| fans | requests | failed | errors | hold p95 | queue wait p95 | longest line, api1 / api2 | turned away | connections opened | seats sold | sold twice | paid, no ticket | docker-proxy, open files |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [10,000, first run](2027-01-02-c99d327/10000-1/summary.md) | 80,365 | 12,210 (15%) | 12,083 | 8.9 s | 39.6 s | 1,768 / 1,772 | 0 | 14,618 | 342 | 0 | 0 | 47,094 of 65,536 |
| [10,000, second run](2027-01-02-c99d327/10000-2/summary.md) | 248,917 | 206,972 (83%) | 209,538 | 13.8 s | 33.4 s | 3,436 / 3,321 | 0 | 17,623 | 368 | 0 | 0 | 59,404 of 65,536, then gone |

docker-proxy holds six open files for each connection, and GitHub's machine allows it 65,536. That is
enough for about 10,900 connections at once. In its source, any error while it takes in a connection
ends it for good, and running out of files is such an error. The second run lost it two seconds after
a sample of 55,752. Before that the count had jumped by 12,000 from one sample to the next, so it can
have reached the limit in between. No sample shows that it did.

The first run kept docker-proxy and shows the next problem. Each API server had about 1,770
connections waiting and answered Caddy's health check too late. Caddy waited 3 seconds, took both
servers for dead and turned every request away until its next check. The lines about the failed checks
are cut off. What is left of the log are the last five seconds, with 4,998 requests turned away and
the line that both servers are up again.

## 2 January 2027, `6b9a3d7`: docker-proxy may open more files

The API and Caddy are still the same. The workflow now raises docker-proxy's limit, and it counts
Caddy's errors from the whole log in `caddy-errors.txt`.

| fans | requests | failed | errors | hold p95 | queue wait p95 | longest line, api1 / api2 | turned away | connections opened | seats sold | sold twice | paid, no ticket | docker-proxy, open files |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [50](2027-01-02-6b9a3d7/50/summary.md) | 724 | 0 | 0 | 16 ms | 0.9 s | 0 / 0 | 0 | 144 | 114 | 0 | 0 | 360 |
| [10,000, first run](2027-01-02-6b9a3d7/10000-1/summary.md) | 90,557 | 3,172 (4%) | 10,618 | 33.6 s | 86.4 s | 4,096 / 2,467 | 51,474 | 24,062 | 427 | 0 | 0 | 74,788 |
| [10,000, second run](2027-01-02-6b9a3d7/10000-2/summary.md) | 105,324 | 5,453 (5%) | 10,502 | 8.8 s | 66.1 s | 3,854 / 3,828 | 373 | 21,522 | 236 | 0 | 0 | 67,380 |
| [10,000, third run](2027-01-02-6b9a3d7/10000-3/summary.md) | 98,328 | 5,582 (6%) | 15,525 | 9.2 s | 108.0 s | 3,110 / 3,471 | 0 | 24,851 | 429 | 0 | 0 | 61,056 |

docker-proxy lived through all three runs. Two of them went past the old limit of 65,536 files and
would have lost it.

Caddy's health check is behind the rest of the failed requests. In the second and third run it took
both servers for dead at once: 6,389 and 5,766 requests were turned away. In the first run it took
them for dead one after the other, 7 to 9 seconds each time. Everyone who arrived meanwhile went to
the other server, and the line in front of that one filled up to its end of 4,096.

## 2 January 2027, `1df2ba2`: Caddy waits for a busy server

Caddy asks each API server every 10 seconds if it is well. It now waits 30 seconds for the answer
and not 3. This is the last version of the code, and all five sizes ran on it.

| fans | requests | failed | errors | hold p95 | queue wait p95 | longest line, api1 / api2 | turned away | connections opened | seats sold | sold twice | paid, no ticket | docker-proxy, open files |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [50](2027-01-02-1df2ba2/50/summary.md) | 754 | 0 | 0 | 23 ms | 1.0 s | 0 / 0 | 0 | 146 | 114 | 0 | 0 | 360 |
| [500](2027-01-02-1df2ba2/500/summary.md) | 5,682 | 0 | 0 | 57 ms | 0.9 s | 0 / 0 | 0 | 637 | 440 | 0 | 0 | 3,078 |
| [2,000](2027-01-02-1df2ba2/2000/summary.md) | 17,224 | 0 | 0 | 0.4 s | 0.9 s | 4 / 1 | 0 | 2,242 | 445 | 0 | 0 | 12,162 |
| [5,000, first run](2027-01-02-1df2ba2/5000-1/summary.md) | 49,897 | 0 | 694 | 7.1 s | 31.5 s | 853 / 903 | 0 | 12,149 | 463 | 0 | 0 | 33,122 |
| [5,000, second run](2027-01-02-1df2ba2/5000-2/summary.md) | 71,588 | 0 | 0 | 2.9 s | 40.2 s | 242 / 239 | 0 | 7,622 | 444 | 0 | 0 | 30,814 |
| [5,000, third run](2027-01-02-1df2ba2/5000-3/summary.md) | 69,480 | 0 | 0 | 3.0 s | 38.4 s | 366 / 359 | 0 | 8,211 | 441 | 0 | 0 | 30,426 |
| [10,000, first run](2027-01-02-1df2ba2/10000-1/summary.md) | 131,507 | 4 | 9,897 | 14.7 s | 109.0 s | 4,094 / 3,835 | 2,171 | 27,721 | 442 | 0 | 0 | 74,986 |
| [10,000, second run](2027-01-02-1df2ba2/10000-2/summary.md) | 98,349 | 237 (0.2%) | 10,212 | 31.5 s | 127.0 s | 4,042 / 4,096 | 4,349 | 31,951 | 407 | 0 | 0 | 93,594 |
| [10,000, third run](2027-01-02-1df2ba2/10000-3/summary.md) | 124,679 | 1 | 9,816 | 22.3 s | 110.3 s | 4,096 / 4,096 | 13,245 | 28,365 | 455 | 0 | 0 | 80,436 |

Caddy took no server for dead any more. At 10,000 fans 4, 237 and 1 requests failed, where the three
runs before had 3,172, 5,453 and 5,582.

Up to 5,000 fans no request failed. The errors of the first run at 5,000 are live connections that
came late, again on a slower machine: an Intel Xeon 8370C, the two runs without an error had a Xeon
6975P-C.

At 10,000 fans the machine is full for the first two and a half minutes: all 4 cores at 100%, and k6
alone takes a little more than one of them. Nearly every live connection came late: half of them took
longer than 12 to 17 seconds to open. Seat changes reached the fans 15, 39 and 15 seconds late
(median); with 2,000 fans it was 0.3. Fans without a live connection went on with the question every
3 seconds, and everyone who started was let in. How far the server gets at 10,000 with the fans on
another machine, these runs cannot say.

In the second run at 10,000 a hold, a payment or a read of the seat map waited 5 seconds for a free
database connection and gave up, 201 times. Every seat change of a show takes its turn on one row, and
on a full machine each turn is slow. k6 started 9,878 fans in that run and not 10,000, probably
because it was short of CPU too.
