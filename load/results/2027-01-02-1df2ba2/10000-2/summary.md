| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 84398 | 127006 | 153486 | 181460 |
| hold request (ms) | 3582 | 31469 | 45264 | 51912 |
| pay to ticket (ms) | 14652 | 95568 | 131070 | 183720 |
| socket diff lag (ms) | 38848 | 105582 | 124703 | 141720 |
| between two queue pushes (ms) | 859 | 7425 | 15792 | 70162 |

| fans | count |
| --- | --- |
| fans who got tickets | 62 |
| fans who walked away | 25 |
| payments the stub dropped | 65 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 4101 |
| errors | 10212 |
| errors at socket | 9870 |
| errors at pay | 23 |
| errors at confirm | 105 |
| errors at map | 54 |
| errors at hold | 160 |
| first sold out after (s) | 113.8 |

| database after the run | value |
| --- | --- |
| seats sold | 407 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 15694 |
| api1 | accept_queue | 4042 |
| api1 | accept_queue_full | 1380 |
| api2 | connections_opened | 16257 |
| api2 | accept_queue | 4096 |
| api2 | accept_queue_full | 2969 |
| docker-proxy | open_files | 93594 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 76.09 |
| caddy | mem_mib | 1379.3 |
| api1 | cpu_pct | 119.44 |
| api1 | mem_mib | 292.6 |
| worker | cpu_pct | 45.67 |
| worker | mem_mib | 72 |
| api2 | cpu_pct | 122.84 |
| api2 | mem_mib | 323.3 |
| redis | cpu_pct | 8.61 |
| redis | mem_mib | 13.2 |
| postgres | cpu_pct | 43.45 |
| postgres | mem_mib | 156.4 |
| redis | clients | 54 |
| redis | ops_per_sec | 5259 |
| postgres | connections | 35 |
| postgres | lock_waits | 25 |
| host | cpu_pct | 400 |
| host | mem_mib | 15514.1 |
| k6 | cpu_pct | 327.5 |
| k6 | mem_mib | 11470.3 |
