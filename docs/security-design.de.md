# Secure by Design: Sicherheitsanalyse

[English](security-design.md) · **Deutsch** · [Alle Anleitungen](README.de.md)

Stand: Dezember 2026, nativer Server (`build/rgl`) mit Shop. Jeder Punkt nennt die Stelle im Code oder den Test, der ihn prüft. Offene Punkte stehen am Ende.

## Grundsätze

- **Kleine Angriffsfläche.** Ein einzelnes C++20-Binary ohne Node.js, ohne PHP, ohne Template-Engine mit Codeausführung. HTTP/1.1 über Boost.Beast, SQLite, OpenSSL 3.5.
- **Eine Regel, ein Ort.** UI, HTTP-API und MCP rufen dieselben registrierten Aktionen auf. Zugriff (`guest`, `customer`, `admin`) steht in [`shop/operations.json`](../shop/operations.json) und wird für jeden Aufruf auf dem Server geprüft ([`native/actions.cpp`](../native/actions.cpp)).
- **Standardmäßig sicher.** Post-Quanten-Schlüsseltausch ist Pflicht, Felder sind verschlüsselt, Fehler verraten keine Interna, externe Programme laufen ohne Shell. Wer lockern will, muss es ausdrücklich konfigurieren.
- **Prüfbar.** Jede Zusage unten hat einen automatischen Test in `make test` oder in der CI.

## Ebenen und Vertrauensgrenzen

```mermaid
flowchart TB
  subgraph Clients["1 · Clients — nicht vertrauenswürdig"]
    direction LR
    FE["<b>Frontend</b><br/>Browser: Shop und Backoffice<br/>CSP mit Script-Nonce, escapte Ausgabe"]
    AG["<b>KI-Agenten und Skripte</b><br/>MCP- und HTTP-Clients"]
  end

  subgraph Process["rgl-Prozess — Landlock-Sandbox für Dateien und Netz · systemd: eigener Benutzer, keine Capabilities"]
    subgraph Web["2 · Webserver — HTTP/1.1, kein HTTP/2"]
      direction LR
      TLS["<b>TLS 1.3 · X25519MLKEM768</b><br/>16 KiB Header · 2 MiB Body · 10 s<br/>Verbindungslimits pro Adresse"]
      FILESRV["<b>Dateiserver</b><br/>explizite Freigabeliste, nur lesend<br/>openat O_NOFOLLOW pro Segment"]
    end
    subgraph Gateway["3 · Riegelwerk-Action-Gateway — ein Register: operations.json"]
      direction LR
      API["<b>Actions API</b><br/>/api/v1/actions · WebSocket"]
      MCP["<b>MCP</b><br/>/mcp · JSON-RPC tools"]
    end
    CHECK["<b>Eine Prüfung für jeden Aufruf</b><br/>Session-Cookie oder rgl_-API-Key<br/>Zugriff · Scope · Step-up · Eingabeschema<br/>Origin-Prüfung · Ratenlimits · Audit-Log"]
    subgraph Backend["4 · Backend"]
      direction LR
      RGL["<b>RGL-Geschäftsregeln</b><br/>VM-Limits<br/>nur registrierte Host-Funktionen"]
      HOST["<b>Host-Operationen · C++</b><br/>Transaktionen · Outbox · Jobs"]
      VAULT["<b>Vault</b><br/>ML-KEM-768 · HKDF-SHA384<br/>AES-256-GCM pro Feld<br/>HMAC-Blind-Indizes"]
    end
  end

  subgraph Data["5 · Daten — Datenverzeichnis, nur Eigentümer"]
    direction LR
    DB[("<b>Datenbank</b><br/>SQLite WAL · synchronous FULL<br/>nur Prepared Statements<br/>verschlüsselte Felder und Download-Chunks")]
    STORE[("<b>Dateien</b><br/>Produktbilder · öffentliche Assets<br/>Fehlerlog ohne Nutzdaten")]
    KEYS[("<b>Schlüssel</b><br/>Verzeichnis 0700 · Dateien 0600")]
  end

  subgraph Outbound["6 · Ausgehend — Port-Allowlist oder Egress-Proxy"]
    direction LR
    EXT["<b>Dienste</b><br/>Stripe · SMTP<br/>TLS 1.3, hybrider Schlüsselaustausch"]
    TOOLS["<b>Konverter</b><br/>ImageMagick · FFmpeg<br/>posix_spawn, feste Argumente, prlimit"]
  end

  FE -- "HTTPS · WSS" --> TLS
  AG -- "HTTPS · Bearer rgl_-Key" --> TLS
  FE -- "assets" --> FILESRV
  TLS --> API
  TLS --> MCP
  API --> CHECK
  MCP --> CHECK
  CHECK --> RGL
  RGL --> HOST
  HOST --> VAULT
  VAULT --> DB
  VAULT -. "Schlüsseldateien" .-> KEYS
  HOST --> STORE
  FILESRV -. "nur lesend" .-> STORE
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

[Diagramm als Bild](img/security-layers.de.png)

Jede Anfrage durchläuft die Ebenen von oben nach unten, keine lässt sich überspringen:

- **1 · Clients** sind nicht vertrauenswürdig, das Browser-Frontend ebenso wie ein KI-Agent. Keiner hält Geheimnisse des Shops; ein Agent trägt einen `rgl_`-API-Key mit engem Scope.
- **2 · Webserver.** TLS 1.3 mit hybridem Post-Quanten-Schlüsselaustausch endet am Prozess. Größen- und Zeitlimits greifen vor jedem Parsen. Der Dateiserver liefert nur Dateien aus der expliziten Freigabeliste in [`shop/app.json`](../shop/app.json), nur lesend, ohne Symlinks und ohne Weg aus dem Asset-Verzeichnis.
- **3 · Action-Gateway.** Actions API und MCP sind zwei Türen zum selben Register, [`shop/operations.json`](../shop/operations.json). Beide durchlaufen dieselbe Prüfung: Identität, Zugriff, Scope, Step-up, Eingabeschema, Origin, Ratenlimit, Audit. MCP hat keine zusätzlichen Rechte.
- **4 · Backend.** RGL-Regeln laufen in einer VM mit Limits und erreichen die Außenwelt nur über registrierte Host-Funktionen. Schreibzugriffe laufen in Transaktionen, Mails und Jobs über die Outbox. Personenbezogene Felder gehen vor dem Speichern durch den Vault.
- **5 · Daten.** Nur der `rgl`-Prozess liest das Datenverzeichnis. Die Datenbank enthält verschlüsselte Felder und Blind-Indizes, nie Kontaktdaten im Klartext; Schlüsseldateien liegen getrennt davon mit Modus 0600. Der Webserver erreicht hier nur die öffentlichen Assets.
- **6 · Ausgehend.** Der Prozess darf sich nur mit erlaubten Ports oder dem Egress-Proxy verbinden (Landlock-Netz-ABI 4). Konverter starten ohne Shell, mit festen Argumenten und Ressourcenlimits, und bekommen ihre Eingabe über stdin.

Der fette Rahmen ist die Grenze des Betriebssystems: Landlock schränkt Datei- und Netzzugriff für den ganzen Prozess ein, systemd startet ihn als eigenen Benutzer ohne Capabilities. Ein Fehler in einer Ebene bleibt deshalb innerhalb dieses Rahmens.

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
