# Secure by Design: Sicherheitsanalyse

[English](security-design.md) · **Deutsch** · [Alle Anleitungen](README.de.md)

Stand: Dezember 2026, nativer Server (`build/rgl`) mit Shop. Jeder Punkt nennt die Stelle im Code oder den Test, der ihn prüft. Offene Punkte stehen am Ende.

## Grundsätze

- **Kleine Angriffsfläche.** Ein einzelnes C++20-Binary ohne Node.js, ohne PHP, ohne Template-Engine mit Codeausführung. HTTP/1.1 über Boost.Beast, SQLite, OpenSSL 3.5.
- **Eine Regel, ein Ort.** UI, HTTP-API und MCP rufen dieselben registrierten Aktionen auf. Zugriff (`guest`, `customer`, `admin`) steht in [`shop/operations.json`](../shop/operations.json) und wird für jeden Aufruf auf dem Server geprüft ([`native/actions.cpp`](../native/actions.cpp)).
- **Standardmäßig sicher.** Post-Quanten-Schlüsseltausch ist Pflicht, Felder sind verschlüsselt, Fehler verraten keine Interna, externe Programme laufen ohne Shell. Wer lockern will, muss es ausdrücklich konfigurieren.
- **Prüfbar.** Jede Zusage unten hat einen automatischen Test in `make test` oder in der CI.

## Verschlüsselung

**Transport**
- TLS 1.3 only; der Schlüsseltausch nutzt `X25519MLKEM768` (hybrid: klassisch + ML-KEM-768). Standard am Listener ist `required`, also kein Downgrade auf rein klassische Gruppen. `preferred` erlaubt alte Clients ausdrücklich ([`native/tls_policy.cpp`](../native/tls_policy.cpp), [Post-Quanten-Kryptografie](post-quantum.de.md)).
- 0-RTT ist abgeschaltet (keine Replay-Angriffe auf frühe Daten). Ausgehende Verbindungen (Stripe, SMTP, APIs) bevorzugen ebenfalls den hybriden Schlüsseltausch.
- HSTS mit einem Jahr Laufzeit.
- Test: `native/test_tls.py`, `test_storefront.py` (`test_https_hybrid_wss_and_no_downgrade`).

**Daten im Ruhezustand (Vault)**
- Jedes vertrauliche Feld (Kontakt, Adressen, Bestelldetails, Kontaktnachrichten, Postausgang, Bestellverlauf, Download-Dateien) wird **einzeln** verschlüsselt: frische ML-KEM-768-Kapselung → HKDF-SHA384 → AES-256-GCM mit 96-Bit-Zufalls-IV ([`native/vault.cpp`](../native/vault.cpp)).
- Die Zusatzdaten (AAD) binden den Chiffretext an Schlüssel-ID und Kontext (z. B. `formwerk/order/<id>/detail/v1`). Ein Chiffretext lässt sich nicht in einen anderen Datensatz kopieren.
- Schlüsselrotation über Schlüssel-IDs; alte Schlüssel bleiben zum Entschlüsseln lesbar. Schlüsseldateien mit Modus 0600, Verzeichnis 0700.
- Suchbare Felder (E-Mail, Rate-Limits) nutzen HMAC-SHA256-Blindindizes mit eigenem Schlüssel. Die Datenbank enthält keine Klartext-E-Mail.
- Test: `test_email.py` prüft, dass Token, E-Mail-Adresse und Mailtext nicht im Klartext in der SQLite-Datei stehen.

**Passwörter, Sitzungen, Tokens**
- Argon2id (t=3, m=64 MiB, p=4), Hashen außerhalb der Schreibsperre.
- Sitzungscookie `HttpOnly; SameSite=Lax; Secure` (unter HTTPS), in der Datenbank nur als HMAC mit `appSecret` gespeichert. Ein Datenbankleck liefert keine nutzbaren Sitzungen.
- Reset- und Bestätigungstokens: 256 Bit, gespeichert als Hash, einmalig, 60 Minuten bzw. 48 Stunden gültig, im URL-Fragment (landet nicht in Server-Logs oder Referrern). Die zugestellte Kopie im Postausgang verliert den Link.
- Passkeys (WebAuthn) mit Challenge-Bindung an die Sitzung.

