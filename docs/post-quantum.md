# Post-quantum cryptography

**English** · [Deutsch](post-quantum.de.md) · [All guides](README.md)

Riegelwerk protects data against "harvest now, decrypt later" attacks: someone who records traffic or copies the database today should not be able to decrypt it with a future quantum computer. The native server uses the hybrid TLS 1.3 group X25519MLKEM768 and encrypts sensitive fields with ML-KEM-768. Both need OpenSSL 3.5 or later.

## What is protected and how

| Area | Algorithm | Post-quantum status |
| --- | --- | --- |
| Incoming HTTPS and WSS (native listener) | TLS 1.3 with X25519MLKEM768 (ML-KEM-768 + X25519) | Protected. Required by default |
| Resumed TLS sessions | PSK with a new (EC)DHE exchange (`psk_dhe_ke`), no 0-RTT data | Protected, because the hybrid key exchange repeats |
| Outgoing HTTPS (Stripe, services, MCP client) and SMTP | TLS with X25519MLKEM768 offered first | Protected when the peer supports it. [Configurable](#outgoing-connections) |
| Encrypted fields (contacts, order details, recordings, job payloads) | ML-KEM-768 → HKDF-SHA-384 → AES-256-GCM | Protected |
| Session tokens, guest tickets, search indexes, Stripe webhooks | 256-bit random values, SHA-256, HMAC-SHA-256 | Protected. Grover's algorithm leaves about 128-bit security |
| Passwords | Argon2id | Protected |
| TLS server certificate | ECDSA or RSA, chosen by the operator | Not post-quantum. Authentication only needs to hold during the handshake, so recorded traffic stays safe. Browsers do not yet accept ML-DSA certificates |
| Passkeys | WebAuthn ES256 | Not post-quantum. Like certificates, they authenticate a live sign-in and expose no stored data. No browser ships post-quantum passkeys yet |
| Worker adapter on Cloudflare | Cloudflare terminates TLS | Cloudflare negotiates X25519MLKEM768 with capable browsers. The Access JWT uses RS256 |

## Incoming connections

`rgl serve` accepts only TLS 1.3. Choose the key exchange policy with `--tls-key-exchange` or `RGL_TLS_KEY_EXCHANGE`:

| Policy | Behavior | Use it when |
| --- | --- | --- |
| `required` (default) | Only X25519MLKEM768. Clients without post-quantum support cannot connect | Every client is a current browser or a tool built with OpenSSL 3.5 or later |
| `preferred` | X25519MLKEM768 whenever the client supports it, even if the client offers X25519 first. Only clients without ML-KEM fall back to X25519 or P-256 | Older HTTP clients, crawlers, monitoring or payment webhooks must reach the shop |

```sh
./build/rgl serve shop/app.json --host 0.0.0.0 --port 8443 \
  --tls-cert private/chain.pem --tls-key private/server.key \
  --tls-key-exchange preferred --sandbox /opt/riegelwerk
```

The server logs the active policy at startup, for example `TLS 1.3 key exchange: X25519MLKEM768 required`.

Current Chrome, Edge, Firefox and Safari negotiate X25519MLKEM768. Python, Node.js and curl depend on the OpenSSL version they use. Builds with OpenSSL 3.5 or later connect. Ubuntu 24.04's curl and system Python use OpenSSL 3.0 and cannot connect under `required`. Check a client with `openssl version` or `python3 -c "import ssl; print(ssl.OPENSSL_VERSION)"`. Before you enable live Stripe payments with `required`, send a test webhook from the Stripe dashboard and check that it arrives. If it does not, use `preferred`.

## Outgoing connections

`RGL_TLS_OUTBOUND` controls HTTPS calls to Stripe and configured services, the `rgl mcp` client and SMTP:

- `preferred` (default) offers X25519MLKEM768 and X25519 key shares and still reaches classical servers.
- `required` offers only X25519MLKEM768 and requires TLS 1.3. Use it only when every remote service supports it.

## Check a deployment

```sh
openssl s_client -connect shop.example:443 -tls1_3 -groups X25519:X25519MLKEM768 </dev/null 2>/dev/null \
  | grep "Negotiated TLS1.3 group"
# Negotiated TLS1.3 group: X25519MLKEM768
```

Run this with OpenSSL 3.5 or later. The `-groups` order puts X25519 first on purpose: the server must still choose ML-KEM. `python3 native/test_tls.py` covers both policies against the local build.

## Keys

`rgl keys init DIRECTORY` creates an ML-KEM-768 private key and a separate 256-bit index key. `rgl keys rotate DIRECTORY` adds a new ML-KEM key for new ciphertext. Older keys stay in the directory so existing fields remain readable. Keep the directory owner-only and back it up separately from the database.

[ML-KEM / FIPS 203](https://csrc.nist.gov/pubs/fips/203/final) · [Hybrid ECDHE-MLKEM for TLS 1.3](https://datatracker.ietf.org/doc/draft-ietf-tls-ecdhe-mlkem/) · [OpenSSL 3.5 groups](https://docs.openssl.org/3.5/man3/SSL_CTX_set1_curves/)
