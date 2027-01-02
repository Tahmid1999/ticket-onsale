| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 21686 | 39606 | 41064 | 42081 |
| hold request (ms) | 2202 | 8916 | 10468 | 11381 |
| pay to ticket (ms) | 17812 | 26924 | 31004 | 32053 |
| socket diff lag (ms) | 695 | 3314 | 4856 | 6517 |
| between two queue pushes (ms) | 998 | 1263 | 1792 | 6599 |

| fans | count |
| --- | --- |
| fans who got tickets | 165 |
| fans who walked away | 31 |
| payments the stub dropped | 7 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 1059 |
| errors | 12083 |
| errors at page | 852 |
| errors at hold | 243 |
| errors at authorize | 31 |
| errors at pay | 41 |
| errors at socket | 1675 |
| errors at map | 935 |
| errors at join | 1665 |
| errors at queue | 4261 |
| errors at guest | 2380 |
| first sold out after (s) | 28.3 |

| database after the run | value |
| --- | --- |
| seats sold | 342 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 7135 |
| api1 | accept_queue | 1768 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 7483 |
| api2 | accept_queue | 1772 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 47094 |
| docker-proxy | open_files_max | 65536 |
| caddy | cpu_pct | 54.84 |
| caddy | mem_mib | 1048.6 |
| api2 | cpu_pct | 109.74 |
| api2 | mem_mib | 183 |
| api1 | cpu_pct | 106.93 |
| api1 | mem_mib | 178.7 |
| worker | cpu_pct | 67 |
| worker | mem_mib | 72.4 |
| redis | cpu_pct | 7.46 |
| redis | mem_mib | 11 |
| postgres | cpu_pct | 37.72 |
| postgres | mem_mib | 154.4 |
| redis | clients | 54 |
| redis | ops_per_sec | 5283 |
| postgres | connections | 35 |
| postgres | lock_waits | 24 |
| host | cpu_pct | 399.5 |
| host | mem_mib | 10890.1 |
| k6 | cpu_pct | 365.5 |
| k6 | mem_mib | 7317.8 |
