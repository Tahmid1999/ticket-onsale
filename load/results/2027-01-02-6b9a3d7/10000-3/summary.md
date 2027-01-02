| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 60702 | 107994 | 121252 | 136157 |
| hold request (ms) | 1651 | 9220 | 18918 | 28971 |
| pay to ticket (ms) | 18520 | 181432 | 183527 | 184162 |
| socket diff lag (ms) | 33933 | 126305 | 144657 | 161996 |
| between two queue pushes (ms) | 723 | 6165 | 8792 | 42548 |

| fans | count |
| --- | --- |
| fans who got tickets | 54 |
| fans who walked away | 24 |
| payments the stub dropped | 71 |
| fans who gave up after conflicts | 0 |
| fans never admitted | 0 |
| hold conflicts | 3339 |
| errors | 15525 |
| errors at confirm | 99 |
| errors at socket | 9859 |
| errors at hold | 404 |
| errors at join | 164 |
| errors at queue | 3948 |
| errors at map | 1033 |
| errors at pay | 13 |
| errors at authorize | 5 |
| first sold out after (s) | 108.9 |

| database after the run | value |
| --- | --- |
| seats sold | 429 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 12200 |
| api1 | accept_queue | 3110 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 12651 |
| api2 | accept_queue | 3471 |
| api2 | accept_queue_full | 0 |
| docker-proxy | open_files | 61056 |
| docker-proxy | open_files_max | 1048576 |
| caddy | cpu_pct | 72.52 |
| caddy | mem_mib | 1314.8 |
| api1 | cpu_pct | 100.85 |
| api1 | mem_mib | 209.2 |
| api2 | cpu_pct | 100.69 |
| api2 | mem_mib | 217.6 |
| worker | cpu_pct | 35.03 |
| worker | mem_mib | 71.6 |
| postgres | cpu_pct | 66.3 |
| postgres | mem_mib | 162.8 |
| redis | cpu_pct | 11.29 |
| redis | mem_mib | 15.9 |
| redis | clients | 54 |
| redis | ops_per_sec | 4057 |
| postgres | connections | 36 |
| postgres | lock_waits | 23 |
| host | cpu_pct | 400 |
| host | mem_mib | 15292 |
| k6 | cpu_pct | 309.1 |
| k6 | mem_mib | 11139.5 |
