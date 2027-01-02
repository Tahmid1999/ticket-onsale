| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 27704 | 46726 | 61274 | 75330 |
| hold request (ms) | 5000 | 15899 | 31876 | 60052 |
| pay to ticket (ms) | 33004 | 110423 | 123652 | 127849 |
| socket diff lag (ms) | 4920 | 78261 | 86582 | 103704 |
| between two queue pushes (ms) | 90 | 3517 | 6044 | 45801 |

| fans | count |
| --- | --- |
| fans who got tickets | 75 |
| fans who walked away | 30 |
| payments the stub dropped | 83 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 2919 |
| errors | 10849 |
| errors at authorize | 11 |
| errors at confirm | 63 |
| errors at guest | 733 |
| errors at map | 492 |
| errors at queue | 571 |
| errors at socket | 6609 |
| errors at hold | 215 |
| errors at join | 494 |
| errors at page | 1633 |
| errors at pay | 28 |
| first sold out after (s) | 80.9 |

| database after the run | value |
| --- | --- |
| seats sold | 365 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 6417 |
| api1 | accept_queue | 512 |
| api1 | accept_queue_full | 52041 |
| api2 | connections_opened | 5365 |
| api2 | accept_queue | 513 |
| api2 | accept_queue_full | 104944 |
| caddy | cpu_pct | 75.59 |
| caddy | mem_mib | 825.8 |
| api2 | cpu_pct | 115.47 |
| api2 | mem_mib | 127 |
| worker | cpu_pct | 45.14 |
| worker | mem_mib | 72 |
| api1 | cpu_pct | 93.46 |
| api1 | mem_mib | 144.9 |
| postgres | cpu_pct | 51.01 |
| postgres | mem_mib | 165.7 |
| redis | cpu_pct | 8.62 |
| redis | mem_mib | 13.5 |
| redis | clients | 54 |
| redis | ops_per_sec | 2895 |
| postgres | connections | 38 |
| postgres | lock_waits | 22 |
| host | cpu_pct | 400 |
| host | mem_mib | 12830.2 |
| k6 | cpu_pct | 381.5 |
| k6 | mem_mib | 9577.5 |
