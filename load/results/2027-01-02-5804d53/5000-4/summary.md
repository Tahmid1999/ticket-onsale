| time | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- |
| queue wait (ms) | 19611 | 38529 | 40283 | 40710 |
| hold request (ms) | 890 | 1868 | 4653 | 5366 |
| pay to ticket (ms) | 9450 | 17692 | 19030 | 21397 |
| socket diff lag (ms) | 509 | 1632 | 2420 | 4624 |
| between two queue pushes (ms) | 995 | 1090 | 1221 | 3961 |

| fans | count |
| --- | --- |
| fans who got tickets | 224 |
| fans who walked away | 40 |
| payments the stub dropped | 15 |
| fans who gave up after conflicts | 1 |
| fans never admitted | 0 |
| hold conflicts | 1577 |
| errors | 0 |
| first sold out after (s) | 12.7 |

| database after the run | value |
| --- | --- |
| seats sold | 434 |
| seats sold twice | 0 |
| payments with no ticket | 0 |
| sold seats with no ticket | 0 |
| ledger sum (cents) | 0 |
| still in flight | 0 |

| source | metric | peak |
| --- | --- | --- |
| api1 | connections_opened | 3590 |
| api1 | accept_queue | 303 |
| api1 | accept_queue_full | 0 |
| api2 | connections_opened | 3573 |
| api2 | accept_queue | 365 |
| api2 | accept_queue_full | 0 |
| caddy | cpu_pct | 57.19 |
| caddy | mem_mib | 763.5 |
| api1 | cpu_pct | 87.09 |
| api1 | mem_mib | 159.5 |
| api2 | cpu_pct | 98.34 |
| api2 | mem_mib | 158.6 |
| worker | cpu_pct | 49.44 |
| worker | mem_mib | 71.8 |
| postgres | cpu_pct | 52.93 |
| postgres | mem_mib | 155.5 |
| redis | cpu_pct | 8.3 |
| redis | mem_mib | 11 |
| redis | clients | 54 |
| redis | ops_per_sec | 4713 |
| postgres | connections | 35 |
| postgres | lock_waits | 15 |
| host | cpu_pct | 399.5 |
| host | mem_mib | 7164.2 |
| k6 | cpu_pct | 183.4 |
| k6 | mem_mib | 4061.8 |
