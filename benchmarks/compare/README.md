# Stack comparison benchmark

**English** · [Deutsch](README.de.md) · [Results](../../docs/benchmark.md)

This benchmark compares the native Riegelwerk shop with the same three shop operations written for three common web stacks. All stacks use the same machine, data, durability setting and load generator. The goal is a fair, repeatable answer to two questions: how much load one server core handles, and how Riegelwerk compares with other languages and frameworks.

## What runs

| Stack | Implementation |
| --- | --- |
| Riegelwerk | The complete native shop (`build/rgl serve shop/app.json`), with sessions, CSP nonces, SEO metadata, translations, encrypted customer data and idempotent carts |
| Node.js | [`baselines/node/server.mjs`](baselines/node/server.mjs): `node:http` and `node:sqlite`, no framework |
| Python | [`baselines/python/app.py`](baselines/python/app.py): FastAPI with uvicorn (uvloop, httptools), one worker, `sqlite3` |
| PHP | [`baselines/php/index.php`](baselines/php/index.php): nginx with PHP-FPM (four workers) and OPcache, PDO SQLite, no framework |

The baselines are deliberately minimal. They have no CSRF or origin checks, encryption, templating engine, translations or SEO. Treat their numbers as the upper limit for each stack. A real shop built on these stacks does more per request and is slower. WooCommerce, Shopware and Magento run on the PHP stack shown here.

## Workloads

| Name | Riegelwerk | Baselines | Work per request |
| --- | --- | --- | --- |
| `home` | `GET /en` | `GET /` | Server-rendered HTML with six featured products and their JSON state |
| `catalog` | `POST /api/v1/actions/products.list` | `POST /api/products` | All 250 active products as JSON (about 226 KB) |
| `cart` | `POST /api/v1/actions/basket.add` | `POST /api/cart` | Validate input, idempotent insert keyed by a fresh UUID, update the cart, return the item count |

Every stack reads the same 250 product records. The run copies them from the Riegelwerk fixture into an identical SQLite schema for the baselines. Every stack runs SQLite in WAL mode with `synchronous=FULL`, so each committed cart change is flushed to disk.

## Method

- **One core per side.** The server runs on CPU 0 and the load generator on CPU 1 (`taskset`). Results are therefore per server core.
- **Load generator.** [`loadgen`](loadgen/main.go) is a small Go program that uses only the standard library. Each connection uses keep-alive and sends its next request when the previous one finishes (closed loop). Connections come from several loopback addresses (127.0.0.1, .2, ...), four per address. Riegelwerk limits each client IP to five active connections as abuse protection, and the test should measure capacity rather than that limit. All stacks get the same treatment.
- **Open-loop latency.** For latency under realistic load, requests arrive at a fixed rate (25, 50, 75 and 90% of each stack's own maximum). Latency counts from the scheduled start, so queueing is included.
- **Server cost.** CPU time and proportional memory (PSS) of the whole server process tree, including nginx and PHP-FPM workers. PSS counts shared pages, such as a memory-mapped database, once.
- **Repetitions.** Each stack and workload runs three times for 15 s after 5 s of warm-up on a fresh server and database. The report shows the run with the median throughput; `rps_runs` in the JSON lists all three.
- **TLS.** A separate run measures new TLS 1.3 connections per second with X25519MLKEM768 and with classical X25519.

## Run it

Requirements: a built server (`make`), OpenSSL 3.5 or later, Go 1.24 or later, Node.js 22 or later, PHP 8.3 with `php-fpm` and `pdo_sqlite`, nginx, and a Python with `fastapi` and `uvicorn[standard]`.

```sh
python3 benchmarks/shop-scale/prepare_scale.py "$PWD" /tmp/rgl-scale   # 250 products, 2,000 buyers
python3 benchmarks/compare/run.py --fixture /tmp/rgl-scale/fixture --output results.json
```

Use `--only riegelwerk node` or `--parts compare ramp` to run a subset. A full run takes about 25 minutes. Run it on an otherwise idle machine and report the CPU model and core count with any result.
