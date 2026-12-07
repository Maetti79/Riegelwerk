# Post-Quanten-Kryptografie

[English](post-quantum.md) · **Deutsch** · [Alle Anleitungen](README.de.md)

Riegelwerk schützt Daten gegen „Harvest now, decrypt later“: Wer heute Verkehr mitschneidet oder die Datenbank kopiert, soll sie auch mit einem künftigen Quantencomputer nicht entschlüsseln können. Der native Server verwendet die hybride TLS-1.3-Gruppe X25519MLKEM768 und verschlüsselt sensible Felder mit ML-KEM-768. Beides erfordert OpenSSL ab 3.5.

## Was wie geschützt ist

| Bereich | Verfahren | Post-Quanten-Status |
| --- | --- | --- |
| Eingehendes HTTPS und WSS (nativer Listener) | TLS 1.3 mit X25519MLKEM768 (ML-KEM-768 + X25519) | Geschützt. Standardmäßig Pflicht |
| Wiederaufgenommene TLS-Sitzungen | PSK mit neuem (EC)DHE-Austausch (`psk_dhe_ke`), keine 0-RTT-Daten | Geschützt, weil der hybride Schlüsselaustausch wiederholt wird |
| Ausgehendes HTTPS (Stripe, Dienste, MCP-Client) und SMTP | TLS, X25519MLKEM768 wird zuerst angeboten | Geschützt, wenn die Gegenstelle es unterstützt. [Konfigurierbar](#ausgehende-verbindungen) |
| Verschlüsselte Felder (Kontakte, Bestelldetails, Aufnahmen, Job-Payloads) | ML-KEM-768 → HKDF-SHA-384 → AES-256-GCM | Geschützt |
| Sitzungstoken, Gast-Tickets, Suchindizes, Stripe-Webhooks | 256-Bit-Zufallswerte, SHA-256, HMAC-SHA-256 | Geschützt. Grovers Algorithmus lässt etwa 128 Bit Sicherheit |
| Passwörter | Argon2id | Geschützt |
| TLS-Serverzertifikat | ECDSA oder RSA, vom Betreiber gewählt | Nicht post-quanten-sicher. Die Authentisierung muss nur während des Handshakes halten, mitgeschnittener Verkehr bleibt sicher. Browser akzeptieren noch keine ML-DSA-Zertifikate |
| Passkeys | WebAuthn ES256 | Nicht post-quanten-sicher. Wie Zertifikate authentisieren sie eine laufende Anmeldung und legen keine gespeicherten Daten offen. Noch kein Browser liefert Post-Quanten-Passkeys aus |
| Worker-Adapter auf Cloudflare | Cloudflare terminiert TLS | Cloudflare handelt X25519MLKEM768 mit fähigen Browsern aus. Das Access-JWT verwendet RS256 |

## Eingehende Verbindungen

`rgl serve` akzeptiert nur TLS 1.3. Die Richtlinie für den Schlüsselaustausch wählst du mit `--tls-key-exchange` oder `RGL_TLS_KEY_EXCHANGE`:

| Richtlinie | Verhalten | Geeignet, wenn |
| --- | --- | --- |
| `required` (Standard) | Nur X25519MLKEM768. Clients ohne Post-Quanten-Unterstützung können sich nicht verbinden | Alle Clients aktuelle Browser oder Werkzeuge mit OpenSSL ab 3.5 sind |
| `preferred` | X25519MLKEM768, sobald der Client es unterstützt, auch wenn er X25519 zuerst anbietet. Nur Clients ohne ML-KEM fallen auf X25519 oder P-256 zurück | Ältere HTTP-Clients, Crawler, Monitoring oder Zahlungs-Webhooks den Shop erreichen müssen |

```sh
./build/rgl serve shop/app.json --host 0.0.0.0 --port 8443 \
  --tls-cert private/chain.pem --tls-key private/server.key \
  --tls-key-exchange preferred --sandbox /opt/riegelwerk
```

Beim Start protokolliert der Server die aktive Richtlinie, zum Beispiel `TLS 1.3 key exchange: X25519MLKEM768 required`.

Aktuelle Versionen von Chrome, Edge, Firefox und Safari handeln X25519MLKEM768 aus. Bei Python, Node.js und curl hängt es von der verwendeten OpenSSL-Version ab. Builds mit OpenSSL ab 3.5 verbinden sich. curl und das System-Python von Ubuntu 24.04 verwenden OpenSSL 3.0 und scheitern unter `required`. Prüfe einen Client mit `openssl version` oder `python3 -c "import ssl; print(ssl.OPENSSL_VERSION)"`. Bevor du Live-Zahlungen mit Stripe unter `required` aktivierst, sende im Stripe-Dashboard einen Test-Webhook und prüfe, ob er ankommt. Falls nicht, verwende `preferred`.

## Ausgehende Verbindungen

`RGL_TLS_OUTBOUND` steuert HTTPS-Aufrufe an Stripe und konfigurierte Dienste, den Client `rgl mcp` und SMTP:

- `preferred` (Standard) bietet Schlüsselanteile für X25519MLKEM768 und X25519 an und erreicht weiterhin klassische Server.
- `required` bietet nur X25519MLKEM768 an und verlangt TLS 1.3. Verwende es nur, wenn alle Gegenstellen es unterstützen.

## Eine Installation prüfen

```sh
openssl s_client -connect shop.example:443 -tls1_3 -groups X25519:X25519MLKEM768 </dev/null 2>/dev/null \
  | grep "Negotiated TLS1.3 group"
# Negotiated TLS1.3 group: X25519MLKEM768
```

Führe den Befehl mit OpenSSL ab 3.5 aus. Die Reihenfolge in `-groups` nennt X25519 absichtlich zuerst: Der Server muss trotzdem ML-KEM wählen. `python3 native/test_tls.py` prüft beide Richtlinien gegen den lokalen Build.

## Schlüssel

`rgl keys init VERZEICHNIS` erzeugt einen privaten ML-KEM-768-Schlüssel und einen separaten 256-Bit-Indexschlüssel. `rgl keys rotate VERZEICHNIS` fügt einen neuen ML-KEM-Schlüssel für neue Chiffrate hinzu. Ältere Schlüssel bleiben im Verzeichnis, damit bestehende Felder lesbar bleiben. Halte das Verzeichnis nur für den Dienstbenutzer lesbar und sichere es getrennt von der Datenbank.

[ML-KEM / FIPS 203](https://csrc.nist.gov/pubs/fips/203/final) · [Hybrides ECDHE-MLKEM für TLS 1.3](https://datatracker.ietf.org/doc/draft-ietf-tls-ecdhe-mlkem/) · [OpenSSL-3.5-Gruppen](https://docs.openssl.org/3.5/man3/SSL_CTX_set1_curves/)
