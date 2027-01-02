| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 537 | 967 | 991 | 1006 |
| hold request (ms) | 9 | 19 | 24 | 25 |
| pay to ticket (ms) | 3810 | 12345 | 13948 | 14053 |
| socket diff lag (ms) | 205 | 291 | 319 | 360 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 43 |
| fans who walked away | 4 |
| payments the stub dropped | 3 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 0 |
| errors | 0 |
| first sold out after (s) | - |

| database after the run | value |
| --- | --- |
| seats sold | 114 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| caddy | cpu_pct | 1.35 |
| caddy | mem_mib | 19.1 |
| worker | cpu_pct | 17.97 |
| worker | mem_mib | 71.4 |
| api1 | cpu_pct | 22.11 |
| api1 | mem_mib | 77 |
| api2 | cpu_pct | 19.12 |
| api2 | mem_mib | 76.7 |
| postgres | cpu_pct | 8.83 |
| postgres | mem_mib | 64.2 |
| redis | cpu_pct | 5.15 |
| redis | mem_mib | 8.4 |
| redis | clients | 54 |
| redis | ops_per_sec | 1118 |
| postgres | connections | 10 |
| postgres | lock_waits | 0 |
| host | cpu_pct | 63.2 |
| host | mem_mib | 1611.3 |
| k6 | cpu_pct | 5 |
| k6 | mem_mib | 84.8 |
