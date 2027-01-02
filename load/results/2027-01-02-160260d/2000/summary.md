| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 519 | 1018 | 1353 | 3007 |
| hold request (ms) | 430 | 1012 | 1328 | 1490 |
| pay to ticket (ms) | 9079 | 15345 | 18023 | 20060 |
| socket diff lag (ms) | 298 | 439 | 614 | 1942 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 244 |
| fans who walked away | 28 |
| payments the stub dropped | 10 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 497 |
| errors | 1 |
| errors at socket | 1 |
| first sold out after (s) | 13.1 |

| database after the run | value |
| --- | --- |
| seats sold | 449 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 1216 |
| api1 | accept_queue | 26 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 1154 |
| api2 | accept_queue | 9 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 34.91 |
| caddy | mem_mib | 265.7 |
| api1 | cpu_pct | 95.21 |
| api1 | mem_mib | 99 |
| api2 | cpu_pct | 89.83 |
| api2 | mem_mib | 99.1 |
| worker | cpu_pct | 62.04 |
| worker | mem_mib | 72.3 |
| postgres | cpu_pct | 66.88 |
| postgres | mem_mib | 158.5 |
| redis | cpu_pct | 9.32 |
| redis | mem_mib | 11.4 |
| redis | clients | 54 |
| redis | ops_per_sec | 3543 |
| postgres | connections | 36 |
| postgres | lock_waits | 20 |
| host | cpu_pct | 399 |
| host | mem_mib | 3460.8 |
| k6 | cpu_pct | 132.6 |
| k6 | mem_mib | 1350.7 |
