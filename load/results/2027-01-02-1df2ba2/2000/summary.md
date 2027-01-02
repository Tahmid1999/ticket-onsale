| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 492 | 936 | 990 | 1072 |
| hold request (ms) | 152 | 418 | 532 | 919 |
| pay to ticket (ms) | 5352 | 14978 | 16668 | 16935 |
| socket diff lag (ms) | 252 | 331 | 364 | 661 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 229 |
| fans who walked away | 27 |
| payments the stub dropped | 12 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 455 |
| errors | 0 |
| first sold out after (s) | 9.8 |

| database after the run | value |
| --- | --- |
| seats sold | 445 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 1109 |
| api1 | accept_queue | 4 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 1133 |
| api2 | accept_queue | 1 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 12162 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 21.17 |
| caddy | mem_mib | 268.6 |
| api2 | cpu_pct | 79.66 |
| api2 | mem_mib | 97.9 |
| worker | cpu_pct | 66.27 |
| worker | mem_mib | 70.9 |
| api1 | cpu_pct | 88.25 |
| api1 | mem_mib | 98 |
| postgres | cpu_pct | 73.18 |
| postgres | mem_mib | 156.6 |
| redis | cpu_pct | 7.19 |
| redis | mem_mib | 9.4 |
| redis | clients | 54 |
| redis | ops_per_sec | 4949 |
| postgres | connections | 36 |
| postgres | lock_waits | 4 |
| host | cpu_pct | 399 |
| host | mem_mib | 3445.5 |
| k6 | cpu_pct | 80.7 |
| k6 | mem_mib | 1311.2 |
