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

| fans | requests | failed | hold p95 | queue wait p95 | seats sold | sold twice | paid, no ticket | Caddy stopped by its CPU limit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [50](2027-01-01-28d565f/50/summary.md) | 733 | 0 | 23 ms | 0.95 s | 76 | 0 | 0 | 5 of 554 periods |
| [500](2027-01-01-28d565f/500/summary.md) | 5,404 | 0 | 95 ms | 1.0 s | 444 | 0 | 0 | 20 of 1,370 |
| [2,000](2027-01-01-28d565f/2000/summary.md) | 15,250 | 1,058 (7%) | 2.8 s | 16.2 s | 446 | 0 | 0 | 698 of 1,289 |
| [5,000](2027-01-01-28d565f/5000/summary.md) | 17,469 | 6,513 (37%) | 17.4 s | 30.8 s | 259 | 0 | 0 | 796 of 1,318 |
| [10,000](2027-01-01-28d565f/10000/summary.md) | 22,100 | 13,352 (60%) | 9.2 s | 64.7 s | 305 | 0 | 0 | 706 of 1,372 |

A period is 0.1 s. The queue wait counts only fans who were let in, and only they can try for a
seat, so at 5,000 and 10,000 fans both times leave out everybody who never got that far. The CPU
model differs from run to run and is in `machine.txt`.
