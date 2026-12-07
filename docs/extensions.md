# Riegelwerk 0.2 integrations and background jobs

**English** · [Deutsch](extensions.de.md) · [All guides](README.md)

<a name="riegelwerk-02--integrationen-und-hintergrundjobs"></a>

<a name="externe-dienste"></a>

## External services

Name the application's services in the server configuration, `RGL_SERVICES`. For local development, set it to a JSON string in the environment. The Worker can store the same configuration as a secret. Keep credentials on the server.

```sh
export RGL_SERVICES='{"github":{"base":"https://api.github.com/repos/Maetti79/","methods":["GET"],"headers":{"User-Agent":"Riegelwerk-example","Accept":"application/vnd.github+json"}}}'
```

Save this example as `repo.rgl` and run `node scripts/rgl.mjs run repo.rgl Repository.stars '[]'`.

```text
class Repository
  method stars()
    let repo = api.get("github", "Riegelwerk")
    return repo.stargazers_count
  end
end
```

| Operation | Result |
| --- | --- |
| `api.get(service, path)` | Sends a GET request and parses the response as JSON |
| `api.post(service, path, value)` | Posts JSON and parses the JSON response |
| `api.request(service, path, method, value)` | Returns `status`, `ok`, `type` and `text`. The method defaults to GET. An optional value is sent as JSON. |
| `api.download(service, path, destination)` | Saves the response with its content type and returns the logical file path |
| `json.parse(text)`, `json.stringify(value, pretty)` | Converts between JSON text and data. `pretty` is optional. |
| `soap.call(service, path, namespace, operation, fields, action, version)` | Sends a SOAP envelope and returns validated response XML. A SOAP Fault raises an error. |
| `shell.curl(service, path)` | Fetches the response text with GET |
| `shell.wget(service, path, destination)` | Saves the response body to a file |
| `shell.run(profile, input)` | Runs a configured local program, writes input to stdin and returns stdout |
| `image.resize(source, dest, maxWidth, maxHeight)` | Writes a proportionally scaled PNG and returns `path`, `width` and `height` |
| `zip.create(destination, paths)` | Archives files and folders and returns `path`, `entries` and `bytes` |
| `job.enqueue(name, payload, delaySeconds, key)` | Persists a job and returns its ID. The delay and key are optional. |
| `job.status(id)` | Returns the state, attempt count and result or error. Unknown IDs return `null`. |

Paths are relative to the configured base URL. GET is allowed by default. Register other methods on the service before using them. The local test server accepts HTTP on loopback. Other services require HTTPS. Requests do not follow redirects. They have a 15-second deadline, a 2 MiB request body limit and an 8 MiB response body limit.

### SOAP

Register the service with POST enabled. Use objects for nested elements and lists for repeated elements in `fields`. SOAP 1.1 is the default. Pass `"1.2"` as the last argument to use SOAP 1.2. Take the operation name, namespace and action from the provider's contract.

```text
class Delivery
  method track(request)
    return soap.call("carrier", "tracking", "urn:delivery", "Track", request, "urn:delivery/Track", "1.2")
  end
end
```

<a name="ajax-im-browser"></a>

### AJAX in the browser

The browser module sends JSON to same-origin application paths. To call an external provider, have a server-side RGL action invoke a registered service. An optional `AbortSignal` cancels the browser's wait.

```js
import { ajaxClient } from "/framework/ajax.js";

const ajax = ajaxClient();
const revision = await ajax.get("/api/revision");
const response = await ajax.post("/api/action", { name: "state" });
```

<a name="shell-unter-node"></a>

### Shell profiles in the Node.js adapter

For local shell commands, make `curl` and GNU `wget` available on the search path. For services with configured headers, use `api.request` or `api.download`. The Worker implements `shell.curl` and `shell.wget` with Fetch. Local processes on this development path use the Node.js adapter. The [native C++ server](native.md) supports its own manifest-defined shell profiles.

```sh
export RGL_SHELL_PROFILES='{"wordCount":{"program":"/usr/bin/wc","args":["-w"]}}'
```

`shell.run("wordCount", "one two three")` starts the configured executable with its fixed arguments and sends the variable text over stdin. The limits are 15 seconds, 64 KiB of input and 1 MiB of process output. The configured path must match the installed executable.

<a name="bilder-und-archive"></a>

## Images and archives

~~~text
class Assets
  method package()
    image.resize("originals/lamp.webp", "preview/lamp.png", 640, 480)
    return zip.create("downloads/collection.zip", ["preview/", "catalog.json"])
  end
end
~~~

The runtime identifies JPEG, PNG and static WebP images by their contents. The output is a PNG that fits within the requested dimensions and preserves the aspect ratio. Smaller images keep their size. Each input image is limited to 4 megapixels and 8 MiB.

A folder path ends in `/`. ZIP creation includes subfolders, filenames and binary data at their specified relative paths. Overlapping inputs are included once and the destination file is skipped when repacking. Each archive can contain up to 256 entries and 8 MiB of input data in total. `file.list("preview/")` returns the files stored under that folder.

<a name="hintergrundjobs"></a>

## Background jobs

A job handler is a RGL method with `payload` and `context`. The context contains the stable job ID and current attempt number. Place the class in `shop/jobs.rgl` and register it in `shop/jobs.json`. The shop uses this entry for a catalog export.

```json
{"catalog.export":{"class":"CatalogExport","method":"run"}}
```

A RGL action can start the export with `job.enqueue("catalog.export", null, 0, request.key)`. Reusing the key for the same job name returns the same ID. Use a new key for a new export.

```sh
node scripts/rgl.mjs jobs enqueue catalog.export null 0 example-001
node scripts/rgl.mjs jobs run
node scripts/rgl.mjs jobs status JOB_ID
```

SQLite or D1 stores the states `queued`, `running`, `done` and `failed`. The queue allows up to three attempts with increasing delays. If a runner stops, another runner can claim the job after the lease expires. A late completion from an old attempt cannot overwrite the new result. External side effects can run more than once. Use the stable job ID as an idempotency key with the provider.

The local Node.js server polls the queue every two seconds. In the Worker, a shop action that enqueues a job or checks a pending job triggers processing. For delayed jobs and retries without incoming requests, configure the host to invoke the exported `scheduled` handler regularly, for example once a minute with a Cron Trigger. Each pass handles up to four due jobs. The private shop demo can start an immediate catalog export from its admin page.

In the admin area, choose **Export catalogue as ZIP** to download an archive containing `products.json`. The download route verifies the admin role and checks that the job has finished.
