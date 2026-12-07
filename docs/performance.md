# Page load time, transfer size and server throughput

**English** · [Deutsch](performance.de.md) · [All guides](README.md)

<a name="ladezeit-datenvolumen-und-serverlast"></a>

Measured on December 7, 2026 using the native C++ shop. The baseline was `f41a523`, which includes the element inspector and TCP_NODELAY. Both release binaries were built with GCC 14.2, C++20 and `-O2` on the same x86-64 Linux system. Client and server ran on the same machine using TLS 1.3 and OpenSSL 3.5.9. Each test used a separate temporary database.

<a name="was-ein-besucher-lädt"></a>

## What a visitor downloads

Chromium 156 opened the German homepage at 1280 × 800 CSS pixels and a device pixel ratio of 1. It simulated 40 ms of network latency, 10 Mbit/s downstream and 2 Mbit/s upstream. Each run started with an empty browser profile. For the repeat visit, the same tab navigated to `about:blank` and back to the shop with its browser cache enabled.

| Metric | Baseline | With caching and updated transport |
| --- | ---: | ---: |
| First visit, bytes transferred | 565,830 | 287,661 |
| Repeat visit, bytes transferred | 261,174 | 6,768 |
| First visit, HTTP requests with a transfer | 35 | 32 |
| Repeat visit, HTTP requests with a transfer | 9 | 1 |
| Homepage HTML response body | 38,471 B | 6,468 B |
| Largest Contentful Paint (LCP), first visit | 900 ms | 460 ms |
| LCP, repeat visit | 388 ms | 168 ms |

The table shows medians across three runs per build. Bytes are the sum of same-origin `transferSize` from Navigation Timing and Resource Timing, including the browser's header allowance. These measurements exclude WebSocket messages and TLS handshake bytes. A Chromium `PerformanceObserver` recorded LCP. At this viewport size the browser loaded a 960-pixel-wide hero image, down from 1,672 pixels in the baseline.

<a name="wie-viele-anfragen-der-server-beantwortet"></a>

## How many requests the server handles

In each run 16 parallel HTTPS clients made 1,000 GET requests in total, with four clients per loopback address. The mix was evenly split between the homepage, a product page, JavaScript, CSS and a 1,024-byte range of a video. Each client had its own guest session, offered gzip and reused keep-alive connections when available. The test checked the status and contents of every response. Requests that established test sessions were excluded from the measurement.

| Metric, median of three runs | Baseline | With caching and updated transport |
| --- | ---: | ---: |
| Successful requests per run | 1,000 | 1,000 |
| Requests per second | 990.1 | 2,163.5 |
| Median response time | 13.94 ms | 3.67 ms |
| 95th-percentile response time | 31.23 ms | 19.44 ms |
| New TLS connections per run | 1,000 | 16 |
| Response body bytes per run | 21,486,000 B | 4,490,800 B |

In an additional run, 32 parallel clients used eight direct client addresses. All **10,000** responses passed content validation. The server delivered 1,957.6 requests/s with 9.53 ms median and 43.70 ms p95 latency. The clients opened 160 TLS connections.

These measurements cover reads in the six-product demo. Concurrent checkout, larger catalogs and public internet traffic need separate measurements on representative data and hardware. See the [subsequent scale test](shop-scale.md) for a larger dataset.

<a name="reproduzieren"></a>

## Reproduce the benchmark

Run these commands in each checkout with the [native dependencies](operations.md). For the older baseline commit, copy the same two benchmark scripts into its `native/` directory. The browser test requires Python Playwright, Chromium and OpenSSL. Set `CHROMIUM_BIN` to select your local Chromium binary.

```sh
make -j2
python3 native/bench_http.py --requests 1000 --clients 16
python3 native/bench_http.py --requests 10000 --clients 32
python3 native/bench_browser.py --wan
```

The two main measurements each ran in the order A, B, B, A, A, B. The scripts print JSON results. `make test` also checks cart isolation on a reused TLS connection, new context URLs after text edits, current prices and design, checkout protection, ETags, HEAD and byte ranges. The browser tests exercise sign-in, ordering, the inspector and UI components.
