| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 44065 | 86410 | 107277 | 129696 |
| hold request (ms) | 4453 | 33616 | 47034 | 62365 |
| pay to ticket (ms) | 34973 | 113797 | 135256 | 136225 |
| socket diff lag (ms) | 14546 | 59384 | 84063 | 125048 |
| between two queue pushes (ms) | 99 | 6018 | 11042 | 39323 |

| fans | count |
| --- | --- |
| fans who got tickets | 39 |
| fans who walked away | 30 |
| payments the stub dropped | 31 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 2418 |
| errors | 10618 |
| errors at confirm | 173 |
| errors at page | 786 |
| errors at join | 164 |
| errors at guest | 727 |
| errors at pay | 6 |
| errors at hold | 146 |
| errors at queue | 535 |
| errors at map | 98 |
| errors at socket | 7973 |
| errors at authorize | 10 |
| first sold out after (s) | 69.6 |

| database after the run | value |
| --- | --- |
| seats sold | 427 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 13867 |
| api1 | accept_queue | 4096 |
| api1 | accept_queue_full | 51474 |
| api2 | connections_opened | 10195 |
| api2 | accept_queue | 2467 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 74788 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 78.76 |
| caddy | mem_mib | 1297.4 |
| api1 | cpu_pct | 114 |
| api1 | mem_mib | 213 |
| api2 | cpu_pct | 120.4 |
| api2 | mem_mib | 200.4 |
| worker | cpu_pct | 45.61 |
| worker | mem_mib | 73.4 |
| postgres | cpu_pct | 47.28 |
| postgres | mem_mib | 157.6 |
| redis | cpu_pct | 9.56 |
| redis | mem_mib | 13.8 |
| postgres | connections | 35 |
| postgres | lock_waits | 25 |
| redis | clients | 54 |
| redis | ops_per_sec | 3472 |
| host | cpu_pct | 400 |
| host | mem_mib | 14598.6 |
| k6 | cpu_pct | 351.3 |
| k6 | mem_mib | 10296.9 |
