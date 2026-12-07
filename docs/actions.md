# Actions, events and tasks

**English** · [Deutsch](actions.de.md) · [All guides](README.md)

<a name="aktionen-ereignisse-und-tasks"></a>

The native shop registers its public operations in `shop/operations.json`. Each operation has a stable name, access rule, handler and input schema. The storefront, HTTP API and MCP share this registry and execute the same transactions. The RGL method `Store.checkout` also checks that the customer is signed in before it reads the order lines.

| Operation | Access | Result |
| --- | --- | --- |
| `products.list` | Guest | Visible products with prices in cents |
| `basket.add` | Guest | Adds a quantity. Use a fresh UUID as the `key` for each new addition. Retrying with the same UUID adds the quantity once. |
| `basket.get`, `basket.set` | Guest | The caller's cart. Set the quantity to zero to remove an item. |
| `account.register`, `account.login`, `account.logout` | Guest or account, depending on the operation | Registration and login rotate the session and carry the guest cart into the account. |
| `order.place` | Signed-in customer | An order number. Retrying with the same checkout key returns the original number. |
| `events.list` | Guest or customer | Up to 100 persisted public events or events belonging to the caller after `after`. Use the returned cursor to continue. |
| `invoice.get`, `invoice.email` | Customer who owns the order | A PDF link or a delivery job ID. The recipient is the address stored on the account. |
| `catalog.export`, `task.get` | Administrator, or the job owner for delivery status | Start a durable export task or look up task status. |
| `recording.start/append/finish/list/delete` | Customer who owns the recording | Upload chunks in order, convert, download privately or delete. |
| `passkey.enroll/options/verify`, `account.complete` | Account or pending login, depending on the step | Verify the device and complete the original session. |

Events such as `basket.updated`, `account.registered` and `order.placed` are committed to SQLite in the same transaction as the business operation. Rolling back a checkout also rolls back its order event. A task can finish later. For example, an export returns an ID immediately while the queue builds the archive.

## HTTP

`GET /api/v1/actions` lists the action contracts. Send a JSON object to `POST /api/v1/actions/NAME` to receive a `value` and any browser commands. Retain cookies across steps and update them after each session rotation. An API client can also present a previously issued session as a bearer token. Anonymous checkout returns HTTP 401 with the available next actions. Use an interactive prompt or a secret store for passwords.

```sh
base=http://127.0.0.1:8080
jar=$(mktemp)
curl -sS -c "$jar" -b "$jar" -H 'Content-Type: application/json' \
  -d '{}' "$base/api/v1/actions/products.list"
curl -sS -c "$jar" -b "$jar" -H 'Content-Type: application/json' \
  -d '{"id":"ripple","qty":1,"key":"65876a8c-f2d3-4438-a49c-46cb0d625791"}' \
  "$base/api/v1/actions/basket.add"
```

`account.register` accepts `name`, `email` and `password` and signs in the new customer. `account.login` accepts `email` and `password`. With a passkey enabled, the response contains `signed: false`, a short-lived ticket and a `verificationUrl`. The customer opens the URL and verifies the passkey. The requesting client then calls `account.complete` with its original session. PDF and recording downloads require authentication.

## MCP

The native `POST /mcp` endpoint supports JSON-RPC initialization, `ping`, `tools/list` and `tools/call` and returns JSON. Clients send `Accept: application/json, text/event-stream`. These methods implement protocol versions 2025-03-26, 2025-06-18 and 2025-11-25. Named shop tools expose the shop tasks.

For desktop MCP hosts, the same binary runs as a local stdio client. It connects to the shop, keeps cookies in memory and verifies the server certificate over HTTPS. A desktop configuration can launch it directly.

```json
{"mcpServers":{"riegelwerk":{"command":"/opt/riegelwerk/build/rgl","args":["mcp","https://shop.example.org"]}}}
```

Put `RGL_MCP_EMAIL` and `RGL_MCP_PASSWORD` in the local client's process environment. The client sends them in the TLS-protected Authorization header only when explicitly invoking `account.register` (with a `name` argument), `account.login` or `passkey.enroll`. Guests can start without credentials. A direct HTTP MCP client needs a cookie jar or a previously issued shop session for a multi-step purchase. MCP hosts that exclusively support OAuth need a separate OAuth integration. The built-in stdio client runs without Node.js. [MCP transport specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

<a name="eigene-native-rgl-anwendungen"></a>

## Actions in your own native RGL application

An application manifest without a shop also gets HTTP API, WebSocket and MCP support. Each entry under `actions` points to a RGL method taking one input object. Optional `actionInfo` describes its purpose, kind and access rule. Setting `access: "admin"` enforces the role check on all three transports. The handler validates the business fields. In `examples/catalog/app.json`, `quote` is public and the price change and export actions require an administrator.

<a name="element-inspektor"></a>

## Element inspector

Open **Developers** in the footer and choose **Inspect an element**. Outlines identify registered elements. Click an element or focus it and press Enter to inspect its context. Selection mode suppresses the element's usual action. **Translation field** shows the entry in the selected shop language from `shop/messages.json`. **RGL method** shows the compiled method name, relative source path, one-based line numbers and matching source excerpt. Choose **Copy context** to use the selection in an editor or an AI task.

| Tool | Example arguments | Response |
| --- | --- | --- |
| `element.list` | `{"lang":"en"}` | IDs, pages and labels for registered elements |
| `element.inspect` | `{"id":"product.add","lang":"en","part":"text"}` | One translation field with its path, key and value |
| `element.inspect` | `{"id":"product.add","lang":"en","part":"logic"}` | The associated method from the running version. Native shop: administrators only by default |

Both queries are available via `POST /api/v1/actions/NAME` and MCP `tools/call`. Server source can contain private business rules, so the native shop returns `part: "logic"` only to administrators and answers others with 403 `adminOnly`. To show the source to every visitor, as in the open demo, set `"inspector": {"publicSource": true}` in the private configuration. The add-to-cart handler is `Store.add` in the self-hosted C++ shop and `Store.cart` in the Worker. The Worker's `POST /mcp` endpoint exposes the two inspector tools. Make source changes in the project checkout. A translation key can be shared by multiple views.

To register an element, give it a stable ID in `shop/elements.json` and specify its page, translation key and public method. Set `workerMethod` if the Worker uses a different handler. Put the same ID on the actual trigger as `data-rgl-element`. In a RGL view, `ui.link` takes the ID as its fourth argument. The runtime resolves the methods from the compiled program at startup. The client sends a registered ID.
