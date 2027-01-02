| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 19232 | 38504 | 40156 | 40690 |
| hold request (ms) | 1587 | 3573 | 4087 | 5549 |
| pay to ticket (ms) | 9903 | 17422 | 19245 | 21005 |
| socket diff lag (ms) | 535 | 1557 | 2414 | 3852 |
| between two queue pushes (ms) | 997 | 1089 | 1297 | 3746 |

| fans | count |
| --- | --- |
| fans who got tickets | 238 |
| fans who walked away | 26 |
| payments the stub dropped | 13 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 1697 |
| errors | 0 |
| first sold out after (s) | 12.4 |

| database after the run | value |
| --- | --- |
| seats sold | 451 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 3977 |
| api1 | accept_queue | 306 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 3949 |
| api2 | accept_queue | 374 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 45.29 |
| caddy | mem_mib | 833.6 |
| worker | cpu_pct | 60.77 |
| worker | mem_mib | 72.9 |
| api2 | cpu_pct | 109.45 |
| api2 | mem_mib | 166.2 |
| api1 | cpu_pct | 102.58 |
| api1 | mem_mib | 177 |
| redis | cpu_pct | 9.31 |
| redis | mem_mib | 11 |
| postgres | cpu_pct | 44.85 |
| postgres | mem_mib | 160 |
| redis | clients | 55 |
| redis | ops_per_sec | 4977 |
| postgres | connections | 36 |
| postgres | lock_waits | 20 |
| host | cpu_pct | 399.5 |
| host | mem_mib | 7038.6 |
| k6 | cpu_pct | 239.8 |
| k6 | mem_mib | 3827.2 |
