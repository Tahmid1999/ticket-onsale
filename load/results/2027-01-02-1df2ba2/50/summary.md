| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 561 | 970 | 1007 | 1026 |
| hold request (ms) | 9 | 23 | 39 | 52 |
| pay to ticket (ms) | 3926 | 14341 | 15825 | 16357 |
| socket diff lag (ms) | 243 | 293 | 297 | 298 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 46 |
| fans who walked away | 3 |
| payments the stub dropped | 1 |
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
| api1 | connections_opened | 79 |
| api1 | accept_queue | 0 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 67 |
| api2 | accept_queue | 0 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 360 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 1.28 |
| caddy | mem_mib | 19.2 |
| api1 | cpu_pct | 17.8 |
| api1 | mem_mib | 63.5 |
| api2 | cpu_pct | 16.14 |
| api2 | mem_mib | 63.8 |
| worker | cpu_pct | 14.92 |
| worker | mem_mib | 71.8 |
| redis | cpu_pct | 3.86 |
| redis | mem_mib | 8.6 |
| postgres | cpu_pct | 6.11 |
| postgres | mem_mib | 64.8 |
| redis | clients | 54 |
| redis | ops_per_sec | 1183 |
| postgres | connections | 10 |
| postgres | lock_waits | 0 |
| host | cpu_pct | 52.5 |
| host | mem_mib | 1613.3 |
| k6 | cpu_pct | 4 |
| k6 | mem_mib | 84.9 |
