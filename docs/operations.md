# Operate the native shop

**English** · [Deutsch](operations.de.md) · [All guides](README.md)

<a name="nativen-shop-betreiben"></a>

The tested build uses Debian 13, C++20 and OpenSSL 3.5 or later with X25519MLKEM768. The release archive contains the shop, browser files, interpreter and systemd service unit. Install the shared system libraries, FFmpeg and any optional media tools from the distribution.

```sh
sudo apt-get update
sudo apt-get install g++ make pkg-config libboost-dev nlohmann-json3-dev libsqlite3-dev libarchive-dev zlib1g-dev libbrotli-dev libcurl4-openssl-dev libxml2-dev libssl-dev libargon2-dev libcairo2-dev libfido2-dev openssl imagemagick ffmpeg curl wget fonts-dejavu-core poppler-utils python3
make -j2
make test
```

<a name="lokalen-shop-starten"></a>

## Start a local shop

```sh
private=$(mktemp -d)
./build/rgl keys init "$private/keys"
export RGL_KEY_DIR="$private/keys"
./build/rgl serve shop/app.json --data "$private/data" --port 8080
```

Open `http://127.0.0.1:8080/en` for the shop and `/en/components` for the component gallery. German is available at `/de` and `/de/komponenten`. Use private directories on persistent storage for a long-running installation. Register a native customer account first. An operator can grant the role to an existing account with `rgl grant-admin shop/app.json --data /uploads/private EMAIL`, using the same private configuration as the service. The native SQLite shop and a Worker using D1 are separate installations.

<a name="linux-dienst-und-private-konfiguration"></a>

## Run the Linux service and configure secrets

The unit in `deploy/riegelwerk.service` runs as the `riegelwerk` system user. Create that account without a login shell, install the package as root under `/opt/riegelwerk` and create `/uploads/private` with mode 0700 owned by the service user. The project files belong to root. Prepare `/opt/riegelwerk/private` for key provisioning. The service account must own the active key directory and configuration file. Restrict other users' access to them.

```sh
sudo -u riegelwerk /opt/riegelwerk/build/rgl keys init /opt/riegelwerk/private/keys
sudo -u riegelwerk /opt/riegelwerk/build/rgl config init /opt/riegelwerk/private/settings.json
```

Initialization generates a random 256-bit `appSecret`. Complete the private JSON configuration before starting the service. The unit points `RGL_CONFIG` at this file. When running manually, you can pass `--config FILE`.

| Field | Purpose |
| --- | --- |
| `database.driver`, `database.directory` | SQLite driver and directory for the database, write-ahead log, file storage and error log |
| `publicOrigin` | Exact public HTTPS origin, including a nonstandard port. Used for host validation, MCP and passkeys. |
| `keyDirectory` | Key directory, backed up separately and mounted read-only |
| `appSecret` | Keys the HMAC index for session tokens. Replacing it signs out existing sessions. |
| `services` | Named external APIs with a `base` URL and optional fixed `headers`, including credentials |
| `smtp` | Set to `null` to disable mail. Accepts `url`, `from`, `username`, `password` and an optional `caFile`. |
| `stripe` | `null` for demo orders. For card payments set `mode`, `secretKey` and `webhookSecret`. [Configure and test Stripe](payments.md) |
| `invoice` | `issuer`, `address` and `taxId`. The order captures the amount in the order currency, seller details and line items. |

```json
{"url":"smtps://smtp.example.org:465","from":"shop@example.org","username":"shop","password":"<SMTP-Secret>"}
```

Install the certificate chain and the private TLS key as `private/chain.pem` and `private/server.key`. Install the unit, then run `systemctl daemon-reload` and `systemctl enable --now riegelwerk`. HTTPS and WSS share port 8443. By default, network clients must support TLS 1.3 and the hybrid group X25519MLKEM768. To admit clients without post-quantum support, start the server with `--tls-key-exchange preferred` or set `RGL_TLS_KEY_EXCHANGE=preferred`. Capable clients still negotiate X25519MLKEM768. [Post-quantum policy](post-quantum.md) Server authentication also depends on the certificate.

