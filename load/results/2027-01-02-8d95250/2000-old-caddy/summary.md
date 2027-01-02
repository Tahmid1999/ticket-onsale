| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 3697 | 20223 | 23899 | 30001 |
| hold request (ms) | 207 | 1893 | 2181 | 3278 |
| pay to ticket (ms) | 6150 | 15915 | 18955 | 21057 |
| socket diff lag (ms) | 314 | 1625 | 2374 | 2728 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 223 |
| fans who walked away | 27 |
| payments the stub dropped | 16 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 439 |
| errors | 1660 |
| errors at page | 229 |
| errors at queue | 335 |
| errors at map | 111 |
| errors at socket | 552 |
| errors at guest | 284 |
| errors at join | 149 |
| first sold out after (s) | 9.7 |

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
| caddy | cpu_pct | 27.54 |
| caddy | mem_mib | 128 |
| api1 | cpu_pct | 106.56 |
| api1 | mem_mib | 92 |
| api2 | cpu_pct | 87.91 |
| api2 | mem_mib | 99 |
| worker | cpu_pct | 50.87 |
| worker | mem_mib | 71.4 |
| postgres | cpu_pct | 66.07 |
| postgres | mem_mib | 153.7 |
| redis | cpu_pct | 6.92 |
| redis | mem_mib | 11.3 |
| redis | clients | 54 |
| redis | ops_per_sec | 3168 |
| postgres | connections | 36 |
| postgres | lock_waits | 8 |
| host | cpu_pct | 398.9 |
| host | mem_mib | 3181.8 |
| k6 | cpu_pct | 125 |
| k6 | mem_mib | 1198.9 |
