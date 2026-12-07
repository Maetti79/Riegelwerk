# WebAssembler Worker reference

**English** · [Deutsch](reference.de.md) · [All guides](README.md)

<a name="webassembler-referenz-für-den-worker"></a>

For the standalone C++ server and its operations, see the [native server guide](native.md).

Write one statement per line and close each block with `end`. A `#` starts a comment. Expressions support numbers, strings, lists, booleans, `null`, parentheses, member access and the operators `+`, `-`, `*`, `/`, `==`, `!=`, `<`, `<=`, `>`, `>=`, `and`, `or` and `not`. Both `and` and `or` short-circuit. Each invocation gets an execution budget.

| Syntax | Meaning |
| --- | --- |
| `class Cart implements PricePolicy` | Declare a class with optional interface contracts |
| `interface PricePolicy` | Declare required methods and their parameter counts |
| `method total(items)` | Define an instance method |
| `new Cart()` | Create an instance and call `init` if defined |
| `set self.name = name` | Write a field on the current instance |
| `let sum = 0`, `set sum = sum + 1` | Define or update a local value |
| `if valid then … else … end` | Branch into two execution paths, with each part on its own line |
| `switch status`, `case "new"`, `default`, `end` | Choose a branch by value |
| `for each item in items` | Iterate through a list |
| `while count < 10` | Repeat while a condition holds |
| `return value` | End the method and return a value |

<a name="hostoperationen"></a>

## Host operations

The application registers namespaces when it creates a runtime. Business rules can call only the methods on the supplied objects. Separate host adapters handle SQL, files and browser events.

| Call | Effect |
| --- | --- |
| `db.read(collection, id)`, `db.list(collection)` | Read records in a declared collection |
| `db.save(collection, id, data)`, `db.remove(collection, id)` | Write or delete a record |
| `file.read(path)`, `file.size(path)`, `file.list()` | Read a logical file, its size or the available paths |
| `file.write(path, bytes, type)`, `file.remove(path)` | Write or delete a file in the bound storage |
| `form.check(schema, input)` | Validate fields on the server |
| `upload.save(file)` | Verify image content and size before saving the upload |
| `auth.admin()` | Require the configured administrator to continue |
| `http.header(name)`, `http.setHeader(name, value)` | Read a request header or set a response header |
| `http.setStatus(code)`, `http.redirect(path, code)` | Set the status or issue a same-origin redirect |
| `ui.text(target, value)`, `ui.visible(target, value)` | Update a bound element |
| `ui.open(target)`, `ui.close()`, `ui.go(path)` | Open or close a registered window, or navigate to a known route |

<a name="ansichten-und-css"></a>

## Views and CSS

The view runtime generates HTML using `ui.stack`, `ui.panel`, `ui.title`, `ui.headline`, `ui.label`, `ui.paragraph`, `ui.link` and `ui.disclosure`. It escapes application data when rendering. See `shop/views.rgl` for complete examples. The UI and CSS use the same component names, including `panel`, `stack`, `field`, `button`, `window`, `menu` and `spinner`. Default colors and spacing live in `shop/design.json`. Use `icon(name)` for SVG icons or `glyph.add`, `glyph.close`, `glyph.more`, `glyph.check` and `glyph.minus` for text symbols.

The server and client resolve routes from the same catalog. For example, `router.link("product", "en", {id:"arc"})` produces `/en/object/arc`. `router.match` returns the route, language and parameters. A route can specify its page header mode and HTTP response headers. The first request returns HTML, CSS and the client runtime. Navigation, browser history and language switching all use real URLs.

<a name="live-verbindung"></a>

## Live connections

`/live` accepts typed JSON messages. `POST /api/action` provides the same business actions as an HTTP fallback. The client runs registered commands only. Each action carries a sequence number to match its response. Checkout also uses a request key checked against persistent storage.

```json
{"type":"action","seq":1,"name":"cart","input":{"id":"ripple","qty":2}}
```

A product detail view can subscribe to a field. Each connection receives the current value followed by any changes. After reconnecting, the client registers its subscription again. A Worker instance immediately notifies its connected clients of a change. Other instances reconcile with the database revision on the next synchronization tick. Visible tabs check every six seconds.

~~~json
{"type":"watch","field":{"model":"product","id":"ripple","field":"price","target":"product.price","lang":"en"}}
~~~

Application actions and subscribable fields must be registered. A new business operation needs a reference entry, a server handler and any required translations. The server enforces order ownership and admin access.

<a name="integrationen-und-jobs"></a>

## Integrations and jobs

The [integration reference](extensions.md) covers external APIs, SOAP, JSON, AJAX, shell profiles, background jobs, image processing and ZIP archives.
