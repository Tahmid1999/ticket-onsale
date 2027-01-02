| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 488 | 947 | 969 | 986 |
| hold request (ms) | 33 | 71 | 113 | 135 |
| pay to ticket (ms) | 4046 | 14003 | 15345 | 15818 |
| socket diff lag (ms) | 237 | 290 | 317 | 327 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 224 |
| fans who walked away | 24 |
| payments the stub dropped | 13 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 77 |
| errors | 0 |
| first sold out after (s) | 31.2 |

| database after the run | value |
| --- | --- |
| seats sold | 452 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| caddy | cpu_pct | 8.42 |
| caddy | mem_mib | 78.5 |
| api1 | cpu_pct | 42.79 |
| api1 | mem_mib | 75.2 |
| api2 | cpu_pct | 46.16 |
| api2 | mem_mib | 75.6 |
| worker | cpu_pct | 28.41 |
| worker | mem_mib | 70.1 |
| postgres | cpu_pct | 24.07 |
| postgres | mem_mib | 116.9 |
| redis | cpu_pct | 5.7 |
| redis | mem_mib | 8.6 |
| redis | clients | 54 |
| redis | ops_per_sec | 2366 |
| postgres | connections | 25 |
| postgres | lock_waits | 0 |
| host | cpu_pct | 169.6 |
| host | mem_mib | 2054.2 |
| k6 | cpu_pct | 29.8 |
| k6 | mem_mib | 365.9 |
