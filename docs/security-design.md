# Secure by design: security analysis

**English** · [Deutsch](security-design.de.md) · [All guides](README.md)

As of December 2026, native server (`build/rgl`) with the shop. Each point names the code or the test that checks it. Open items are at the end.

## Principles

- **Small attack surface.** One C++20 binary without Node.js, PHP or a template engine that executes code. HTTP/1.1 over Boost.Beast, SQLite, OpenSSL 3.5.
- **One rule, one place.** UI, HTTP API and MCP call the same registered actions. Access (`guest`, `customer`, `admin`) is declared in [`shop/operations.json`](../shop/operations.json) and checked on the server for every call ([`native/actions.cpp`](../native/actions.cpp)).
- **Secure defaults.** Post-quantum key exchange is required, fields are encrypted, errors reveal no internals, external programs run without a shell. Loosening any of this takes explicit configuration.
- **Verifiable.** Every claim below has an automated test in `make test` or in CI.

## Layers and trust boundaries

```mermaid
flowchart TB
  subgraph Clients["1 · Clients — untrusted"]
    direction LR
    FE["<b>Frontend</b><br/>browser: storefront and back office<br/>CSP with script nonce, escaped output"]
    AG["<b>AI agents and scripts</b><br/>MCP and HTTP clients"]
  end

  subgraph Process["rgl process — Landlock file and network sandbox · systemd: own user, no capabilities"]
    subgraph Web["2 · Web server — HTTP/1.1, no HTTP/2"]
      direction LR
      TLS["<b>TLS 1.3 · X25519MLKEM768</b><br/>16 KiB headers · 2 MiB bodies · 10 s<br/>connection limits per address"]
      FILESRV["<b>File server</b><br/>explicit public list, read only<br/>openat O_NOFOLLOW per segment"]
    end
    subgraph Gateway["3 · Riegelwerk action gateway — one registry: operations.json"]
      direction LR
      API["<b>Actions API</b><br/>/api/v1/actions · WebSocket"]
      MCP["<b>MCP</b><br/>/mcp · JSON-RPC tools"]
    end
    CHECK["<b>One check for every call</b><br/>session cookie or rgl_ API key<br/>access · scope · step-up · input schema<br/>Origin check · rate limits · audit log"]
    subgraph Backend["4 · Backend"]
      direction LR
      RGL["<b>RGL business rules</b><br/>VM limits<br/>registered host functions only"]
      HOST["<b>Host operations · C++</b><br/>transactions · outbox · jobs"]
      VAULT["<b>Vault</b><br/>ML-KEM-768 · HKDF-SHA384<br/>AES-256-GCM per field<br/>HMAC blind indexes"]
    end
  end

  subgraph Data["5 · Data — data directory, owner only"]
    direction LR
    DB[("<b>Database</b><br/>SQLite WAL · synchronous FULL<br/>prepared statements only<br/>encrypted fields and download chunks")]
    STORE[("<b>Files</b><br/>product images · public assets<br/>error log without payloads")]
    KEYS[("<b>Keys</b><br/>directory 0700 · files 0600")]
  end

  subgraph Outbound["6 · Outbound — port allowlist or egress proxy"]
    direction LR
    EXT["<b>Services</b><br/>Stripe · SMTP<br/>TLS 1.3, hybrid key exchange"]
    TOOLS["<b>Converters</b><br/>ImageMagick · FFmpeg<br/>posix_spawn, fixed arguments, prlimit"]
  end

  FE -- "HTTPS · WSS" --> TLS
  AG -- "HTTPS · Bearer rgl_ key" --> TLS
  FE -- "assets" --> FILESRV
  TLS --> API
  TLS --> MCP
  API --> CHECK
  MCP --> CHECK
  CHECK --> RGL
  RGL --> HOST
  HOST --> VAULT
  VAULT --> DB
  VAULT -. "key files" .-> KEYS
  HOST --> STORE
  FILESRV -. "read only" .-> STORE
  HOST -- "TLS · stdin" --> Outbound

  classDef untrusted fill:#fdecea,stroke:#c0392b,color:#1b1b1b
  classDef edge fill:#fff4e0,stroke:#d68910,color:#1b1b1b
  classDef gate fill:#e8f1fd,stroke:#2e6fd8,color:#1b1b1b
  classDef core fill:#eaf7ee,stroke:#1e8449,color:#1b1b1b
  classDef data fill:#f2f2f2,stroke:#555,color:#1b1b1b
  class FE,AG untrusted
  class TLS,FILESRV,TOOLS,EXT edge
  class API,MCP,CHECK gate
  class RGL,HOST,VAULT core
  class DB,STORE,KEYS data
  style Clients fill:#fffafa,stroke:#c0392b
  style Process fill:#fcfcfc,stroke:#333,stroke-width:2px
  style Web fill:#fffdf7,stroke:#d68910
  style Gateway fill:#f7fbff,stroke:#2e6fd8
  style Backend fill:#f7fdf9,stroke:#1e8449
  style Data fill:#fafafa,stroke:#555
  style Outbound fill:#fffdf7,stroke:#d68910
```

