<h1><a href="public/riegelwerk-logo.svg"><img src="public/riegelwerk-logo.svg" width="292" alt="Riegelwerk"></a></h1>

**English** · [Deutsch](README.de.md) · [All guides](docs/README.md) · [Migration guide](docs/upgrade.md) · [Contribute](CONTRIBUTER.md)

Riegelwerk is an **AI-first web framework** with its own `.rgl` language and native C++20 server. Developers decide which operations an application may perform. An AI coding agent can locate and edit one action that the browser, HTTP clients and MCP agents all use.

- **Post-quantum TLS 1.3 (ML-KEM-768).** The native server negotiates the hybrid group X25519MLKEM768 and encrypts sensitive fields with ML-KEM-768. [Post-quantum guide](docs/post-quantum.md)
- **AI-first design.** Every business operation is one named action with an access rule and an input schema. The storefront, the HTTP API and MCP agents call the same handler, so an agent can operate the shop with the same permissions as a person.
- **Friendly to AI coding agents and vibe coders.** Small `.rgl` methods, one place per business rule, an element inspector that points to the exact method and translation behind a control, and [working rules for agents](AGENTS.md). Describe a change, let your agent make it, review the diff.

**Project status.** This open-source project is a reference implementation. The shop records demo orders. Its automated tests and benchmarks are published, and an independent production security assessment has yet to be documented. [Security policy and reporting](SECURITY.md)

**[Run the complete demo shop](docs/demo-shop.md)** with six example products. The native store supports five languages, EUR and USD, value vouchers, customer accounts with optional passkeys, PDF invoices and a merchant back office. The demo works without payment or email credentials.

## Follow one action from the storefront to MCP

In the native shop, **Add to cart** invokes `basket.add`. An HTTP client calls `POST /api/v1/actions/basket.add`. An MCP client calls `tools/call` with `name: "basket.add"`. All three use the same input fields, `id`, `qty` and `key`, and run `Store.add`.

~~~rgl
  method add(input)
    form.check("add", input)
    let cart = shop.add(input)
    ui.text("cart.count", shop.count(cart))
    return cart
  end
~~~

