| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 487 | 947 | 974 | 1003 |
| hold request (ms) | 30 | 57 | 69 | 79 |
| pay to ticket (ms) | 3806 | 14777 | 16122 | 16580 |
| socket diff lag (ms) | 233 | 294 | 328 | 335 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 215 |
| fans who walked away | 28 |
| payments the stub dropped | 12 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 96 |
| errors | 0 |
| first sold out after (s) | 30.2 |

| database after the run | value |
| --- | --- |
| seats sold | 440 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 323 |
| api1 | accept_queue | 0 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 314 |
| api2 | accept_queue | 0 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 3078 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 7.93 |
| caddy | mem_mib | 81.1 |
| api1 | cpu_pct | 37.51 |
| api1 | mem_mib | 71.9 |
| api2 | cpu_pct | 37.25 |
| api2 | mem_mib | 69 |
| worker | cpu_pct | 24.95 |
| worker | mem_mib | 70.8 |
| redis | cpu_pct | 4.55 |
| redis | mem_mib | 11.7 |
| postgres | cpu_pct | 19.34 |
| postgres | mem_mib | 109.1 |
| redis | clients | 54 |
| redis | ops_per_sec | 2065 |
| postgres | connections | 21 |
| postgres | lock_waits | 0 |
| host | cpu_pct | 139.9 |
| host | mem_mib | 2036 |
| k6 | cpu_pct | 25.7 |
| k6 | mem_mib | 359.6 |
