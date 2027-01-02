| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 17260 | 36917 | 38922 | 55505 |
| hold request (ms) | 1004 | 9491 | 12700 | 14542 |
| pay to ticket (ms) | 15600 | 30982 | 41804 | 45872 |
| socket diff lag (ms) | 365 | 1886 | 2553 | 4906 |
| between two queue pushes (ms) | 534 | 1466 | 2429 | 5072 |

| fans | count |
| --- | --- |
| fans who got tickets | 237 |
| fans who walked away | 21 |
| payments the stub dropped | 15 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 42 |
| hold conflicts | 865 |
| errors | 1725 |
| errors at socket | 1651 |
| errors at guest | 16 |
| errors at queue | 44 |
| errors at join | 14 |
| first sold out after (s) | 15.7 |

| database after the run | value |
| --- | --- |
| seats sold | 457 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| caddy | cpu_pct | 59.96 |
| caddy | mem_mib | 724.9 |
| worker | cpu_pct | 40.28 |
| worker | mem_mib | 70.2 |
| api1 | cpu_pct | 116.84 |
| api1 | mem_mib | 146.4 |
| api2 | cpu_pct | 145.78 |
| api2 | mem_mib | 158.5 |
| postgres | cpu_pct | 50.86 |
| postgres | mem_mib | 157.6 |
| redis | cpu_pct | 16.55 |
| redis | mem_mib | 9.6 |
| redis | clients | 54 |
| redis | ops_per_sec | 14292 |
| postgres | connections | 35 |
| postgres | lock_waits | 17 |
| host | cpu_pct | 400 |
| host | mem_mib | 7475.5 |
| k6 | cpu_pct | 248 |
| k6 | mem_mib | 4544.4 |
