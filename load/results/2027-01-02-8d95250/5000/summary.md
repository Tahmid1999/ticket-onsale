| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 16274 | 37922 | 40043 | 68278 |
| hold request (ms) | 978 | 5028 | 9097 | 28110 |
| pay to ticket (ms) | 10765 | 21789 | 24561 | 35266 |
| socket diff lag (ms) | 576 | 2408 | 3428 | 5791 |
| between two queue pushes (ms) | 995 | 1146 | 1293 | 2739 |

| fans | count |
| --- | --- |
| fans who got tickets | 239 |
| fans who walked away | 27 |
| payments the stub dropped | 13 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 1351 |
| errors | 923 |
| errors at hold | 3 |
| errors at join | 17 |
| errors at guest | 5 |
| errors at socket | 898 |
| first sold out after (s) | 13.4 |

| database after the run | value |
| --- | --- |
| seats sold | 454 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| caddy | cpu_pct | 53.26 |
| caddy | mem_mib | 803.6 |
| api2 | cpu_pct | 94.46 |
| api2 | mem_mib | 135.9 |
| worker | cpu_pct | 55.09 |
| worker | mem_mib | 72.5 |
| api1 | cpu_pct | 140.58 |
| api1 | mem_mib | 151.6 |
| postgres | cpu_pct | 50.15 |
| postgres | mem_mib | 159.7 |
| redis | cpu_pct | 8.5 |
| redis | mem_mib | 10.9 |
| redis | clients | 54 |
| redis | ops_per_sec | 4601 |
| postgres | connections | 36 |
| postgres | lock_waits | 23 |
| host | cpu_pct | 400 |
| host | mem_mib | 7161.5 |
| k6 | cpu_pct | 274.7 |
| k6 | mem_mib | 4111.4 |
