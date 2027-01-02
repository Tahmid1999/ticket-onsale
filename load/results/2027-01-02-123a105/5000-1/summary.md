| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 20256 | 38252 | 39870 | 40381 |
| hold request (ms) | 541 | 2003 | 3854 | 5065 |
| pay to ticket (ms) | 8623 | 15388 | 16657 | 17219 |
| socket diff lag (ms) | 310 | 713 | 980 | 2106 |
| between two queue pushes (ms) | 997 | 1064 | 1114 | 1738 |

| fans | count |
| --- | --- |
| fans who got tickets | 235 |
| fans who walked away | 24 |
| payments the stub dropped | 7 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 692 |
| errors | 0 |
| first sold out after (s) | 10.3 |

| database after the run | value |
| --- | --- |
| seats sold | 449 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 4170 |
| api1 | accept_queue | 336 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 4079 |
| api2 | accept_queue | 372 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 44.67 |
| caddy | mem_mib | 869.5 |
| api2 | cpu_pct | 102.93 |
| api2 | mem_mib | 156.1 |
| api1 | cpu_pct | 99.9 |
| api1 | mem_mib | 157.9 |
| worker | cpu_pct | 58.6 |
| worker | mem_mib | 71.7 |
| redis | cpu_pct | 8.6 |
| redis | mem_mib | 11.1 |
| postgres | cpu_pct | 44.87 |
| postgres | mem_mib | 156 |
| redis | clients | 54 |
| redis | ops_per_sec | 4895 |
| host | cpu_pct | 399 |
| host | mem_mib | 6931.8 |
| k6 | cpu_pct | 228.7 |
| k6 | mem_mib | 3775.1 |
| postgres | connections | 36 |
| postgres | lock_waits | 22 |
