# Benchmark: Riegelwerk compared with Node.js, Python and PHP

**English** · [Deutsch](benchmark.de.md) · [All guides](README.md) · [Method and scripts](../benchmarks/compare/README.md) · [Raw results](../benchmarks/compare/results.json)

Measured on December 8, 2026 on one server core: an Intel Xeon at 2.30 GHz in a 2-vCPU cloud VM, Linux 6.18 and OpenSSL 3.5. The server ran on CPU 0 and the load generator on CPU 1. The dataset was the [scale fixture](shop-scale.md): 250 products, 2,000 buyers and 2,000 encrypted orders. Every value is the median of three 15-second runs.

## Summary

- **Home page (server-rendered HTML):** about **2,760 requests/s per core** with a p99 of 34 ms. That is level with PHP-FPM and FastAPI on the same work, and about a third of plain Node.js.
- **Add to cart (durable write):** about **540 requests/s per core**. Each one is an idempotent write flushed to disk.
- **Speedup in this round:** home 4.6×, cart 2.2× with p99 falling from 1.55 s to 0.14 s, catalog API 1.7×. The [changes](#what-changed) are listed below.
- **Post-quantum TLS:** X25519MLKEM768 costs about 0.1 ms of server CPU per new connection. That is about 25% fewer new connections per second than classical X25519. With keep-alive, the cost hardly shows.
- **Memory:** 37–99 MiB PSS for the whole server, the lowest of the four stacks for HTML pages.

## Results per server core

The baselines implement the same three operations as the shop with no framework features. They are the upper limit for each stack ([what they leave out](../benchmarks/compare/README.md#what-runs)). Riegelwerk runs the complete shop.

### Home page: HTML with six featured products

| Stack | Requests/s | p50 | p99 | CPU per request | Memory (PSS) | Response |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Riegelwerk before | 607 | 51.2 ms | 138.4 ms | 1.65 ms | – | 7,082 B |
| **Riegelwerk** | **2,763** | 10.5 ms | 33.8 ms | 0.36 ms | 37 MiB | 7,082 B |
| Node.js 22, `node:http` | 9,263 | 3.1 ms | 6.9 ms | 0.11 ms | 111 MiB | 8,125 B |
| Python 3.13, FastAPI + uvicorn | 3,140 | 9.4 ms | 22.0 ms | 0.32 ms | 64 MiB | 8,664 B |
| PHP 8.3, nginx + PHP-FPM + OPcache | 2,699 | 11.2 ms | 23.5 ms | 0.37 ms | 44 MiB | 8,137 B |

### Catalog API: all 250 products as JSON (226 KB)

| Stack | Requests/s | p50 | p99 | CPU per request | Memory (PSS) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Riegelwerk before | 156 | 184.0 ms | 543.7 ms | 6.46 ms | – |
| **Riegelwerk** | **264** | 116.6 ms | 308.2 ms | 3.81 ms | 99 MiB |
| Node.js | 547 | 52.1 ms | 105.4 ms | 1.83 ms | 133 MiB |
| Python FastAPI | 75 | 413.9 ms | 730.0 ms | 13.55 ms | 104 MiB |
| PHP-FPM | 542 | 57.5 ms | 88.3 ms | 1.84 ms | 51 MiB |

### Add to cart: idempotent write with `fsync`

| Stack | Requests/s | p50 | p99 | CPU per request | Memory (PSS) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Riegelwerk before | 249 | 22.9 ms | 1,552.4 ms | 3.83 ms | – |
| **Riegelwerk** | **537** | 58.5 ms | 139.3 ms | 1.68 ms | 60 MiB |
| Node.js | 2,936 | 9.8 ms | 23.1 ms | 0.18 ms | 75 MiB |
| Python FastAPI | 1,205 | 3.6 ms | 432.0 ms | 0.72 ms | 60 MiB |
| PHP-FPM | 1,203 | 23.3 ms | 78.1 ms | 0.61 ms | 50 MiB |

On each add, Riegelwerk also checks the guest session and its rate limits and records an event. It returns the updated cart with prices and UI commands (1,753 B). The baselines return only a count (23 B).

## How much load fits on one core

Fixed arrival rate on the home page, with latency measured from the scheduled start, so queueing is included:

| Load (share of peak) | Riegelwerk | Node.js | Python FastAPI | PHP-FPM |
| --- | --- | --- | --- | --- |
| 25% | 691/s, p99 3 ms | 2,316/s, p99 3 ms | 785/s, p99 4 ms | 675/s, p99 2 ms |
| 50% | 1,382/s, p99 14 ms | 4,632/s, p99 12 ms | 1,570/s, p99 90 ms | 1,349/s, p99 16 ms |
| 75% | 2,073/s, p99 411 ms | 6,948/s, p99 185 ms | 2,355/s, p99 88 ms | 2,024/s, p99 703 ms |
| 90% | 2,487/s, p99 1,215 ms | 8,337/s, p99 190 ms | 2,826/s, p99 842 ms | 2,429/s, p99 361 ms |

Plan for about **1,400 HTML page views per second per core** if the p99 must stay under 20 ms. Suppose a visitor loads one page or API call every ten seconds. Then one core serves about **14,000 simultaneously active visitors**, or around 5 million page views per hour. Use the cart figure (about 540/s at full load) for purchase peaks. Static assets come from the in-memory cache and cost little in comparison.

As in every stack, latency rises sharply above about 60–70% of peak. Leave that headroom.

## Post-quantum TLS

| Connection type | Requests/s | CPU per request |
| --- | ---: | ---: |
| Keep-alive, home page over TLS 1.3 with X25519MLKEM768 | 2,281 | 0.44 ms |
| New connection per request, X25519MLKEM768 | 1,831 | 0.48 ms |
| New connection per request, X25519 (classical) | 2,442 | 0.37 ms |

The new-connection rows fetch `robots.txt`, so the handshake dominates. The hybrid key exchange costs about 0.1 ms of CPU more per handshake. Browsers keep connections open, so for real visitors the difference is small.

## What changed

Profiling under load (`perf`) showed that most of the time went into database setup rather than shop logic:

| Cause | Share of CPU before | Change |
| --- | ---: | --- |
| A new SQLite connection per request, with the schema read again | about 25% of the home page | Connections stay open per worker thread |
| SQL compiled for every query | about 17% of the home page | Prepared statements cached per connection |
| Listing pages parsed and sorted the JSON of all products | about two thirds of the home page once connections were reused | Partial expression index `product_rank` |
| Writers slept in SQLite's busy handler | p99 1.5 s on carts | Writers queue on an in-process lock |
| Database pages copied with `pread()` | about 50% of a cart request | Memory-mapped reads |
| The product list was rebuilt per catalog request | about 17% of the catalog API | Cached per catalog revision |

Durability is unchanged: every write is still flushed with `synchronous=FULL`.

## Remaining gaps and next steps

- **Plain Node.js is still 3× faster on HTML.** Most of the remaining cost is JSON handling (nlohmann/json) and copying values through the RGL interpreter. Serving cached page fragments and raw JSON bytes is the next step.
- **Catalog API:** values are copied several times on their way through the interpreter. Passing cached bytes through would close most of the gap to Node.js and PHP.
- **Cart:** a cart request runs many SQL statements, including session and rate-limit bookkeeping. Merging them would help, as would `synchronous=NORMAL` if the operator accepts losing the last commits on power loss. WAL keeps the database consistent either way.
- **Tail latency above 70% load** is higher than in Node.js. 32 worker threads compete for one core. A worker count tied to the number of cores is worth testing.

## Limits of this comparison

- The baselines are minimal and carry none of the shop's security and product features. A real shop on the same stack is slower. For context: published tests of WooCommerce product pages on PHP 8 report tens of requests per second, and monitoring data from live Shopware 6 shops shows median server response times of several hundred milliseconds. These numbers come from other hardware and setups and are not directly comparable.
- The VM shares a physical host. Runs vary by roughly ±10%; `rps_runs` in the raw data shows every run.
- The load generator and the server ran on the same machine over loopback, so the network was not measured.
- Each stack had one core. Riegelwerk, PHP-FPM and multi-worker uvicorn scale with more cores. Node.js needs a cluster or several processes to do the same.

Reproduce with `python3 benchmarks/compare/run.py`. The [method](../benchmarks/compare/README.md) lists the requirements.

[WooCommerce on PHP 8 (Kinsta)](https://kinsta.com/blog/php-benchmarks/) · [Shopware 6 response time benchmark (Tideways)](https://tideways.com/profiler/blog/performance-benchmark-report-second-half-of-2025-for-shopware-6)
