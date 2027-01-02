| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 14401 | 26723 | 28935 | 35624 |
| hold request (ms) | 4235 | 10093 | 16796 | 20743 |
| pay to ticket (ms) | 23161 | 38864 | 43976 | 46898 |
| socket diff lag (ms) | 3304 | 9518 | 12582 | 18276 |
| between two queue pushes (ms) | 989 | 1106 | 3595 | 9324 |

| fans | count |
| --- | --- |
| fans who got tickets | 156 |
| fans who walked away | 23 |
| payments the stub dropped | 37 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 2280 |
| errors | 1038 |
| errors at confirm | 42 |
| errors at socket | 996 |
| first sold out after (s) | 38.4 |

| database after the run | value |
| --- | --- |
| seats sold | 453 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 6284 |
| api1 | accept_queue | 1165 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 6393 |
| api2 | accept_queue | 945 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 53.15 |
| caddy | mem_mib | 845.6 |
| api2 | cpu_pct | 102.31 |
| api2 | mem_mib | 175 |
| worker | cpu_pct | 56.7 |
| worker | mem_mib | 70.8 |
| api1 | cpu_pct | 103.6 |
| api1 | mem_mib | 173.6 |
| postgres | cpu_pct | 53.3 |
| postgres | mem_mib | 161.3 |
| redis | cpu_pct | 9.8 |
| redis | mem_mib | 12.8 |
| redis | clients | 54 |
| redis | ops_per_sec | 3716 |
| postgres | connections | 36 |
| postgres | lock_waits | 25 |
| host | cpu_pct | 400 |
| host | mem_mib | 7730.5 |
| k6 | cpu_pct | 255.8 |
| k6 | mem_mib | 4484.4 |
