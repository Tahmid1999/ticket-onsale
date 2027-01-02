| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 528 | 947 | 956 | 956 |
| hold request (ms) | 9 | 16 | 25 | 25 |
| pay to ticket (ms) | 3758 | 15155 | 15618 | 15708 |
| socket diff lag (ms) | 208 | 293 | 294 | 296 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 48 |
| fans who walked away | 2 |
| payments the stub dropped | 0 |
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
| api2 | connections_opened | 65 |
| api2 | accept_queue | 0 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 360 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 1.32 |
| caddy | mem_mib | 20 |
| api2 | cpu_pct | 20.78 |
| api2 | mem_mib | 75.6 |
| api1 | cpu_pct | 28.94 |
| api1 | mem_mib | 73.5 |
| worker | cpu_pct | 17.96 |
| worker | mem_mib | 71.5 |
| redis | cpu_pct | 5.64 |
| redis | mem_mib | 10.9 |
| postgres | cpu_pct | 6.38 |
| postgres | mem_mib | 67.7 |
| redis | clients | 55 |
| redis | ops_per_sec | 1105 |
| postgres | connections | 11 |
| postgres | lock_waits | 0 |
| host | cpu_pct | 64.7 |
| host | mem_mib | 1646 |
| k6 | cpu_pct | 4.5 |
| k6 | mem_mib | 85.4 |
