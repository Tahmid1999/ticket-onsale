| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 9790 | 14551 | 19000 | 25028 |
| hold request (ms) | 1730 | 6776 | 8889 | 10223 |
| pay to ticket (ms) | 24728 | 36876 | 40626 | 41393 |
| socket diff lag (ms) | 2187 | 13190 | 17921 | 24277 |
| between two queue pushes (ms) | 997 | 1100 | 4114 | 10543 |

| fans | count |
| --- | --- |
| fans who got tickets | 194 |
| fans who walked away | 37 |
| payments the stub dropped | 8 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 1996 |
| errors | 4545 |
| errors at authorize | 15 |
| errors at join | 243 |
| errors at socket | 498 |
| errors at page | 301 |
| errors at hold | 682 |
| errors at queue | 907 |
| errors at pay | 3 |
| errors at confirm | 33 |
| errors at guest | 783 |
| errors at map | 1080 |
| first sold out after (s) | 23.7 |

| database after the run | value |
| --- | --- |
| seats sold | 411 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 3640 |
| api1 | accept_queue | 512 |
| api1 | accept_queue_full | 4430 |
| api2 | connections_opened | 3661 |
| api2 | accept_queue | 512 |
| api2 | accept_queue_full | 2836 |
| caddy | cpu_pct | 51.8 |
| caddy | mem_mib | 572.9 |
| api1 | cpu_pct | 98.27 |
| api1 | mem_mib | 145.3 |
| worker | cpu_pct | 45.63 |
| worker | mem_mib | 71.3 |
| api2 | cpu_pct | 94.58 |
| api2 | mem_mib | 143.4 |
| postgres | cpu_pct | 56.34 |
| postgres | mem_mib | 159.2 |
| redis | cpu_pct | 8.02 |
| redis | mem_mib | 10.2 |
| redis | clients | 54 |
| redis | ops_per_sec | 3239 |
| postgres | connections | 37 |
| postgres | lock_waits | 25 |
| host | cpu_pct | 400 |
| host | mem_mib | 6860.1 |
| k6 | cpu_pct | 246 |
| k6 | mem_mib | 4152.7 |