[Diagram as image](img/security-layers.en.png)

Every request crosses the layers from top to bottom, and no layer can be skipped:

- **1 · Clients** are untrusted, the browser frontend as much as an AI agent. Neither holds secrets of the shop; an agent carries an `rgl_` API key with a narrow scope.
- **2 · Web server.** TLS 1.3 with hybrid post-quantum key exchange ends at the process. Size and time limits apply before any parsing. The file server only serves files on the explicit public list from [`shop/app.json`](../shop/app.json), read only, with no symlinks and no path out of the asset directory.
- **3 · Action gateway.** Actions API and MCP are two doors into the same registry, [`shop/operations.json`](../shop/operations.json). Both pass the same check: identity, access, scope, step-up, input schema, Origin, rate limit, audit. MCP has no extra rights.
- **4 · Backend.** RGL rules run in a VM with limits and reach the outside only through registered host functions. Writes run in transactions; mail and jobs go through the outbox. Personal fields pass the vault before they are stored.
- **5 · Data.** Only the `rgl` process reads the data directory. The database holds encrypted fields and blind indexes, never plain contact data; key files lie apart from it with mode 0600. The web server reaches nothing here except the public assets.
- **6 · Outbound.** The process may only connect to allowed ports or the egress proxy (Landlock network ABI 4). Converters start without a shell, with fixed arguments and resource limits, and receive their input on stdin.

The bold frame is the operating-system boundary: Landlock restricts file and network access for the whole process, and systemd runs it as its own user without capabilities. An error in one layer therefore stays inside that frame.

## Encryption

**Transport**
- TLS 1.3 only; key exchange uses `X25519MLKEM768` (hybrid: classical + ML-KEM-768). The listener defaults to `required`, so there is no downgrade to classical-only groups. `preferred` admits old clients explicitly ([`native/tls_policy.cpp`](../native/tls_policy.cpp), [Post-quantum cryptography](post-quantum.md)).
- 0-RTT is disabled (no replay of early data). Outgoing connections (Stripe, SMTP, APIs) also prefer the hybrid key exchange.
- HSTS for one year.
- Tests: `native/test_tls.py`, `test_storefront.py` (`test_https_hybrid_wss_and_no_downgrade`).

**Data at rest (vault)**
- Every confidential field (contact, addresses, order details, contact messages, outbox, order history, download files) is encrypted **individually**: a fresh ML-KEM-768 encapsulation → HKDF-SHA384 → AES-256-GCM with a random 96-bit IV ([`native/vault.cpp`](../native/vault.cpp)).
- The associated data binds the ciphertext to the key id and its context (for example `formwerk/order/<id>/detail/v1`), so a ciphertext cannot be copied into another record.
- Key rotation by key id; old keys stay readable for decryption. Key files are mode 0600, the directory 0700.
- Searchable fields (email, rate limits) use HMAC-SHA256 blind indexes with a separate key. The database holds no plain-text email address.
- Test: `test_email.py` checks that tokens, email addresses and message text do not appear in plain text in the SQLite file.

**Passwords, sessions, tokens**
- Argon2id (t=3, m=64 MiB, p=4), hashed outside the write lock.
- Session cookie `HttpOnly; SameSite=Lax; Secure` (over HTTPS), stored in the database only as an HMAC with `appSecret`. A database leak yields no usable sessions.
- Reset and confirmation tokens: 256 bits, stored as a hash, single use, valid for 60 minutes and 48 hours, carried in the URL fragment (never in server logs or referrers). The delivered copy in the outbox drops the link.
- Passkeys (WebAuthn) with challenges bound to the session.

