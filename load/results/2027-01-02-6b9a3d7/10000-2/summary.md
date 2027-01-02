| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 38047 | 66055 | 84980 | 94844 |
| hold request (ms) | 2479 | 8779 | 25711 | 34387 |
| pay to ticket (ms) | 21418 | 42554 | 50861 | 57469 |
| socket diff lag (ms) | 1637 | 14904 | 16543 | 19823 |
| between two queue pushes (ms) | 982 | 1972 | 4390 | 14353 |

| fans | count |
| --- | --- |
| fans who got tickets | 110 |
| fans who walked away | 31 |
| payments the stub dropped | 22 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 1423 |
| errors | 10502 |
| errors at page | 717 |
| errors at guest | 981 |
| errors at queue | 602 |
| errors at join | 905 |
| errors at pay | 58 |
| errors at socket | 6475 |
| errors at hold | 229 |
| errors at authorize | 50 |
| errors at map | 474 |
| errors at confirm | 11 |
| first sold out after (s) | 32.1 |

| database after the run | value |
| --- | --- |
| seats sold | 236 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 10803 |
| api1 | accept_queue | 3854 |
| api1 | accept_queue_full | 183 |
| api2 | connections_opened | 10719 |
| api2 | accept_queue | 3828 |
| api2 | accept_queue_full | 190 |
| docker-proxy | open_files | 67380 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 78.12 |
| caddy | mem_mib | 1197.1 |
| worker | cpu_pct | 64.93 |
| worker | mem_mib | 73.1 |
| api2 | cpu_pct | 104.13 |
| api2 | mem_mib | 222.1 |
| api1 | cpu_pct | 105.2 |
| api1 | mem_mib | 224.1 |
| postgres | cpu_pct | 39.39 |
| postgres | mem_mib | 156.3 |
| redis | cpu_pct | 9.93 |
| redis | mem_mib | 14.3 |
| redis | clients | 54 |
| redis | ops_per_sec | 6068 |
| postgres | connections | 36 |
| postgres | lock_waits | 23 |
| host | cpu_pct | 400 |
| host | mem_mib | 12238.5 |
| k6 | cpu_pct | 376.4 |
| k6 | mem_mib | 7998.1 |
