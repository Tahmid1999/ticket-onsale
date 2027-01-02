| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 71937 | 110268 | 118373 | 122292 |
| hold request (ms) | 3420 | 22271 | 26388 | 28962 |
| pay to ticket (ms) | 40882 | 101597 | 115520 | 134936 |
| socket diff lag (ms) | 14752 | 55136 | 65493 | 106872 |
| between two queue pushes (ms) | 518 | 4131 | 7027 | 38631 |

| fans | count |
| --- | --- |
| fans who got tickets | 62 |
| fans who walked away | 26 |
| payments the stub dropped | 113 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 3119 |
| errors | 9816 |
| errors at confirm | 97 |
| errors at authorize | 1 |
| errors at socket | 9718 |
| first sold out after (s) | 45.1 |

| database after the run | value |
| --- | --- |
| seats sold | 455 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 14323 |
| api1 | accept_queue | 4096 |
| api1 | accept_queue_full | 6538 |
| api2 | connections_opened | 14042 |
| api2 | accept_queue | 4096 |
| api2 | accept_queue_full | 6707 |
| docker-proxy | open_files | 80436 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 81.56 |
| caddy | mem_mib | 1346.6 |
| api1 | cpu_pct | 104.94 |
| api1 | mem_mib | 247.4 |
| api2 | cpu_pct | 112.63 |
| api2 | mem_mib | 244.8 |
| worker | cpu_pct | 39.85 |
| worker | mem_mib | 72.2 |
| postgres | cpu_pct | 41.34 |
| postgres | mem_mib | 158.2 |
| redis | cpu_pct | 9.05 |
| redis | mem_mib | 12.6 |
| redis | clients | 54 |
| redis | ops_per_sec | 5541 |
| postgres | connections | 35 |
| postgres | lock_waits | 24 |
| host | cpu_pct | 400 |
| host | mem_mib | 15245.8 |
| k6 | cpu_pct | 378.9 |
| k6 | mem_mib | 11060.5 |
