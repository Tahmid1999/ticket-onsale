| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 19521 | 38427 | 40047 | 40551 |
| hold request (ms) | 1342 | 2957 | 4025 | 4977 |
| pay to ticket (ms) | 10793 | 17563 | 19766 | 20496 |
| socket diff lag (ms) | 483 | 1543 | 2166 | 3615 |
| between two queue pushes (ms) | 997 | 1066 | 1272 | 3086 |

| fans | count |
| --- | --- |
| fans who got tickets | 239 |
| fans who walked away | 31 |
| payments the stub dropped | 12 |
| fans who gave up after conflicts | 1 |
| fans never admitted | 0 |
| hold conflicts | 1952 |
| errors | 0 |
| first sold out after (s) | 12.9 |

| database after the run | value |
| --- | --- |
| seats sold | 441 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 4139 |
| api1 | accept_queue | 366 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 4072 |
| api2 | accept_queue | 359 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 30426 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 52.01 |
| caddy | mem_mib | 814.8 |
| api2 | cpu_pct | 106.1 |
| api2 | mem_mib | 160.9 |
| worker | cpu_pct | 49.63 |
| worker | mem_mib | 72.4 |
| api1 | cpu_pct | 100.28 |
| api1 | mem_mib | 160.5 |
| redis | cpu_pct | 8.19 |
| redis | mem_mib | 11.4 |
| postgres | cpu_pct | 41.29 |
| postgres | mem_mib | 156.3 |
| redis | clients | 54 |
| redis | ops_per_sec | 4458 |
| postgres | connections | 36 |
| postgres | lock_waits | 17 |
| host | cpu_pct | 399.5 |
| host | mem_mib | 6942.2 |
| k6 | cpu_pct | 206.8 |
| k6 | mem_mib | 3803.4 |