**Was Post-Quanten-sicher ist und was nicht**
- Schlüsseltausch (TLS) und Vault-Kapselung: ML-KEM-768. AES-256 und HMAC-SHA256 gelten auch gegen Quantenrechner als ausreichend.
- **Nicht** PQ: TLS-Zertifikatssignaturen (ECDSA/RSA der CA), WebAuthn-Signaturen, Stripe. Das betrifft Authentisierung zum Zeitpunkt der Verbindung, nicht „jetzt mitschneiden, später entschlüsseln“.

## Remote Code Execution: React2Shell und verwandte Klassen

Die schweren Weblücken 2025/2026 folgen drei Mustern. Für jedes gilt:

**1. Requestdaten werden zu Code (React2Shell, CVE-2025-55182; Prototype Pollution; unsichere Deserialisierung)**
- Es gibt keinen Weg von einem Request zu Code. RGL-Quellen werden nur beim Start aus Dateien übersetzt ([`native/app.cpp`](../native/app.cpp)); der Language Server läuft nur lokal über die Standardeingabe.
- Request-Bodys sind JSON mit maximal 48 Ebenen ([`native/input_json.hpp`](../native/input_json.hpp)). Es gibt keine Objektmodelle mit Verhalten, keine Prototypen, keine Referenz-Auflösung (`$1:…`). `__proto__`, `constructor`, `then` sind gewöhnliche Strings.
- Aktionsnamen werden gegen die feste Liste in `operations.json` aufgelöst, nie dynamisch geladen.
- Die RGL-VM hat Ausführungsgrenzen (10.000 Schritte, Aufruftiefe 100, 30 s) und sieht nur registrierte Host-Funktionen ([`native/vm.cpp`](../native/vm.cpp)).
- Test: `test_http_hardening.py` (`test_json_bodies_are_data_not_code`).

**2. Requestdaten erreichen eine Shell oder CGI (php-cgi-Argumentinjektion, TinyWeb CVE-2026-27613, ImageTragick)**
- Keine Shell, kein CGI. Externe Programme starten über `posix_spawn` mit absolutem Pfad und fester Argumentliste ([`native/integrations.cpp`](../native/integrations.cpp)).
- Nutzerdaten gehen über die Standardeingabe; URLs stehen hinter `--`. Kein Argument beginnt mit Nutzereingabe.
- ImageMagick: Eingabeformat aus den Magic Bytes (PNG/JPEG/WebP), Ausgabe fest; `prlimit` begrenzt Speicher (512 MiB), CPU (10 s), Dateigröße und Deskriptoren; höchstens zwei Konverter gleichzeitig.
- FFmpeg: `-protocol_whitelist pipe`, also keine Netz- oder Dateiprotokolle aus Mediendateien.
- XML (SOAP): `XML_PARSE_NONET`, keine externen Entitäten.
- Mail: Betreff ohne Zeilenumbrüche, Vorlagen nur mit erlaubten Platzhaltern, Header nach RFC 2047 kodiert. Keine Header-Injection.

**3. Speicherfehler im Protokollparser (Apache mod_http2, NGINX 2026)**
- Kein HTTP/2- oder HTTP/3-Stack. HTTP/1.1-Parser mit Headergrenze 16 KiB, Body 2 MiB, 10 s pro Request, Verbindungs- und Request-Limits pro IP ([`native/http.cpp`](../native/http.cpp), [`native/http_admission.hpp`](../native/http_admission.hpp)).
- Request Smuggling: Anfragen mit `Content-Length` und `Transfer-Encoding`, doppelten Längen, unbekannten Codings, gefalteten Headern oder Chunk-Überläufen werden abgelehnt oder beenden die Verbindung.
- Test: `test_http_hardening.py` mit Gegenprobe (zwei ehrliche Pipeline-Requests müssen zwei Antworten liefern).
- Fuzzing: `native/fuzz_http.py` mutiert echte Requests. Release-Build 96.692 und AddressSanitizer/UBSan-Build 175.862 Eingaben ohne Fund (Abbruch beim ersten Fehler).

