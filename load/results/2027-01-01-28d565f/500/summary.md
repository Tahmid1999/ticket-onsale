| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 557 | 1004 | 1047 | 1105 |
| hold request (ms) | 40 | 95 | 124 | 154 |
| pay to ticket (ms) | 4048 | 14895 | 16399 | 16431 |
| socket diff lag (ms) | 232 | 300 | 323 | 327 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 207 |
| fans who walked away | 26 |
| payments the stub dropped | 8 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 4 |
| hold conflicts | 43 |
| errors | 4 |
| errors at queue | 4 |
| first sold out after (s) | 29.7 |

| database after the run | value |
| --- | --- |
| seats sold | 444 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| caddy | cpu_pct | 10.62 |
| caddy | mem_mib | 73.7 |
| worker | cpu_pct | 36.77 |
| worker | mem_mib | 71.4 |
| api2 | cpu_pct | 50.85 |
| api2 | mem_mib | 76.4 |
| api1 | cpu_pct | 62.63 |
| api1 | mem_mib | 88.2 |
| postgres | cpu_pct | 38.91 |
| postgres | mem_mib | 112.5 |
| redis | cpu_pct | 7.42 |
| redis | mem_mib | 10.3 |
| postgres | connections | 24 |
| postgres | lock_waits | 1 |
| redis | clients | 54 |
| redis | ops_per_sec | 2329 |
| host | cpu_pct | 224.6 |
| host | mem_mib | 2030.6 |
| k6 | cpu_pct | 34.2 |
| k6 | mem_mib | 368.8 |
