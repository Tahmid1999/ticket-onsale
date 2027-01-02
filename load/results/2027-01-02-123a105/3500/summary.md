| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 5881 | 10470 | 10977 | 11479 |
| hold request (ms) | 554 | 2074 | 2840 | 3759 |
| pay to ticket (ms) | 10549 | 18235 | 19636 | 21204 |
| socket diff lag (ms) | 428 | 913 | 1172 | 2853 |
| between two queue pushes (ms) | 997 | 1034 | 1059 | 1653 |

| fans | count |
| --- | --- |
| fans who got tickets | 245 |
| fans who walked away | 22 |
| payments the stub dropped | 14 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 868 |
| errors | 0 |
| first sold out after (s) | 10.3 |

| database after the run | value |
| --- | --- |
| seats sold | 467 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 3201 |
| api1 | accept_queue | 210 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 2845 |
| api2 | accept_queue | 165 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 38.49 |
| caddy | mem_mib | 469.9 |
| api1 | cpu_pct | 97.81 |
| api1 | mem_mib | 128.6 |
| api2 | cpu_pct | 95.26 |
| api2 | mem_mib | 128.2 |
| worker | cpu_pct | 56.41 |
| worker | mem_mib | 73 |
| postgres | cpu_pct | 57.49 |
| postgres | mem_mib | 158.9 |
| redis | cpu_pct | 8.55 |
| redis | mem_mib | 10 |
| redis | clients | 54 |
| redis | ops_per_sec | 3596 |
| postgres | connections | 36 |
| postgres | lock_waits | 25 |
| host | cpu_pct | 399.5 |
| host | mem_mib | 5087.4 |
| k6 | cpu_pct | 147.5 |
| k6 | mem_mib | 2534.5 |