The [action catalog](shop/operations.json) grants guests access to `basket.add`. Its [RGL handler](shop/shop.rgl) validates the input, calls the registered shop service and updates the cart counter. Retrying the same key counts the addition once. `order.place` requires a signed-in customer. The [element inspector](docs/actions.md#element-inspector) can give an editor or agent the exact translation field or running RGL method behind a control.

RGL executes reviewed project source with registered host functions and an execution budget. A granted function can still change data or send mail. Developers review grants and enforce authorization in the host. For AI-assisted changes, track accepted tasks, regressions and tokens per accepted change. The published [runtime benchmark](docs/shop-scale.md) measures server and browser behavior. On loopback, with 250 products and 2,000 stored buyers, homepage HTML fell from 131,060 to 6,580 bytes. The largest run used 32 parallel clients. [Working rules for contributors and AI agents](AGENTS.md)

## Choose a runtime

| Runtime | Sign-in | Storage | Admin role |
| --- | --- | --- | --- |
| Native C++ shop (primary runtime) | Shop email/password accounts, optional passkeys | Local SQLite and private files | Grant an existing account with `rgl grant-admin` |
| Self-hosted Cloudflare Worker | Verified Cloudflare Access JWT | D1 for records, R2 for files | Stored admin flag initially granted to the verified account matching `SHOP_ADMIN_EMAIL` |
| Hosted demo on ChatGPT Sites (Worker adapter) | Shop email and password, optional customer passkey | D1 and R2 | Pre-provisioned account with a stored admin flag and a verified passkey |

The [hosted demo](https://riegelwerk.maetti79.chatgpt.site/en) runs the **Worker adapter**. Use your personal demo voucher to place a test order. [Try the hosted checkout](docs/demo-shop.md#try-the-hosted-checkout)

Guests can use **Sign in** in the header or mobile menu. On the [demo sign-in page](https://riegelwerk.maetti79.chatgpt.site/en/login), **Forgot your password?** lets you set a new shop password with your one-time recovery code. Save the code when you register.

To run the complete shop without Node.js, use the native server below. Its [API and MCP action coverage](docs/actions.md) also extends beyond the hosted demo's read-only MCP inspector tools.

<a name="riegelwerk-shop-nativ-starten"></a>

## Run the shop on the native server

**Public listener requirements.** The default quick start binds to loopback. Binding to another address requires TLS 1.3, the X25519MLKEM768 group (or `--tls-key-exchange preferred` for older clients) and `--sandbox PROJECT`. The sandbox rejects root and requires Landlock ABI 3 or later (upstream Linux 6.2+, with Landlock enabled). Put the read-only project outside `/tmp` and `/uploads`. Choose the private data directory with `--data` or `database.directory`. In sandbox mode it must be a subdirectory of `/uploads` or `/tmp`. The supplied systemd unit uses `/uploads/private` and a service-private `/tmp`. [Server configuration](docs/operations.md) · [Sandbox implementation](native/sandbox.cpp) · [Kernel ABI table](https://man7.org/linux/man-pages/man7/landlock.7.html#VERSIONS)

The reference shop runs in the C++ process. It uses SQLite for customer accounts with optional passkeys, carts, orders, invoices, SMTP jobs and layout settings. The storefront, HTTP API and MCP share the same named actions. Guests can browse and fill a cart. Placing an order requires signing in or registering.

Install the system packages in the [operations guide](docs/operations.md), then start the server.

```sh
make -j2
private=$(mktemp -d)
./build/rgl keys init "$private/keys"
export RGL_KEY_DIR="$private/keys"
./build/rgl serve shop/app.json --port 8080 --data "$private/data"
```

Open `http://127.0.0.1:8080/en` for the shop and `/en/components` for the interactive component gallery. The German routes are `/de` and `/de/komponenten`. The catalog supports search, filters, sorting, cards and a table view. The gallery demonstrates form states, spinners, dialogs, a guided tour, drag and drop, images, QR codes, and camera and audio controls.

[API and MCP](docs/actions.md) · [TLS, filesystem sandbox, keys and SMTP](docs/operations.md) · [Language and editor](docs/language.md) · [Demo shop](https://riegelwerk.maetti79.chatgpt.site/en) · [Live component gallery](https://riegelwerk.maetti79.chatgpt.site/en/components) · [Components for your own RGL applications](docs/components.md)

<a name="riegelwerk-shop-mit-dem-worker-adapter-starten"></a>

## Run the shop with the Worker adapter

The Worker adapter is also available as a reference implementation. Its local development server requires Node.js 24 or later and npm.

```sh
npm install
npm start
```

Open `http://127.0.0.1:5173/en` for English or `/de` for German. The local server creates `.local/` for the SQLite database and uploaded files. It uses the SQLite driver in the Node.js standard library and the `ws` package for WebSocket transport.

```sh
npm run build
npm test
node scripts/rgl.mjs check shop/shop.rgl
node scripts/rgl.mjs run shop/shop.rgl CartPrice.total '[[{"price":3400,"qty":2}]]'
```

The last command returns `6800` cents. To develop locally as an administrator, set `RGL_DEV_EMAIL` and `SHOP_ADMIN_EMAIL` to the same test email address before starting the server. The development identity is scoped to the local adapter. The hosted shop checks its own session and a verified passkey before granting administrator access.

<a name="integrationen"></a>

## Integrations

SOAP, media recording and conversion, PDF invoices, SMTP and catalog export demonstrate host capabilities. The action model itself consists of a named contract, its access rule and a handler. Several integrations are bundled in the current builds. [Integrations, jobs and runnable examples](docs/extensions.md)

<a name="einstiegspunkte"></a>

## Where to find things

| Path | Start here for |
| --- | --- |
| [`shop/app.json`](shop/app.json) | Native shop manifest. Connects RGL sources, routes, action contracts, jobs and allowed public assets. |
| [`shop/operations.json`](shop/operations.json) and [`shop/shop.rgl`](shop/shop.rgl) | Action names, access rules, schemas and the business methods invoked by the storefront, HTTP API and native MCP endpoint. |
| [`native/`](native/) | Primary C++ server and language implementation. Start with [`main.cpp`](native/main.cpp), [`parser.cpp`](native/parser.cpp), [`vm.cpp`](native/vm.cpp) and [`http.cpp`](native/http.cpp). |
| [`native/shop_store.cpp`](native/shop_store.cpp) and [`native/shop_accounts.cpp`](native/shop_accounts.cpp) | Native SQLite cart, order and account operations. [`admin_reports.cpp`](native/admin_reports.cpp) handles reporting. |
| [`conformance/`](conformance/) | Shared language fixtures run against both interpreters. |
| [`shop/`](shop/) and [`public/shop/`](public/shop/) | RGL views and HTTP rules, routes, five-language messages, jobs and browser views. [`public/framework.css`](public/framework.css) supplies shop UI styles. |
| [`framework/`](framework/), [`server/shop.mjs`](server/shop.mjs) and [`drizzle/`](drizzle/) | Worker comparison implementation, its shop storage adapter and D1 migrations. [Worker reference](docs/reference.md) |

<a name="shop-bedienen"></a>

## Use the shop

Filter products by category or search term and sort them by name or price. Checkout saves a demo order with a price snapshot and an order number. Retrying the same checkout returns the same order. The native shop accepts fixed-value vouchers and supports one-time EUR and USD card payments through [Stripe Checkout](docs/payments.md). The operator configures flat shipping and tax treatment. Inventory reservation and carrier booking require separate integrations. The legal notice, terms and privacy pages describe the private demo. A commercial deployment needs operator details and terms appropriate to the business.

Guests can fill a cart before signing in. The shop merges the guest cart into the customer's account on sign-in. The hosting audience can be managed separately from shop accounts.

The multilingual [admin dashboard](docs/management.md) shows total order value, order count, distinct buyers and average order value. Date, status and search filters apply to the charts and the order table. Customer search opens the customer's profile and orders. The [shop SEO guide](docs/shop-seo.md) covers product metadata, structured data and multilingual sitemaps.

The [load test with 250 products and 2,000 buyers](docs/shop-scale.md) measures browser transfers, HTTPS throughput, admin queries and checkout retries.

Administrators can create and edit products and translations, upload images, hide products and update order status. The layout editor provides a live preview of the brand name, logo, fonts, palette, corner radius, spacing, shadows, header, footer and side menu. Save to apply the design to the shop.

<a name="worker-selbst-hosten"></a>

## Self-host the Worker

`npm run build` produces `dist/server/index.js` and the portable source archive `dist/riegelwerk.zip`. The example in `deploy/wrangler.example.toml` configures D1, R2 and an optional Durable Object for WebSocket updates across instances. SQLite migrations live in `drizzle/`.

The portable Worker defaults to signed Cloudflare Access assertions. The [shop account configuration](docs/operations.md#hosted-shop-accounts) enables email and password sign-in on your own Worker. Set `RGL_ACCESS_ISSUER` to the team URL without a trailing slash, `RGL_ACCESS_AUD` to the application's audience tag, and `SHOP_ADMIN_EMAIL` to the administrator's email address. The adapter checks the signature, expiration, issuer, audience, token type, user ID and email. Without identity verification configured, public pages and guest actions remain available. The private Sites shop uses a separate entry point behind platform sign-in. The local development identity, `RGL_DEV_EMAIL`, is restricted to loopback.

Apply the D1 migrations from `drizzle/` before updating the Worker. To save shipping and billing addresses, set the Worker secret `RGL_PROFILE_KEY` to 32 randomly generated bytes encoded as unpadded base64url. Keep the same key across deployments to read previously saved addresses. The native server uses its own key vault.

With the `RGL_LIVE` binding, the Worker's WebSocket connections share a Durable Object. Without that binding, the Worker notifies its local connections and visible browser tabs check the stored revision every six seconds. The private demo uses this revision check.

<a name="lizenz"></a>

## License

Riegelwerk and the demo shop use the [MIT License](LICENSE). The bundled [Inter](docs/inter-OFL.txt) and [JetBrains Mono](docs/jetbrains-mono-OFL.txt) fonts use the SIL Open Font License 1.1. The [QR generator notices](docs/qr-license.txt) include Kazuhiko Arase's MIT license and the Apache 2.0 distribution license for `qrcode-terminal`.
