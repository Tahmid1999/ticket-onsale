| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 42862 | 79944 | 88346 | 98562 |
| hold request (ms) | 1321 | 9085 | 14955 | 29651 |
| pay to ticket (ms) | 21508 | 30270 | 31050 | 31883 |
| socket diff lag (ms) | 643 | 2459 | 3737 | 7410 |
| between two queue pushes (ms) | 998 | 1433 | 2395 | 7746 |

| fans | count |
| --- | --- |
| fans who got tickets | 200 |
| fans who walked away | 34 |
| payments the stub dropped | 12 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 775 |
| errors | 10118 |
| errors at pay | 3 |
| errors at map | 217 |
| errors at confirm | 13 |
| errors at queue | 2746 |
| errors at page | 336 |
| errors at join | 583 |
| errors at socket | 4631 |
| errors at authorize | 2 |
| errors at hold | 77 |
| errors at guest | 1510 |
| first sold out after (s) | 17.9 |

| database after the run | value |
| --- | --- |
| seats sold | 420 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| caddy | cpu_pct | 70.49 |
| caddy | mem_mib | 1157.1 |
| api1 | cpu_pct | 103.46 |
| api1 | mem_mib | 150.9 |
| api2 | cpu_pct | 109.36 |
| api2 | mem_mib | 146.7 |
| worker | cpu_pct | 63.86 |
| worker | mem_mib | 73.2 |
| redis | cpu_pct | 10.35 |
| redis | mem_mib | 11.7 |
| postgres | cpu_pct | 38.18 |
| postgres | mem_mib | 159.5 |
| postgres | connections | 37 |
| postgres | lock_waits | 9 |
| redis | clients | 54 |
| redis | ops_per_sec | 7242 |
| host | cpu_pct | 400 |
| host | mem_mib | 11822.4 |
| k6 | cpu_pct | 386.1 |
| k6 | mem_mib | 8220.2 |
