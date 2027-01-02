| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 4472 | 64652 | 65584 | 66537 |
| hold request (ms) | 693 | 9226 | 13094 | 14960 |
| pay to ticket (ms) | 4754 | 14695 | 24662 | 25971 |
| socket diff lag (ms) | 304 | 3111 | 4892 | 12674 |
| between two queue pushes (ms) | 1693 | 6554 | 6579 | 6579 |

| fans | count |
| --- | --- |
| fans who got tickets | 151 |
| fans who walked away | 19 |
| payments the stub dropped | 15 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 267 |
| errors | 10539 |
| errors at join | 144 |
| errors at socket | 254 |
| errors at confirm | 6 |
| errors at page | 1765 |
| errors at authorize | 23 |
| errors at hold | 97 |
| errors at queue | 488 |
| errors at pay | 34 |
| errors at map | 242 |
| errors at guest | 7486 |
| first sold out after (s) | 75.1 |

| database after the run | value |
| --- | --- |
| seats sold | 305 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| caddy | cpu_pct | 26.63 |
| caddy | mem_mib | 128 |
| api1 | cpu_pct | 87.68 |
| api1 | mem_mib | 88.4 |
| api2 | cpu_pct | 108.37 |
| api2 | mem_mib | 101.5 |
| worker | cpu_pct | 44.07 |
| worker | mem_mib | 71.7 |
| redis | cpu_pct | 7.12 |
| redis | mem_mib | 10.4 |
| postgres | cpu_pct | 43.44 |
| postgres | mem_mib | 146.6 |
| postgres | connections | 35 |
| postgres | lock_waits | 7 |
| redis | clients | 54 |
| redis | ops_per_sec | 3762 |
| host | cpu_pct | 396.6 |
| host | mem_mib | 6985.1 |
| k6 | cpu_pct | 350.4 |
| k6 | mem_mib | 4837.3 |
