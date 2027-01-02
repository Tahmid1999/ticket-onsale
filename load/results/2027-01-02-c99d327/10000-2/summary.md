| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 17338 | 33407 | 38366 | 45995 |
| hold request (ms) | 4138 | 13849 | 17998 | 23211 |
| pay to ticket (ms) | 23192 | 41557 | 45239 | 46905 |
| socket diff lag (ms) | 4425 | 15191 | 22825 | 35858 |
| between two queue pushes (ms) | 529 | 7744 | 12150 | 16128 |

| fans | count |
| --- | --- |
| fans who got tickets | 50 |
| fans who walked away | 27 |
| payments the stub dropped | 12 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 2429 |
| hold conflicts | 1470 |
| errors | 209538 |
| errors at join | 593 |
| errors at page | 2046 |
| errors at map | 1278 |
| errors at authorize | 48 |
| errors at queue | 197018 |
| errors at socket | 5326 |
| errors at guest | 2628 |
| errors at pay | 15 |
| errors at confirm | 118 |
| errors at hold | 468 |
| first sold out after (s) | 46.8 |

| database after the run | value |
| --- | --- |
| seats sold | 368 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 9045 |
| api1 | accept_queue | 3436 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 8578 |
| api2 | accept_queue | 3321 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 59404 |
| docker-proxy | open_files_max | 65536 |
| caddy | cpu_pct | 64.23 |
| caddy | mem_mib | 1095.7 |
| api2 | cpu_pct | 103.32 |
| api2 | mem_mib | 166.3 |
| api1 | cpu_pct | 100.39 |
| api1 | mem_mib | 162.3 |
| worker | cpu_pct | 55.1 |
| worker | mem_mib | 71.2 |
| postgres | cpu_pct | 46.48 |
| postgres | mem_mib | 155.6 |
| redis | cpu_pct | 8.01 |
| redis | mem_mib | 10.4 |
| redis | clients | 54 |
| redis | ops_per_sec | 4397 |
| postgres | connections | 35 |
| postgres | lock_waits | 24 |
| host | cpu_pct | 400 |
| host | mem_mib | 10519.7 |
| k6 | cpu_pct | 380.9 |
| k6 | mem_mib | 7548 |
