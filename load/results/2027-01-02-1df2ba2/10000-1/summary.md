| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 75459 | 109020 | 116443 | 145075 |
| hold request (ms) | 2638 | 14707 | 28498 | 39089 |
| pay to ticket (ms) | 40387 | 96912 | 130885 | 130902 |
| socket diff lag (ms) | 14611 | 52776 | 69201 | 105404 |
| between two queue pushes (ms) | 574 | 4549 | 11820 | 30813 |

| fans | count |
| --- | --- |
| fans who got tickets | 95 |
| fans who walked away | 32 |
| payments the stub dropped | 73 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 3614 |
| errors | 9897 |
| errors at hold | 2 |
| errors at authorize | 1 |
| errors at socket | 9802 |
| errors at pay | 1 |
| errors at confirm | 91 |
| first sold out after (s) | 42.3 |

| database after the run | value |
| --- | --- |
| seats sold | 442 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 14120 |
| api1 | accept_queue | 4094 |
| api1 | accept_queue_full | 2171 |
| api2 | connections_opened | 13601 |
| api2 | accept_queue | 3835 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 74986 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 75.28 |
| caddy | mem_mib | 1298.4 |
| worker | cpu_pct | 45.6 |
| worker | mem_mib | 71.9 |
| api1 | cpu_pct | 101.34 |
| api1 | mem_mib | 254.8 |
| api2 | cpu_pct | 111.99 |
| api2 | mem_mib | 255.4 |
| redis | cpu_pct | 9.03 |
| redis | mem_mib | 13 |
| postgres | cpu_pct | 46.13 |
| postgres | mem_mib | 161.5 |
| redis | clients | 54 |
| redis | ops_per_sec | 5245 |
| postgres | connections | 36 |
| postgres | lock_waits | 23 |
| host | cpu_pct | 400 |
| host | mem_mib | 15081 |
| k6 | cpu_pct | 326.8 |
| k6 | mem_mib | 10887.1 |