A native listener outside loopback, including one serving your own RGL application, requires TLS and the Linux filesystem sandbox. A sandboxed process must run as a non-root user and requires Landlock ABI 3 or later. Upstream Linux introduced ABI 3 in 6.2. The running kernel must expose that ABI. The project root is read-only and must be outside `/tmp` and `/uploads`. Select a data subdirectory under one of those two roots with `--data` or `database.directory`. The systemd unit grants write access to `/uploads` and provides a private `/tmp`. The sandbox also allows the required system libraries, fonts, CA and DNS data, programs and devices. The unit adds a read-only system, private devices and an empty Linux capability set. [Landlock ABI versions](https://man7.org/linux/man-pages/man7/landlock.7.html#VERSIONS)

Only the exact URL mappings in `publicFiles` serve project files. Adding a document to an asset directory alone does not publish it. Uploaded images need a registered upload URL. Invoices, logs and recordings stay outside the public mapping. The server opens each path component without following symbolic links and serves regular files with a single hard link.

<a name="daten-konten-und-fehler"></a>

### Outgoing network allowlist

The sandbox also limits TCP on Linux 6.7 or later (Landlock ABI 4). The server may bind only its listener port. It may connect only to the ports that its configuration needs: 443 for Stripe and HTTPS services, the port in `smtp.url`, the ports of configured services and port 53 for DNS over TCP. Child programs such as `curl`, `wget`, FFmpeg and ImageMagick inherit these limits. The server logs the result at startup, for example `Network sandbox: TCP bind 8443, connect 53, 443, 465`. On older kernels it starts with a warning. With `--sandbox-network required` or `RGL_SANDBOX_NETWORK=required` it refuses to start instead.

Ports do not name hosts. To allow only specific hosts, run an egress proxy and set `RGL_EGRESS_PROXY=http://127.0.0.1:3128`. Stripe, service and SMTP connections, as well as `curl` and `wget` profiles, then open a CONNECT tunnel through the proxy. TLS stays end to end, including the post-quantum key exchange. Loopback services stay direct. The sandbox then allows only the proxy port, loopback service ports and DNS. [`deploy/egress/squid.conf`](../deploy/egress/squid.conf) lists the allowed hosts. [`deploy/egress/riegelwerk-egress.nft`](../deploy/egress/riegelwerk-egress.nft) lets the `riegelwerk` user reach only loopback and DNS, even if the process is compromised.

## Data, accounts and errors

- The native runtime uses authenticated encryption for contacts, order details, configured sensitive fields, recording data, and the payloads and results of new jobs. OpenSSL encapsulates a key with ML-KEM-768. HKDF-SHA-384 derives the AES-256-GCM key. Authenticated context binds the ciphertext to its intended use. Email search indexes use HMAC. Order status, timestamps, record IDs and sizes remain metadata.
- Passwords use Argon2id with a fresh 16-byte salt per password, 64 MiB of memory, three passes and four lanes. Sign-in allows 80 attempts per source address in five minutes. Only wrong passwords count against an account: ten per account and source address, and 200 per account from all sources. A successful sign-in costs nothing, so one attacker cannot lock out the owner. The application secret serves a separate purpose. For passkeys, libfido2 checks the RP ID, signed challenge and user verification, among other fields. The TLS certificate and configured `publicOrigin` must match the shop domain. Customers re-enter their password to add a passkey. They can enroll a second one before losing a device. This version has no automated account recovery or email ownership verification flow.
- Back up the database and complete key directory separately. Losing a key makes its ciphertext unreadable. Run `rgl keys rotate DIRECTORY` and restart to use the new key for new writes. Retain the old keys to read existing records. Rotation does not automatically re-encrypt Worker data, old plaintext backups or existing generic collections. Before upgrading an existing generic installation, complete pending legacy jobs and arrange the data migration.
- Errors receive a stable public code and a random reference number. The private JSON Lines file `error.log` uses mode 0600 and rotates to `error.log.1` at 4 MiB. The browser displays a friendly English or German toast. The server logs transport, time, error code, HTTP status and reference. Passwords, HTTP headers, form contents and media are excluded from the error log.
- The service can regenerate an invoice from the saved order snapshot. The SMTP job uses TLS with certificate verification, a fixed sender and the customer's stored address. It has a deduplication key and a stable Message-ID. Disconnecting after the mail server accepts a message can still result in duplicate delivery. The shop creates demo orders by default. For one-time EUR or USD payments, configure [Stripe Checkout](payments.md). The shop issues invoices for a Stripe order after payment confirmation.
- Each signed-in customer can store up to eight private recordings. The browser displays the camera preview and microphone level after the user grants permission. Recording, stopping and deleting each require an explicit action. The browser uploads chunks as it records. FFmpeg reads a pipe and outputs MP4/H.264 or MP3. Limits are 60 seconds per recording, 12 MiB of input and two concurrent conversions. Downloads check ownership.
- `shop/assets.json` sets the asset version. Increment it for a release and restart the native process or rebuild the Worker. The HTML entry point and module base move together, for example to `/v/15/ui/app.js?v=15`. Relative imports also receive new cache keys.

<a name="http-cache-und-aktualisierung"></a>

### Hosted shop accounts

The demo uses shop email and password accounts. To use the same mode on a portable Worker, apply migration `0007_shop_passwords.sql`, set `RGL_SHOP_AUTH=password`, and configure `RGL_PUBLIC_ORIGIN` to the shop’s canonical HTTPS origin. Provide `RGL_PROFILE_KEY` as a secret containing 32 random bytes in unpadded base64url. Preserve this key in backups. It protects stored email addresses and their lookup index. Each password has a random salt and a scrypt verifier with N=32768, r=8 and p=3.

Registration, sign-in, sign-out and password recovery use JSON POST requests under `/api/v1/actions/`. Credentials use a secure, HTTP-only host cookie. A password change ends all sessions. The shop displays a one-time recovery code after registration and recovery. A signed-in customer can replace it under **My account** after confirming their current password and any enrolled passkey. For optional email recovery, set server secrets `RGL_RESEND_API_KEY` and `RGL_MAIL_FROM` to the transactional mail key and a verified sender. Recovery links expire after one hour.

To provision an administrator, pin their trusted subject ID and normalized address in the secret `RGL_ADMIN_BOOTSTRAP` as a JSON object with fields `account`, `email` and `hash`. Set `SHOP_ADMIN_EMAIL` to that same address. The hash format is `scrypt$32768$8$3$SALT$DIGEST`, using a random 16-byte salt and a 32-byte digest, both unpadded base64url. A former platform account keeps its existing passkeys and records when the subject matches. Every administrative session requires its own passkey verification. To bind the first key for a fresh admin, the trusted hosting identity must confirm the same subject and email. Public registration cannot claim the reserved address.

### Product images and optional browser preferences

The native shop decodes each uploaded PNG, JPEG or WebP before publishing a new static image. It corrects camera orientation, scales down while preserving the aspect ratio and removes source metadata. The private configuration key `imageNormalization` accepts `{"format":"webp","maxEdge":1600,"quality":82}` (defaults). Choose `webp` or `png`, an edge of 1–2048 pixels and WebP quality of 1–100. The shop accepts files up to 2 MiB. ImageMagick runs under `/usr/bin/prlimit` (util-linux), with at most two image processes, a ten-second CPU limit per process and bounded memory and output. A failed conversion publishes nothing. On the Worker, set `RGL_IMAGE_NORMALIZATION` to the same JSON object to override the defaults. The Worker accepts static raster data up to four megapixels and publishes newly encoded pixels.

Visitors can shop with the necessary session alone. The Cookie preferences page lets them permit or revoke remembering language and appearance. The choice cookie lasts 180 days. Language uses a first-party cookie after opt-in. The theme uses local storage after opt-in. Revoking clears the optional language cookie and saved theme. The current tab uses session storage to finish passkey sign-in and resume requested catalog exports. The shop loads no analytics or marketing scripts. The merchant’s privacy notice also needs to describe its hosting and payment providers.

### HTTP caching and updates

At startup, the native process reads assets from the explicit `publicFiles` list. Its cache holds up to 16 MiB including compressed representations. Individual files up to 1 MiB are eligible. Larger files use a bounded reader with byte ranges. For JavaScript, CSS, SVG and the public UI configuration, the server prepares Brotli and gzip representations once at startup. It respects `Accept-Encoding` weights and sets `Vary`.

A versioned asset can stay in the browser cache for one year. Unversioned file URLs require revalidation. Each in-memory representation has a distinct strong ETag. A matching `If-None-Match` returns 304 with no body. A matching strong `If-Range` allows a partial transfer of the same representation. Every request for a private recording checks authorization.

The public UI file contains translations, routes, prepared views and design defaults. Its URL includes a SHA-256 digest of its contents. When an edit to `shop/messages.json` or a RGL view changes the output, the next native restart or Worker build produces a new URL. For JavaScript, CSS, image or font changes, increment the version in `shop/assets.json`. Shop HTML, carts, saved design settings, invoices and accounts use `private, no-store`. Price and design edits propagate through the existing update channel after commit.

A connection can serve up to 64 consecutive HTTP requests. An idle keep-alive closes after one second. Reading an active request and sending its response each have a ten-second deadline. [Benchmark method and results](performance.md)

[WebAuthn](https://www.w3.org/TR/webauthn-3/) · [ML-KEM / FIPS 203](https://csrc.nist.gov/pubs/fips/203/final) · [Argon2 / RFC 9106](https://www.rfc-editor.org/rfc/rfc9106) · [Linux Landlock](https://docs.kernel.org/userspace-api/landlock.html)

<a name="pdf-und-smtp-im-eigenen-rgl-programm"></a>

## Use PDF and SMTP in your own RGL program

`pdf.invoice(path, invoice)` writes a PDF to private file storage. Supply `number`, `date`, `order`, `name`, `street`, `postal`, `city`, `country`, `items` and `total`. Each line contains `name`, `qty` and a unit `price` in cents. The issuer comes from private configuration. The function calculates the total in cents and rejects a supplied total that differs.

`mail.send("office", subject, text)` sends a plain-text message. The operator maps the alias to a fixed address in `smtp.recipients`. The separate customer invoice action attaches the PDF and sends it to the address stored on the account. Registered RGL jobs can run SMTP actions with external side effects.

<a name="gastdaten-live-verbindungen-und-lokale-identität"></a>

## HTTP front door and remote code execution

Recent critical web flaws fall into three classes: request data that a framework turns into code (React2Shell, CVE-2025-55182), request data that reaches a shell or CGI command line (php-cgi argument injection, TinyWeb CVE-2026-27613), and memory bugs in protocol parsers (mod_http2 and NGINX in 2026). The native server is built to avoid each class, and the tests check it:

- **No code from requests.** RGL sources are compiled from files at start-up only. The language server reads standard input of a local process and is not reachable over HTTP. Request bodies are parsed as JSON with a nesting limit of 48 and stay data: keys such as `__proto__`, `constructor` or `then` have no meaning.
- **No shell.** External programs (ImageMagick, FFmpeg, curl, wget, configured shell profiles) start with `posix_spawn`, an absolute path and a fixed argument list. User data goes through standard input or after `--`. Image input formats come from magic bytes, never from a file name, and each converter runs under CPU, memory, file size and descriptor limits.
- **HTTP/1.1 only, small limits.** There is no HTTP/2 or HTTP/3 stack to attack. Headers are limited to 16 KiB, bodies to 2 MiB, and a request must arrive within ten seconds. Requests with both `Content-Length` and `Transfer-Encoding`, duplicate or signed lengths, unknown transfer codings, folded headers or oversized chunk sizes are rejected or close the connection, so a proxy in front cannot be tricked into request smuggling.
- **Files.** Static and media paths are opened segment by segment with `openat(O_NOFOLLOW)`; dot segments, hidden files, symbolic links and hard-linked files are refused.
- **Containment.** Optional Landlock rules restrict the files and outgoing ports of the process ([outgoing network allowlist](#outgoing-network-allowlist)), so a flaw in a dependency still cannot read other files or open arbitrary connections.

`native/test_http_hardening.py` sends smuggling, path traversal, malformed and prototype-pollution probes on every `make test`. `native/fuzz_http.py [seconds]` mutates real requests against a running server; with `RGL_BIN` it runs an AddressSanitizer build.

## Guest data, live connections and local identity

The native server accepts JSON nested up to 48 objects or arrays deep. Worker action messages are limited to 65,536 UTF-8 bytes. Native TLS handshakes, HTTP and WebSockets share five active slots per direct client IP. During a burst, up to six additional sockets from the same IP may wait up to two seconds for a slot before the handshake. Under sustained overload, HTTP returns 429 and TLS closes before the handshake. Native live connections use up to eight of the 32 request slots and up to four per source address. The Worker hub allows 256 connections in total and twelve per source. Both runtimes close idle live connections after two minutes. The native server uses the direct peer address and the Worker uses the trusted Cloudflare ingress. Customers behind a shared proxy may share a quota.

Reading a public catalog creates no guest database row. A native guest credential for read access lasts one hour. The first cart change or start of sign-in creates a persisted session valid for seven days. Startup and a five-minute cleanup remove expired guest sessions with their carts, retry keys and events. Each source can create 60 persisted guest sessions per five minutes, with a global cap of 10,000 concurrent sessions. A guest can store 512 distinct cart-addition keys. The event feed has limited history, and order records remain accessible separately.

Apply D1 migration `0002_guest_carts.sql` before upgrading the Worker. Existing guest carts receive 30 days from migration. A guest cart then expires 30 days after its last change. Existing customer carts and orders are preserved. Cleanup runs on guest mutations and the configured cron trigger. The caps are 128 active guest carts per source and 10,000 in total.

When using `RGL_DEV_EMAIL`, first open the homepage on the exact configured loopback host and port. The local adapter issues an HttpOnly cookie for that process. Mutations and WebSocket connections require this cookie. Reload the page after a restart.

<a name="rechnungsversand-und-passkeys"></a>

## Invoice delivery and passkeys

Customers can download their PDF after a demo order or a confirmed Stripe payment. To enable SMTP delivery, the operator must first verify ownership of the registered email address outside the shop and then run the following local command. This applies to existing accounts as well. Use the same key directory and private configuration as the running shop.

~~~sh
rgl confirm-mailbox shop/app.json --data /path/to/shop-data customer@example.org
~~~

The service checks mailbox confirmation on request and again at delivery. Each invoice creates one delivery job, and repeated requests return that job. Every five minutes, the limits are five new invoices per account and destination address, 15 per source and 40 overall. Up to 100 invoice jobs can be pending or running at once.

Enrolling the first passkey requires the account password. For subsequent passkeys, `passkey.enroll` first returns a ticket for an existing credential. After successful WebAuthn verification, the same session passes the single-use ticket in the `proof` field of `passkey.enroll`. The UI guides the customer through both steps.

<a name="medien-abrufen"></a>

### Retrieve media

The native server advertises `Accept-Ranges: bytes` for declared assets, published images and a customer's own recordings. A GET with `Range: bytes=0-1023`, `bytes=1024-` or `bytes=-1024` returns the requested segment with 206. An unsatisfiable range returns 416 and the total length. HEAD returns metadata without a body. For multiple ranges or an `If-Range` without a matching validator, GET returns the whole file. For private recordings, the server checks the session and owner before decrypting only the required blocks.
