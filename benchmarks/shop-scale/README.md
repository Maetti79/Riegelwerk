# Load test with 250 products and 2,000 buyers

**English** · [Deutsch](README.de.md) · [All guides](../../docs/README.md)

<a name="lasttest-mit-250-produkten-und-2000-käufern"></a>

These scripts generate isolated test data and start the native C++ server on loopback with TLS 1.3. The baseline is the [release with asset caching](https://github.com/Maetti79/WebAssembler/commit/3988d58c838ec239a0790fd440f156b8c60c1459). The server runs without Node.js.

<a name="reproduzieren"></a>

## Reproduce the test

Use Linux with the [native development libraries](../../docs/operations.md), a C++20 compiler, Python 3, OpenSSL 3.5 or later, and a built server. The scripts import the test clients from `native/`. Browser measurements also require Python Playwright and Chromium. Run the following from the repository root. Choose a new output directory for `prepare_scale.py`.

~~~sh
repo=$(pwd)
fixture=/tmp/webassembler-scale-test
make -C "$repo" -j2
cd "$repo/benchmarks/shop-scale"
python3 prepare_scale.py "$repo" "$fixture"
python3 verify_scale.py "$fixture/fixture"
CHROMIUM_BIN=/usr/bin/chromium python3 measure_scale.py "$repo" \
    --fixture-root "$fixture" --output measurements.json --mobile --checkout
python3 sustained.py "$repo" "$fixture/fixture"
python3 dashboard_scale.py "$repo" "$fixture/fixture" --output dashboard.json
python3 scaled_catalog.py "$repo" "$fixture/fixture"
~~~

For a before-and-after comparison, build both checkouts with the same compiler options and reuse the dataset. The six comparison runs used `measure_scale.py --datasets fixture --mobile`, alternating the builds in the order old, new, new, old, old, new. The [test report](../../docs/shop-scale.md) describes the conditions. [results.json](results.json) contains individual and aggregate measurements.

The fixture derives distinct product IDs, names and prices from the six demo products. The variants share the six product photos. Each account receives its own random salt, an Argon2id password verifier and a contact record encrypted by the native key vault. A fresh random value per fixture is used to generate local test passwords. All people and addresses are synthetic.

Orders go through the native cart and checkout methods. Each order has one to three lines with one to three units per line. The test compares every stored total with an independent calculation. It distributes the 2,000 orders across 90 UTC dates and all three order statuses. The first buyer receives the admin role through the regular native grant mechanism. The remaining buyers use customer accounts.

Each measurement runs against a SQLite backup. The source fixture retains its 2,000 orders when a checkout test places additional orders on its own copy. Credentials, databases, certificates and keys stay in the private temporary directory for that run.