**Weitere Exploit-Klassen**
- **Path Traversal:** Dateien werden Segment für Segment mit `openat(O_NOFOLLOW)` geöffnet; `.`/`..`, versteckte Dateien, Symlinks und Hardlinks werden abgewiesen ([`native/files.cpp`](../native/files.cpp)). Öffentliche Dateien nur aus einer expliziten Liste in `shop/app.json`.
- **SQL-Injection:** ausschließlich vorbereitete Statements mit Parametern ([`native/sql.hpp`](../native/sql.hpp)).
- **XSS:** CSP `default-src 'self'` mit Nonce für Skripte, `base-uri 'none'`, `frame-ancestors 'none'`, `form-action 'self'`; `X-Content-Type-Options: nosniff`; UI escaped alle Daten. Mails sind reiner Text.
- **CSRF:** Origin-Prüfung für schreibende Requests, `SameSite=Lax`, Konto-Aktionen nur per HTTP, nicht über WebSocket.
- **SSRF:** ausgehende Ziele nur aus konfigurierten Endpunkten; optional erzwungener Egress-Proxy mit Allowlist.
- **Zahlungsbetrug:** Preise nur vom Server in Cent; Stripe-Webhooks mit HMAC-SHA256, 5-Minuten-Fenster, Abgleich von Betrag, Währung, Sitzung und Versuchs-ID. Erstattungen mit Idempotenzschlüssel, nie doppelt. Stornieren beendet offene Checkout-Sitzungen.
- **Brute Force und Enumeration:** Fehlversuche pro Quelle (10) und pro Konto (200) gezählt; Login gegen Dummy-Hash bei unbekannter Adresse; Reset antwortet gleich für unbekannte Adressen; Kontaktformular und Gastsitzungen gedrosselt.
- **Mail-Missbrauch:** Bestellmails nur an bestätigte Postfächer. Wer eine fremde Adresse registriert, kann ihr keine Shop-Mails schicken.
- **Bestätigung und API-Schlüssel:** Erstatten, Stornieren, Gutscheine, Händlerangaben und Schlüsselverwaltung verlangen in einer Sitzung einen Passwort- oder Passkey-Nachweis der letzten 10 Minuten. Automatisierung nutzt API-Schlüssel mit Bereichen, Ablauf, Widerruf, Ratenlimit und Audit-Log statt Sitzungs-Tokens ([API-Schlüssel](management.de.md#api-schlüssel-für-agenten-und-skripte)).
- **Rechte:** Rollenmatrix prüft jede der Aktionen mit Gast, Kunde und Admin über HTTP, MCP und Storefront ([`native/test_role_matrix.py`](../native/test_role_matrix.py), 219 Fälle pro Transport).

## Fehlerbehandlung

- Jede Ausnahme wird zentral in `App::failure` übersetzt ([`native/errors.cpp`](../native/errors.cpp)). Nach außen gehen nur ein bekannter Code (`busy`, `field.email`, `paymentPending` …), der HTTP-Status und eine Zufalls-Referenz. Unbekannte Fehler werden zu `internal`, `missing`, `adminOnly`, `login` oder `form`.
- Keine Stacktraces, Pfade, SQL-Meldungen, Stripe-Antworten, SMTP-Meldungen oder Decoder-Ausgaben in Antworten. Stripe-Antworten und Checkout-URLs bleiben privat.
- Das Fehlerlog enthält Zeit, Referenz, Kanal, Status und Code, keine Payloads oder personenbezogenen Daten. Rotation bei 4 MiB.
- Transaktionen: Jede schreibende Aktion läuft in `BEGIN IMMEDIATE`; ein Fehler rollt alles zurück, inklusive Mails im Postausgang (Outbox-Muster) und Lagerreservierungen.
- Externe Aufrufe (Stripe, SMTP) laufen außerhalb der Schreibsperre. Zwischenzustände (`pending`) sind so gebaut, dass eine Wiederholung mit gleichem Schlüssel sicher ist.
- Ein Transportfehler beendet nur die eine Verbindung; der Server bleibt erreichbar (Fuzzer-Gesundheitsprüfung alle 500 Eingaben).

## Sandbox und Betrieb

- **Landlock (Dateisystem, ABI ≥ 3):** Der Prozess sieht nur Programmverzeichnis (lesen), Datenverzeichnis (schreiben) und die benötigten Systempfade ([`native/sandbox.cpp`](../native/sandbox.cpp), `--sandbox`).
- **Landlock (Netz, ABI ≥ 4):** nur der eigene Listener und konfigurierte Zielports; optional alles über einen Allowlist-Proxy ([Whitelist für ausgehende Verbindungen](operations.de.md#whitelist-für-ausgehende-verbindungen)). Auch eine RCE in einer Bibliothek kann dann keine beliebigen Dateien lesen und keine beliebigen Verbindungen öffnen.
- **systemd** ([`deploy/riegelwerk.service`](../deploy/riegelwerk.service)): eigener Benutzer, `NoNewPrivileges`, leere `CapabilityBoundingSet`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `PrivateDevices`, `ReadOnlyPaths` für den Code, `UMask=0077`, eingeschränkte Adressfamilien.
- **Geheimnisse** nur in der privaten Konfiguration (0600) und im Schlüsselverzeichnis, nie in Manifesten, öffentlichen Assets oder Logs.
- **Kindprozesse** bekommen eine bereinigte Umgebung, schließen alle geerbten Deskriptoren und laufen in eigener Prozessgruppe.

## Offene Punkte und Empfehlungen

| Priorität | Punkt | Empfehlung |
| --- | --- | --- |
| Mittel | Kein seccomp-Filter | In der systemd-Unit `SystemCallFilter=@system-service`, `SystemCallArchitectures=native`, `RestrictNamespaces=yes`, `ProtectKernelLogs`, `ProtectClock`, `RestrictRealtime` ergänzen und mit Bildkonvertierung und FFmpeg testen |
| Mittel | Landlock ist optional | Im Paket standardmäßig aktivieren; beim Start warnen, wenn der Kernel es nicht kann |
| Mittel | Schlüssel liegen auf demselben Host wie die Daten | Schlüsselverzeichnis auf ein getrenntes Volume oder in ein HSM/TPM; Backups von Daten und Schlüsseln getrennt aufbewahren |
| Niedrig | Interne Fehler loggen nur `internal` | Ausnahme-Klasse (ohne Nachricht und Daten) mitloggen, um Ursachen schneller zu finden |
| Niedrig | Cookie ohne `__Host-`-Präfix, HSTS ohne `includeSubDomains` | Präfix setzen (bricht bestehende Sitzungen einmalig); `includeSubDomains` nur, wenn alle Subdomains HTTPS können |
| Niedrig | Registrierung verrät „Konto existiert“ | Gleiche Antwort wie bei neuer Registrierung und Hinweis per Mail an die bestehende Adresse |
| Niedrig | Abhängigkeiten (OpenSSL, libcurl, ImageMagick, FFmpeg, libxml2, cairo) | Sicherheitsupdates der Distribution automatisch einspielen; CVE-Feed beobachten; Fuzzer und ASan-Lauf regelmäßig in der CI |

## So prüfst du es selbst

```bash
make -j2 test                                  # alle nativen Suites, inkl. Rollenmatrix und HTTP-Härtung
python3 native/fuzz_http.py 120                # 2 Minuten Mutations-Fuzzing
RGL_BIN=/pfad/zum/asan/rgl python3 native/fuzz_http.py 120
```

Sicherheitsprobleme bitte über die [Sicherheitsrichtlinie](../SECURITY.md) melden.
