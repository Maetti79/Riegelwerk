# Working on WebAssembler

**English** · [Deutsch](AGENTS.de.md) · [All guides](docs/README.md)

These instructions apply throughout the repository. WebAssembler is an AI-first framework for small, reviewable business actions. Help an AI locate and change the right rule, keep browser transfers small, and enforce the granted permissions on every invocation.

## Start with the action

1. Trace the existing path from a control or tool to its action name, access rule, input schema and WA method. For the shop, start with [the registration](shop/operations.json), [forms](shop/forms.json) and [WA methods](shop/shop.rgl). The [element inspector](docs/actions.md#element-inspector) can identify a control's translation key and running method.
2. Express a business rule once. In the native runtime, the UI, HTTP and MCP invoke the same registered handler. Keep public action names, schemas, errors and retry behavior compatible unless the change explicitly requires a new contract. Use short, descriptive names such as `basket.add` and `order.place`.
3. Put application decisions in `.rgl`. Put privileged I/O in narrow, registered host operations. The C++ server is the primary runtime and runs without Node.js. The Worker has its own documented surface. Add a shared [conformance case](conformance/) when changing language semantics and run it against both interpreters.

## Keep permissions and data boundaries intact

- Treat AI-generated WA as project source requiring review. The runtime exposes registered host functions and enforces execution limits. A function with access to orders, files, shell profiles or email can still have real effects. Verify access and record ownership on the server for every transport.
- Keep secrets out of manifests served to clients, public assets, examples and logs. Preserve explicit public file mappings, path checks and the distinction between private responses and cacheable assets. Use synthetic data for tests.
- Preserve the shop's invariants when editing checkout. Prices come from the server in integer cents. Orders retain their line prices, and a retry with the same key returns the existing result. Check guest, customer and administrator paths when changing permissions.

## Make speed and editability measurable

- Send only the data the current page needs. Keep large or admin-only assets out of the public first load. Use existing components, translation keys and handlers before adding another abstraction.
- Measure a performance change on the same fixtures before and after. Report bytes, latency percentiles, concurrency and hardware. Distinguish stored users from active clients. For AI editing, record the task, accepted result, regressions and tokens per accepted change. [Reproducible benchmarks](docs/shop-scale.md)
- Keep optional integrations such as SOAP, media conversion, invoices and SMTP behind explicit operations. Avoid pulling integration dependencies into the core language for an individual shop feature.

## Verify the affected path

| Change | Useful check |
| --- | --- |
| Native runtime, storage or action | `make -j2 test` and exercise the affected entry point. For shared actions, verify equivalent inputs, permissions and results over the relevant transports. |
| Parser, VM or language behavior | `make conformance` runs the same fixtures on the native and JavaScript interpreters. |
| Worker, shared UI or source packaging | With Node.js 24+ and dependencies installed, run `npm test`. Smoke-test relevant browser flows in both languages when visible behavior changes. |
| Public contract, guide or release asset | Update the English default and German counterpart, check links and examples, and follow the [asset version rules](docs/operations.md#http-caching-and-updates) for changed browser assets. |

Describe what changed, what you verified and any remaining limits. Report suspected security issues through the [security policy](SECURITY.md).
