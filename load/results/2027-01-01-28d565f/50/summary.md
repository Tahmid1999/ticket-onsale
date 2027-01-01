| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 466 | 953 | 1015 | 1016 |
| hold request (ms) | 10 | 23 | 25 | 26 |
| pay to ticket (ms) | 4073 | 15738 | 16156 | 16157 |
| socket diff lag (ms) | 213 | 306 | 332 | 333 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 34 |
| fans who walked away | 11 |
| payments the stub dropped | 3 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 2 |
| hold conflicts | 0 |
| errors | 2 |
| errors at queue | 2 |
| first sold out after (s) | - |

| database after the run | value |
| --- | --- |
| seats sold | 76 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| caddy | cpu_pct | 1.76 |
| caddy | mem_mib | 18.9 |
| worker | cpu_pct | 19.52 |
| worker | mem_mib | 70.9 |
| api1 | cpu_pct | 26.56 |
| api1 | mem_mib | 77.5 |
| api2 | cpu_pct | 25.08 |
| api2 | mem_mib | 77.1 |
| postgres | cpu_pct | 9.18 |
| postgres | mem_mib | 63.3 |
| redis | cpu_pct | 5.2 |
| redis | mem_mib | 7.3 |
| postgres | connections | 11 |
| postgres | lock_waits | 0 |
| redis | clients | 54 |
| redis | ops_per_sec | 1004 |
| host | cpu_pct | 63.1 |
| host | mem_mib | 1588.6 |
| k6 | cpu_pct | 5 |
| k6 | mem_mib | 84.3 |
