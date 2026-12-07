# Native shop load test with 250 products and 2,000 buyers

**English** · [Deutsch](shop-scale.de.md) · [All guides](README.md)

<a name="lasttest-des-nativen-shops-mit-250-produkten-und-2000-käufern"></a>

On December 7, 2026, two optimized C++ builds were measured against the same local dataset. The baseline was [3988d58](https://github.com/Maetti79/WebAssembler/commit/3988d58c838ec239a0790fd440f156b8c60c1459), which already had TLS keep-alive and asset caching. The second build added page-specific data queries, shop SEO and the admin dashboard.

<a name="was-sich-für-besucher-ändert"></a>

## What changed for visitors

| Metric | Before | After |
| --- | ---: | ---: |
| Homepage HTML | 131,060 B | 6,580 B |
| Product page HTML | 116,447 B | 5,113 B |
| FAQ HTML | 117,124 B | 4,182 B |
| Signed-in customer's account HTML | 116,968 B | 2,319 B |
| Mobile first visit, total transfer | 412,253 B | 294,160 B |
| Mobile repeat visit, total transfer | 131,360 B | 6,880 B |
| Largest Contentful Paint (LCP), first visit | 656 ms | 456 ms |
| LCP, repeat visit | 300 ms | 124 ms |

The homepage includes six product cards. A product detail page includes the selected item and three recommendations. The FAQ loads zero products. The test found 250 distinct product IDs across eleven catalog pages. Searching for the final product worked in both languages. The full catalog is still available through the catalog API.

<a name="durchsatz-über-tls-13"></a>

## TLS 1.3 throughput

| Workload | Metric | Before | After |
| --- | --- | ---: | ---: |
| 1,000 requests, 16 parallel clients | Responses/s | 1,066.8 | 1,828.4 |
| Same run | Response time p95 | 45.43 ms | 26.44 ms |
| Same run | Total response body data | 51.76 MB | 4.72 MB |
| 10,000 requests, 32 parallel clients | Responses/s | 1,262.0 | 1,464.2 |
| Same run | Response time p95 | 75.90 ms | 65.37 ms |

Equal shares of traffic went to the homepage, a product page, JavaScript, CSS and a 1 KiB video range. The test checked response status, range and content. The shorter workload interleaved old and new builds over six runs. The table shows the median of the three runs per build. Throughput ranged from 961 to 1,222 responses/s on the baseline and from 1,112 to 1,867 on the newer build. The longer workload ran once per build. A p95 of 65.37 ms means that 95% of the measured responses completed within that time.

<a name="verwaltung-und-bestellungen"></a>

## Administration and orders

The dataset spans 90 UTC dates and contains 2,000 distinct buyers and 2,000 encrypted orders with distinct invoice numbers. The independent total from line prices and quantities was **€559,124.25**. The dashboard, status breakdown and time series all matched. Filtering seven days to **Prepared** returned the expected 46 orders worth **€11,410.25**.

| Native admin query | Median | p95 | Requests |
| --- | ---: | ---: | ---: |
| Full dashboard after startup, cold summary cache | 370.83 ms | – | 1 |
| Full dashboard, warm cache | 29.05 ms | 45.91 ms | 20 |
| Seven days, Prepared status | 4.45 ms | 10.10 ms | 20 |
| First search across all encrypted customer contacts | 341.17 ms | – | 1 |
| Customer search with a warm cache | 19.78 ms | 27.97 ms | 20 |
| Individual order details | 1.60 ms | 2.56 ms | 20 |

The initial admin HTML was 2,131 B and contained the page layout. Metrics, charts and the first page of orders loaded in one additional 8,521 B response. The cold-cache cost includes decrypting historical order or account data for the first query. Other checks covered guest and customer access, an owner's invoice, a status change and historical prices after a catalog price edit.

Four signed-in buyers each placed 25 new orders on a separate database copy. Every checkout was retried with the same key. This yielded exactly 100 new orders and 100 new invoice numbers. Median latency for the first checkout call was 5.06 ms and p95 was 12.50 ms. Demo orders do not settle real payments.

<a name="messbedingungen-und-reproduktion"></a>

## Environment and reproduction

Server and client ran on the same x86-64 Linux machine over TLS 1.3 on loopback. The environment had nine allocated logical CPUs, GCC 14.2 with `-O2`, OpenSSL 3.5.9 and SQLite. Every run used a SQLite backup of the same fixture. The 18,440,192 B source database passed SQLite's integrity check. There were 2,000 stored buyers. The largest concurrent workload used 32 clients.

Chromium simulated a mobile device with a 390 × 844 CSS-pixel viewport, device pixel ratio 2, 40 ms latency, 10 Mbit/s download and 2 Mbit/s upload. First visits used fresh profiles and repeat visits reused the browser cache. Measurements included HTML and the browser-reported transfer sizes with its standard header allowance. The 250 variants share six product photos. A shop with 250 distinct images or real internet traffic can produce different results.

The [benchmark setup](../benchmarks/shop-scale/README.md) creates all accounts, keys and orders locally. The [raw results](../benchmarks/shop-scale/results.json) contain sizes, timings, comparisons and verification results.
