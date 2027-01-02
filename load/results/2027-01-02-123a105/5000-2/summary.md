| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 15802 | 26057 | 30410 | 51193 |
| hold request (ms) | 2001 | 8363 | 11228 | 21057 |
| pay to ticket (ms) | 17478 | 59078 | 66292 | 74820 |
| socket diff lag (ms) | 3915 | 26115 | 38607 | 57237 |
| between two queue pushes (ms) | 913 | 2565 | 3789 | 13460 |

| fans | count |
| --- | --- |
| fans who got tickets | 196 |
| fans who walked away | 24 |
| payments the stub dropped | 45 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 2900 |
| errors | 2550 |
| errors at confirm | 10 |
| errors at join | 10 |
| errors at guest | 6 |
| errors at socket | 2524 |
| first sold out after (s) | 30.2 |

| database after the run | value |
| --- | --- |
| seats sold | 456 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 7805 |
| api1 | accept_queue | 512 |
| api1 | accept_queue_full | 23782 |
| api2 | connections_opened | 8025 |
| api2 | accept_queue | 512 |
| api2 | accept_queue_full | 25122 |
| caddy | cpu_pct | 63.8 |
| caddy | mem_mib | 748.6 |
| api2 | cpu_pct | 98.14 |
| api2 | mem_mib | 145.6 |
| api1 | cpu_pct | 97.32 |
| api1 | mem_mib | 144 |
| worker | cpu_pct | 58.15 |
| worker | mem_mib | 71.9 |
| redis | cpu_pct | 8.3 |
| redis | mem_mib | 13.5 |
| postgres | cpu_pct | 47.52 |
| postgres | mem_mib | 160.6 |
| redis | clients | 54 |
| redis | ops_per_sec | 2974 |
| host | cpu_pct | 400 |
| host | mem_mib | 7958.1 |
| k6 | cpu_pct | 294.5 |
| k6 | mem_mib | 4910.8 |
| postgres | connections | 36 |
| postgres | lock_waits | 16 |
