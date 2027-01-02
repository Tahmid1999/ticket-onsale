| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 6207 | 30780 | 37558 | 42694 |
| hold request (ms) | 4528 | 17356 | 22322 | 23402 |
| pay to ticket (ms) | 24063 | 32449 | 33787 | 33831 |
| socket diff lag (ms) | 1530 | 5273 | 10084 | 13484 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 69 |
| fans who walked away | 38 |
| payments the stub dropped | 5 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 6 |
| hold conflicts | 353 |
| errors | 5912 |
| errors at page | 933 |
| errors at authorize | 44 |
| errors at guest | 2735 |
| errors at map | 258 |
| errors at queue | 386 |
| errors at socket | 824 |
| errors at confirm | 47 |
| errors at hold | 255 |
| errors at pay | 63 |
| errors at join | 367 |
| first sold out after (s) | 79.2 |

| database after the run | value |
| --- | --- |
| seats sold | 259 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| caddy | cpu_pct | 26.19 |
| caddy | mem_mib | 128.2 |
| worker | cpu_pct | 27.23 |
| worker | mem_mib | 69.6 |
| api1 | cpu_pct | 97.74 |
| api1 | mem_mib | 86.4 |
| api2 | cpu_pct | 107.52 |
| api2 | mem_mib | 90.5 |
| redis | cpu_pct | 6.24 |
| redis | mem_mib | 8 |
| postgres | cpu_pct | 57.61 |
| postgres | mem_mib | 147.7 |
| postgres | connections | 35 |
| postgres | lock_waits | 22 |
| redis | clients | 54 |
| redis | ops_per_sec | 2200 |
| host | cpu_pct | 399.7 |
| host | mem_mib | 5028.9 |
| k6 | cpu_pct | 254.9 |
| k6 | mem_mib | 2903.7 |
