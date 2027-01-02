| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 26347 | 46268 | 49719 | 54577 |
| hold request (ms) | 3323 | 15768 | 18377 | 21712 |
| pay to ticket (ms) | 47718 | 56655 | 58834 | 59473 |
| socket diff lag (ms) | 15218 | 31846 | 38110 | 45298 |
| between two queue pushes (ms) | 450 | 10530 | 20800 | 34960 |

| fans | count |
| --- | --- |
| fans who got tickets | 24 |
| fans who walked away | 26 |
| payments the stub dropped | 9 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 2158 |
| hold conflicts | 805 |
| errors | 187295 |
| errors at join | 791 |
| errors at queue | 173960 |
| errors at socket | 5552 |
| errors at map | 1695 |
| errors at hold | 643 |
| errors at pay | 42 |
| errors at authorize | 67 |
| errors at page | 2098 |
| errors at guest | 2350 |
| errors at confirm | 97 |
| first sold out after (s) | - |

| database after the run | value |
| --- | --- |
| seats sold | 280 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 8157 |
| api1 | accept_queue | 2947 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 8711 |
| api2 | accept_queue | 3015 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 72.4 |
| caddy | mem_mib | 985.7 |
| api1 | cpu_pct | 95.6 |
| api1 | mem_mib | 216.3 |
| worker | cpu_pct | 34.67 |
| worker | mem_mib | 71.6 |
| api2 | cpu_pct | 97.37 |
| api2 | mem_mib | 211.8 |
| postgres | cpu_pct | 58.89 |
| postgres | mem_mib | 153.9 |
| redis | cpu_pct | 7.32 |
| redis | mem_mib | 10.3 |
| redis | clients | 54 |
| redis | ops_per_sec | 2847 |
| postgres | connections | 35 |
| postgres | lock_waits | 25 |
| host | cpu_pct | 399.5 |
| host | mem_mib | 11675.6 |
| k6 | cpu_pct | 378.7 |
| k6 | mem_mib | 8205.5 |