**What is post-quantum and what is not**
- Key exchange (TLS) and vault encapsulation: ML-KEM-768. AES-256 and HMAC-SHA256 are considered sufficient against quantum computers too.
- **Not** post-quantum: TLS certificate signatures (the CA's ECDSA/RSA), WebAuthn signatures, Stripe. These authenticate at connection time; they do not enable "record now, decrypt later".

## Remote code execution: React2Shell and related classes

The severe web flaws of 2025/2026 follow three patterns. For each:

**1. Request data becomes code (React2Shell, CVE-2025-55182; prototype pollution; unsafe deserialization)**
- There is no path from a request to code. RGL sources are compiled from files at start-up only ([`native/app.cpp`](../native/app.cpp)); the language server runs only locally over standard input.
- Request bodies are JSON with at most 48 levels ([`native/input_json.hpp`](../native/input_json.hpp)). There are no object models with behaviour, no prototypes, no reference resolution (`$1:…`). `__proto__`, `constructor` and `then` are ordinary strings.
- Action names resolve against the fixed list in `operations.json`; nothing is loaded dynamically.
- The RGL VM has execution limits (10,000 steps, call depth 100, 30 s) and sees only registered host functions ([`native/vm.cpp`](../native/vm.cpp)).
- Test: `test_http_hardening.py` (`test_json_bodies_are_data_not_code`).

**2. Request data reaches a shell or CGI (php-cgi argument injection, TinyWeb CVE-2026-27613, ImageTragick)**
- No shell, no CGI. External programs start with `posix_spawn`, an absolute path and a fixed argument list ([`native/integrations.cpp`](../native/integrations.cpp)).
- User data goes through standard input; URLs follow `--`. No argument begins with user input.
- ImageMagick: input format from magic bytes (PNG/JPEG/WebP), fixed output; `prlimit` caps memory (512 MiB), CPU (10 s), file size and descriptors; at most two converters at once.
- FFmpeg: `-protocol_whitelist pipe`, so media files cannot open network or file protocols.
- XML (SOAP): `XML_PARSE_NONET`, no external entities.
- Mail: subjects without line breaks, templates with allowed placeholders only, headers RFC 2047 encoded. No header injection.

**3. Memory bugs in protocol parsers (Apache mod_http2, NGINX 2026)**
- No HTTP/2 or HTTP/3 stack. HTTP/1.1 parser with a 16 KiB header limit, 2 MiB body, 10 s per request, connection and request limits per IP ([`native/http.cpp`](../native/http.cpp), [`native/http_admission.hpp`](../native/http_admission.hpp)).
- Request smuggling: requests with both `Content-Length` and `Transfer-Encoding`, duplicate lengths, unknown codings, folded headers or chunk overflows are rejected or close the connection.
- Test: `test_http_hardening.py` with a control (two honest pipelined requests must get two answers).
- Fuzzing: `native/fuzz_http.py` mutates real requests. 96,692 inputs on the release build and 175,862 on an AddressSanitizer/UBSan build, no finding (halt on first error).

**Other exploit classes**
- **Path traversal:** files are opened segment by segment with `openat(O_NOFOLLOW)`; `.`/`..`, hidden files, symbolic links and hard links are refused ([`native/files.cpp`](../native/files.cpp)). Public files only from an explicit list in `shop/app.json`.
- **SQL injection:** prepared statements with parameters only ([`native/sql.hpp`](../native/sql.hpp)).
- **XSS:** CSP `default-src 'self'` with a script nonce, `base-uri 'none'`, `frame-ancestors 'none'`, `form-action 'self'`; `X-Content-Type-Options: nosniff`; the UI escapes all data. Emails are plain text.
- **CSRF:** origin check on every POST, `SameSite=Lax`, account actions over HTTP only, never over WebSocket.
- **SSRF:** outgoing targets only from configured service endpoints and methods; optional egress proxy with an allowlist.
- **Payment fraud:** prices only from the server in cents; Stripe webhooks with HMAC-SHA256, a five-minute window, and checks of amount, currency, session and attempt id. Refunds with an idempotency key, never paid twice. Cancelling expires open Checkout Sessions.
- **Brute force and enumeration:** failed sign-ins counted per source (10) and per account (200); sign-in checks a dummy hash for unknown addresses; reset answers the same for unknown addresses; contact form and guest sessions are throttled.
- **Mail abuse:** order emails only to confirmed mailboxes. Registering someone else's address does not let you send them shop mail.
- **Confirmation and API keys:** refunds, cancellations, vouchers, merchant details and key management need a password or passkey proof from the last 10 minutes in a session. Automation uses API keys with scopes, expiry, revocation, a rate limit and an audit log instead of session tokens ([API keys](management.md#api-keys-for-agents-and-scripts)).
- **Permissions:** the role matrix runs every action as guest, customer and admin over HTTP, MCP and storefront ([`native/test_role_matrix.py`](../native/test_role_matrix.py), 219 cases per transport).

## Error handling

- Every exception is translated centrally in `App::failure` ([`native/errors.cpp`](../native/errors.cpp)). Clients receive only a known code (`busy`, `field.email`, `paymentPending` …), the HTTP status and a random reference. Unknown errors become `internal`, `missing`, `adminOnly`, `login` or `form`.
- No stack traces, paths, SQL messages, Stripe or SMTP replies, or decoder output in responses. Stripe responses and Checkout URLs stay private.
- The error log holds time, reference, channel, status and code, no payloads or personal data. It rotates at 4 MiB.
- Transactions: every write runs in `BEGIN IMMEDIATE`; an error rolls back everything, including outbox messages and stock reservations.
- External calls (Stripe, SMTP) run outside the write lock. Intermediate states (`pending`) are designed so a retry with the same key is safe.
- A transport error ends only that connection; the server stays available (the fuzzer checks health every 500 inputs).

## Sandbox and operation

- **Landlock (file system, ABI ≥ 3):** the process sees only the program directory (read), the data directory (write) and required system paths ([`native/sandbox.cpp`](../native/sandbox.cpp), `--sandbox`).
- **Landlock (network, ABI ≥ 4):** only its own listener and configured destination ports; optionally everything through an allowlisting proxy ([Outgoing network allowlist](operations.md#outgoing-network-allowlist)). Even code execution in a library then cannot read arbitrary files or open arbitrary connections.
- **systemd** ([`deploy/riegelwerk.service`](../deploy/riegelwerk.service)): dedicated user, `NoNewPrivileges`, empty `CapabilityBoundingSet`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `PrivateDevices`, `ReadOnlyPaths` for the code, `UMask=0077`, restricted address families.
- **Secrets** only in the private configuration (0600) and the key directory; never in manifests, public assets or logs.
- **Child processes** get a minimal environment, close every inherited descriptor and run in their own process group.

## Open items and recommendations

| Priority | Item | Recommendation |
| --- | --- | --- |
| Medium | No seccomp filter | Add `SystemCallFilter=@system-service`, `SystemCallArchitectures=native`, `RestrictNamespaces=yes`, `ProtectKernelLogs`, `ProtectClock`, `RestrictRealtime` to the unit and test image conversion and FFmpeg |
| Medium | Landlock is optional | Enable it by default in the package; warn at start-up when the kernel lacks it |
| Medium | Keys live on the same host as the data | Put the key directory on a separate volume or in an HSM/TPM; back up data and keys separately |
| Low | Internal errors log only `internal` | Also log the exception class (no message, no data) to find causes faster |
| Low | Cookie without the `__Host-` prefix, HSTS without `includeSubDomains` | Add the prefix (signs everyone out once); `includeSubDomains` only when every subdomain serves HTTPS |
| Low | Sign-up reveals "account exists" | Answer as for a new sign-up and notify the existing address by email |
| Low | Dependencies (OpenSSL, libcurl, ImageMagick, FFmpeg, libxml2, cairo) | Apply distribution security updates automatically; watch CVE feeds; run the fuzzer and an ASan build in CI regularly |

## Check it yourself

```bash
make -j2 test                                  # all native suites, incl. role matrix and HTTP hardening
python3 native/fuzz_http.py 120                # two minutes of mutation fuzzing
RGL_BIN=/path/to/asan/rgl python3 native/fuzz_http.py 120
```

Report security problems through the [security policy](../SECURITY.md).
