| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 485 | 946 | 965 | 997 |
| hold request (ms) | 26 | 50 | 77 | 84 |
| pay to ticket (ms) | 3909 | 12898 | 15318 | 15933 |
| socket diff lag (ms) | 228 | 299 | 331 | 339 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 226 |
| fans who walked away | 23 |
| payments the stub dropped | 10 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 71 |
| errors | 0 |
| first sold out after (s) | 31.3 |

| database after the run | value |
| --- | --- |
| seats sold | 450 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 338 |
| api1 | accept_queue | 0 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 293 |
| api2 | accept_queue | 0 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 6.41 |
| caddy | mem_mib | 75.8 |
| api1 | cpu_pct | 28.78 |
| api1 | mem_mib | 75.2 |
| worker | cpu_pct | 24.71 |
| worker | mem_mib | 70.6 |
| api2 | cpu_pct | 32.71 |
| api2 | mem_mib | 72.9 |
| postgres | cpu_pct | 15.75 |
| postgres | mem_mib | 111.6 |
| redis | cpu_pct | 3.87 |
| redis | mem_mib | 8.9 |
| redis | clients | 54 |
| redis | ops_per_sec | 2491 |
| postgres | connections | 23 |
| postgres | lock_waits | 0 |
| host | cpu_pct | 120.1 |
| host | mem_mib | 2041.4 |
| k6 | cpu_pct | 21.7 |
| k6 | mem_mib | 368.2 |
