| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 14724 | 26534 | 35918 | 48554 |
| hold request (ms) | 4203 | 15436 | 18427 | 21179 |
| pay to ticket (ms) | 32597 | 64929 | 74920 | 79653 |
| socket diff lag (ms) | 4664 | 28932 | 41953 | 55475 |
| between two queue pushes (ms) | 818 | 2793 | 5063 | 12975 |

| fans | count |
| --- | --- |
| fans who got tickets | 182 |
| fans who walked away | 31 |
| payments the stub dropped | 62 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 3296 |
| errors | 1782 |
| errors at confirm | 22 |
| errors at socket | 1760 |
| first sold out after (s) | 55.3 |

| database after the run | value |
| --- | --- |
| seats sold | 444 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 6786 |
| api1 | accept_queue | 1183 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 7734 |
| api2 | accept_queue | 2781 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 74.45 |
| caddy | mem_mib | 893.4 |
| worker | cpu_pct | 50.27 |
| worker | mem_mib | 71.2 |
| api2 | cpu_pct | 103.17 |
| api2 | mem_mib | 166 |
| api1 | cpu_pct | 97.99 |
| api1 | mem_mib | 170.6 |
| postgres | cpu_pct | 56.23 |
| postgres | mem_mib | 162.5 |
| redis | cpu_pct | 7.78 |
| redis | mem_mib | 11.4 |
| redis | clients | 54 |
| redis | ops_per_sec | 3010 |
| postgres | connections | 37 |
| postgres | lock_waits | 23 |
| host | cpu_pct | 400 |
| host | mem_mib | 8493 |
| k6 | cpu_pct | 270.5 |
| k6 | mem_mib | 5030.9 |
