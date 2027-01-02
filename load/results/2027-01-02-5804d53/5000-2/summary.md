| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 15351 | 36370 | 39238 | 42323 |
| hold request (ms) | 1529 | 5816 | 7718 | 21066 |
| pay to ticket (ms) | 19071 | 29595 | 35059 | 45814 |
| socket diff lag (ms) | 1695 | 5800 | 9647 | 14867 |
| between two queue pushes (ms) | 992 | 1120 | 2013 | 6315 |

| fans | count |
| --- | --- |
| fans who got tickets | 224 |
| fans who walked away | 25 |
| payments the stub dropped | 14 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 1625 |
| errors | 547 |
| errors at confirm | 5 |
| errors at socket | 542 |
| first sold out after (s) | 15.1 |

| database after the run | value |
| --- | --- |
| seats sold | 452 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 4870 |
| api1 | accept_queue | 513 |
| api1 | accept_queue_full | 12163 |
| api2 | connections_opened | 5008 |
| api2 | accept_queue | 512 |
| api2 | accept_queue_full | 641 |
| caddy | cpu_pct | 47.67 |
| caddy | mem_mib | 812.8 |
| worker | cpu_pct | 48.02 |
| worker | mem_mib | 72.1 |
| api1 | cpu_pct | 96.2 |
| api1 | mem_mib | 146.6 |
| api2 | cpu_pct | 100.57 |
| api2 | mem_mib | 163.6 |
| postgres | cpu_pct | 51.2 |
| postgres | mem_mib | 159.5 |
| redis | cpu_pct | 8.7 |
| redis | mem_mib | 10.9 |
| redis | clients | 54 |
| redis | ops_per_sec | 4402 |
| postgres | connections | 36 |
| postgres | lock_waits | 23 |
| host | cpu_pct | 400 |
| host | mem_mib | 7027.4 |
| k6 | cpu_pct | 244.3 |
| k6 | mem_mib | 3900.7 |
