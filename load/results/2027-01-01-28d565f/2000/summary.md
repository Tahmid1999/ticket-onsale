| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 4855 | 16230 | 19615 | 23883 |
| hold request (ms) | 531 | 2790 | 3968 | 5508 |
| pay to ticket (ms) | 9424 | 17379 | 18903 | 25123 |
| socket diff lag (ms) | 383 | 1551 | 1842 | 3885 |
| between two queue pushes (ms) | 0 | 205 | 215 | 218 |

| fans | count |
| --- | --- |
| fans who got tickets | 222 |
| fans who walked away | 25 |
| payments the stub dropped | 10 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 38 |
| hold conflicts | 452 |
| errors | 1258 |
| errors at page | 201 |
| errors at socket | 529 |
| errors at guest | 210 |
| errors at join | 90 |
| errors at map | 93 |
| errors at queue | 134 |
| errors at confirm | 1 |
| first sold out after (s) | 11.7 |

| database after the run | value |
| --- | --- |
| seats sold | 446 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| caddy | cpu_pct | 26.42 |
| caddy | mem_mib | 128 |
| worker | cpu_pct | 63.1 |
| worker | mem_mib | 71.2 |
| api1 | cpu_pct | 113.34 |
| api1 | mem_mib | 103.2 |
| api2 | cpu_pct | 109.85 |
| api2 | mem_mib | 95.2 |
| postgres | cpu_pct | 57.71 |
| postgres | mem_mib | 155.1 |
| redis | cpu_pct | 8.54 |
| redis | mem_mib | 7.9 |
| postgres | connections | 36 |
| postgres | lock_waits | 15 |
| redis | clients | 54 |
| redis | ops_per_sec | 4482 |
| host | cpu_pct | 395 |
| host | mem_mib | 3286.2 |
| k6 | cpu_pct | 103.3 |
| k6 | mem_mib | 1382.3 |
