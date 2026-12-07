# Native Riegelwerk server

**English** · [Deutsch](native.de.md) · [All guides](README.md)

<a name="nativer-riegelwerk-server"></a>

A single Linux process serves HTTP and WebSocket requests, interprets the RGL application and runs background jobs when they are due. The runtime uses C++20, Boost.Beast, SQLite, libcurl, libxml2 and libarchive. In the example storefront, browser-side JavaScript updates displayed prices after a change. To build and run the server, install a C++ compiler and the system dependencies in the operations guide.

<a name="bauen-und-ausführen"></a>

## Build and run

[Installation, native shop, TLS and systemd service](operations.md) · [Named actions, HTTP API and MCP](actions.md)

Run `./build/rgl serve examples/catalog/app.json --port 8080` to start the smaller standalone catalog example. The HTTP/1.1 server allows five active connections per direct client IP. The listener manages up to 128 sockets, including queued connections. A pool of 32 threads handles handshakes, active requests and WebSockets. An idle HTTP keep-alive occupies no worker thread. A WebSocket at `/live` or `/socket` uses one connection slot. Asset downloads and media range requests share the remaining slots. Live updates reach clients connected to the same process.

Run the shop's pricing rule from the command line, or call the catalog example's `quote` action over HTTP.

```sh
./build/rgl check shop/shop.rgl
./build/rgl run shop/shop.rgl CartPrice.total '[[{"price":3400,"qty":2}]]'
curl -s http://127.0.0.1:8080/api/action -H 'Content-Type: application/json' --data '{"name":"quote","input":{"id":"ripple","qty":2}}'
```

The CLI returns `6800` and the HTTP response is `{"result":6800}`. The price comes from the catalog. Browser actions accept a registered name and input data.

<a name="eine-anwendung-schreiben"></a>

## Write an application

The manifest registers source files, routes, actions, job handlers, accessible data collections and individual public assets under `publicFiles`. A route points to a RGL method with one request parameter. It contains `method`, `path`, `query` and the parsed JSON `body`. A trailing route parameter such as `/exports/:id` is available as `request.params.id`. An action receives `input`. A job method receives `payload` and `context`. Directory and source paths are relative to the manifest. See the [example manifest](../examples/catalog/app.json) and [catalog program](../examples/catalog/catalog.rgl).

~~~text
class Hello
  method page(request)
    http.setHeader("Content-Language", "en")
    return http.html("<h1>Hello from RGL</h1>")
  end
end
~~~

Save this as `hello.rgl` and register it with `{"sources":["hello.rgl"],"routes":{"GET /":"Hello.page"}}`.

| Area | Native operations |
| --- | --- |
| HTTP and live updates | `http.html`, `http.setHeader`, `http.setStatus`, `http.fail`, `live.emit` |
| Views and data | `view.read`, `html.escape`, `text.replace`, `money.euro`, `num.inRange`, `list.append`, `data.get`, `data.set`, `data.pair` |
| SQLite | `db.read`, `db.list`, `db.save`, `db.remove` for registered collections |
| File transfer | `upload.save()` accepts a raw image body or the multipart field `file`. Call `http.file(path, type)` after checking the role in RGL. |
| Files and media | `file.read` and `file.write` for text, `file.list`, `file.size`, `file.remove`, `image.resize` to convert PNG/JPEG/WebP to PNG, and `zip.create` |
| Integrations | `api.get`, `api.post`, `api.request`, `api.download`, `json.parse`, `json.stringify` and `soap.call` for SOAP 1.1/1.2 |
| Processes | `shell.run` for a fixed profile, `shell.curl` and `shell.wget` for registered services |
| Background jobs | `job.enqueue(name, payload, delaySeconds, key)`, `job.status(id)` |
| Authorization | `auth.admin()` checks the admin role verified for the current request |

The native manifest uses `services` for HTTP services and `shellProfiles` for fixed programs. Their configuration objects correspond to `RGL_SERVICES` and `RGL_SHELL_PROFILES` in the [integration reference](extensions.md). Keep credentials in private server configuration. With the separate public directory shown in the example, the manifest and `.rgl` source files stay outside the public asset mapping. The SQLite job queue supports up to three attempts, optional deduplication keys and resumption after a restart. For long-running or repeatable calls with external side effects, use an idempotency key at the provider.

<a name="administration-und-live-verhalten"></a>

## Administration and live updates

In the small catalog example, set `RGL_ADMIN_TOKEN` to a value of at least 32 characters. Clients performing admin actions supply the matching bearer token. The example checks the role before price changes, exports and job status queries. A price change is persisted and broadcast to all connected tabs in the same process. A newly connected client loads the current catalog. The database preserves state across restarts.

In the full shop the admin role belongs to a customer account. See the [operations guide](operations.md) for registration, role grants, configuration and data migration.
