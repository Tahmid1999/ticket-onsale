| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 810 | 3910 | 4780 | 6175 |
| hold request (ms) | 634 | 2253 | 3496 | 4556 |
| pay to ticket (ms) | 9420 | 17033 | 19949 | 21730 |
| socket diff lag (ms) | 382 | 1012 | 1521 | 3143 |
| between two queue pushes (ms) | - | - | - | - |

| fans | count |
| --- | --- |
| fans who got tickets | 230 |
| fans who walked away | 29 |
| payments the stub dropped | 15 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 866 |
| errors | 0 |
| first sold out after (s) | 14.7 |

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
| caddy | cpu_pct | 49.97 |
| caddy | mem_mib | 283.9 |
| api1 | cpu_pct | 96.44 |
| api1 | mem_mib | 99.1 |
| api2 | cpu_pct | 89.56 |
| api2 | mem_mib | 95.8 |
| worker | cpu_pct | 49.28 |
| worker | mem_mib | 72.5 |
| postgres | cpu_pct | 70.61 |
| postgres | mem_mib | 157.7 |
| redis | cpu_pct | 8.91 |
| redis | mem_mib | 12.7 |
| redis | clients | 54 |
| redis | ops_per_sec | 2507 |
| postgres | connections | 36 |
| postgres | lock_waits | 3 |
| host | cpu_pct | 399.7 |
| host | mem_mib | 3611.1 |
| k6 | cpu_pct | 143.4 |
| k6 | mem_mib | 1560.2 |
