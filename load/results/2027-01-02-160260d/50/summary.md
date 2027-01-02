| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 484 | 890 | 906 | 908 |
| hold request (ms) | 6 | 13 | 17 | 17 |
| pay to ticket (ms) | 3914 | 14194 | 14971 | 15073 |
| socket diff lag (ms) | 218 | 294 | 296 | 312 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 43 |
| fans who walked away | 6 |
| payments the stub dropped | 1 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 0 |
| errors | 0 |
| first sold out after (s) | - |

| database after the run | value |
| --- | --- |
| seats sold | 113 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 79 |
| api1 | accept_queue | 0 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 68 |
| api2 | accept_queue | 0 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 0.82 |
| caddy | mem_mib | 18.9 |
| worker | cpu_pct | 8.21 |
| worker | mem_mib | 71.3 |
| api2 | cpu_pct | 13.38 |
| api2 | mem_mib | 77.9 |
| api1 | cpu_pct | 13.39 |
| api1 | mem_mib | 73.2 |
| postgres | cpu_pct | 6.07 |
| postgres | mem_mib | 70.1 |
| redis | cpu_pct | 3.07 |
| redis | mem_mib | 8.5 |
| redis | clients | 54 |
| redis | ops_per_sec | 1177 |
| postgres | connections | 12 |
| postgres | lock_waits | 0 |
| host | cpu_pct | 44.2 |
| host | mem_mib | 1640.9 |
| k6 | cpu_pct | 2.5 |
| k6 | mem_mib | 86 |
