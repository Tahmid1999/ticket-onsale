| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 21650 | 40209 | 41338 | 42107 |
| hold request (ms) | 1086 | 2928 | 3572 | 5561 |
| pay to ticket (ms) | 8779 | 15727 | 18885 | 20092 |
| socket diff lag (ms) | 436 | 1546 | 2027 | 3035 |
| between two queue pushes (ms) | 997 | 1101 | 1479 | 3362 |

| fans | count |
| --- | --- |
| fans who got tickets | 226 |
| fans who walked away | 31 |
| payments the stub dropped | 13 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 1472 |
| errors | 0 |
| first sold out after (s) | 11.2 |

| database after the run | value |
| --- | --- |
| seats sold | 444 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 3877 |
| api1 | accept_queue | 242 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 3745 |
| api2 | accept_queue | 239 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 30814 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 54.71 |
| caddy | mem_mib | 884 |
| api2 | cpu_pct | 105.88 |
| api2 | mem_mib | 161.6 |
| worker | cpu_pct | 61.48 |
| worker | mem_mib | 71.4 |
| api1 | cpu_pct | 107.22 |
| api1 | mem_mib | 174.9 |
| postgres | cpu_pct | 43.6 |
| postgres | mem_mib | 160.1 |
| redis | cpu_pct | 9.04 |
| redis | mem_mib | 11.3 |
| redis | clients | 54 |
| redis | ops_per_sec | 4893 |
| postgres | connections | 36 |
| postgres | lock_waits | 22 |
| host | cpu_pct | 399.5 |
| host | mem_mib | 7327 |
| k6 | cpu_pct | 207.7 |
| k6 | mem_mib | 4119.7 |
