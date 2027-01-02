| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 16235 | 37011 | 38710 | 40594 |
| hold request (ms) | 1899 | 4589 | 5280 | 7670 |
| pay to ticket (ms) | 20711 | 31039 | 34968 | 43474 |
| socket diff lag (ms) | 2492 | 9224 | 14992 | 27086 |
| between two queue pushes (ms) | 984 | 1557 | 3264 | 10580 |

| fans | count |
| --- | --- |
| fans who got tickets | 233 |
| fans who walked away | 31 |
| payments the stub dropped | 17 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 2395 |
| errors | 1 |
| errors at confirm | 1 |
| first sold out after (s) | 20.6 |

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
| api1 | connections_opened | 4847 |
| api1 | accept_queue | 453 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 4813 |
| api2 | accept_queue | 403 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 60.52 |
| caddy | mem_mib | 823 |
| api2 | cpu_pct | 96.92 |
| api2 | mem_mib | 168.7 |
| api1 | cpu_pct | 97.46 |
| api1 | mem_mib | 171.8 |
| worker | cpu_pct | 53.17 |
| worker | mem_mib | 71.7 |
| postgres | cpu_pct | 60.62 |
| postgres | mem_mib | 164.1 |
| redis | cpu_pct | 9.14 |
| redis | mem_mib | 13.8 |
| redis | clients | 54 |
| redis | ops_per_sec | 4552 |
| postgres | connections | 36 |
| postgres | lock_waits | 23 |
| host | cpu_pct | 400 |
| host | mem_mib | 7275 |
| k6 | cpu_pct | 225.4 |
| k6 | mem_mib | 4053.7 |
