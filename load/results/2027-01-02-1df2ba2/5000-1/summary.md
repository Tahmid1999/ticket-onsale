| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 16576 | 31532 | 34781 | 42522 |
| hold request (ms) | 2524 | 7093 | 8911 | 9863 |
| pay to ticket (ms) | 26111 | 62607 | 73246 | 74429 |
| socket diff lag (ms) | 4636 | 27988 | 41296 | 55779 |
| between two queue pushes (ms) | 795 | 3395 | 6188 | 11979 |

| fans | count |
| --- | --- |
| fans who got tickets | 215 |
| fans who walked away | 19 |
| payments the stub dropped | 42 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 2673 |
| errors | 694 |
| errors at confirm | 8 |
| errors at socket | 686 |
| first sold out after (s) | 39.3 |

| database after the run | value |
| --- | --- |
| seats sold | 463 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 6067 |
| api1 | accept_queue | 853 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 6082 |
| api2 | accept_queue | 903 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 33122 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 64.41 |
| caddy | mem_mib | 791.2 |
| api1 | cpu_pct | 104.02 |
| api1 | mem_mib | 166.7 |
| worker | cpu_pct | 54.56 |
| worker | mem_mib | 72 |
| api2 | cpu_pct | 99.14 |
| api2 | mem_mib | 165.2 |
| postgres | cpu_pct | 40.55 |
| postgres | mem_mib | 163.7 |
| redis | cpu_pct | 7.47 |
| redis | mem_mib | 13.2 |
| redis | clients | 54 |
| redis | ops_per_sec | 3384 |
| postgres | connections | 36 |
| postgres | lock_waits | 22 |
| host | cpu_pct | 400 |
| host | mem_mib | 8566.5 |
| k6 | cpu_pct | 261.1 |
| k6 | mem_mib | 5337.7 |
