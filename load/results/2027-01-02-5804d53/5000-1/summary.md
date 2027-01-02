| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 21856 | 34072 | 39986 | 59296 |
| hold request (ms) | 1689 | 9331 | 10788 | 19921 |
| pay to ticket (ms) | 28578 | 54510 | 58119 | 60750 |
| socket diff lag (ms) | 3202 | 23557 | 30410 | 38025 |
| between two queue pushes (ms) | 982 | 2309 | 6424 | 19681 |

| fans | count |
| --- | --- |
| fans who got tickets | 193 |
| fans who walked away | 25 |
| payments the stub dropped | 56 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 1057 |
| errors | 1347 |
| errors at socket | 1344 |
| errors at confirm | 3 |
| first sold out after (s) | 20.7 |

| database after the run | value |
| --- | --- |
| seats sold | 447 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 5574 |
| api1 | accept_queue | 512 |
| api1 | accept_queue_full | 16098 |
| api2 | connections_opened | 6031 |
| api2 | accept_queue | 512 |
| api2 | accept_queue_full | 10199 |
| caddy | cpu_pct | 62.63 |
| caddy | mem_mib | 727.2 |
| api1 | cpu_pct | 97.12 |
| api1 | mem_mib | 150 |
| api2 | cpu_pct | 98.72 |
| api2 | mem_mib | 155.3 |
| worker | cpu_pct | 58.29 |
| worker | mem_mib | 72.8 |
| postgres | cpu_pct | 68.92 |
| postgres | mem_mib | 161.1 |
| redis | cpu_pct | 10.23 |
| redis | mem_mib | 13.5 |
| redis | clients | 54 |
| redis | ops_per_sec | 3950 |
| host | cpu_pct | 400 |
| host | mem_mib | 7504.8 |
| k6 | cpu_pct | 273.9 |
| k6 | mem_mib | 4505.6 |
| postgres | connections | 37 |
| postgres | lock_waits | 21 |
