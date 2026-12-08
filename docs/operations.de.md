# Nativen Shop betreiben

[English](operations.md) · **Deutsch** · [Alle Handbücher](README.de.md)

Der getestete Build verwendet Debian 13, C++20 und OpenSSL ab 3.5 mit X25519MLKEM768. Das Release-Archiv enthält Shop, Browserdateien, den Interpreter und die systemd-Unit. Dynamische Systembibliotheken, FFmpeg und die optional eingesetzten systemweiten Medienprogramme kommen aus der Distribution.

```sh
sudo apt-get update
sudo apt-get install g++ make pkg-config libboost-dev nlohmann-json3-dev libsqlite3-dev libarchive-dev zlib1g-dev libbrotli-dev libcurl4-openssl-dev libxml2-dev libssl-dev libargon2-dev libcairo2-dev libfido2-dev openssl imagemagick ffmpeg curl wget fonts-dejavu-core poppler-utils python3
make -j2
make test
```

## Lokalen Shop starten

```sh
private=$(mktemp -d)
./build/rgl keys init "$private/keys"
export RGL_KEY_DIR="$private/keys"
./build/rgl serve shop/app.json --data "$private/data" --port 8080
```

Unter `http://127.0.0.1:8080/de` startet der Shop, unter `/de/komponenten` die Testseite. `/en/components` ist die englische Fassung. Für einen dauerhaften Betrieb private Verzeichnisse auf beständigem Speicher einrichten. Der lokale Shop benötigt ein neues Kundenkonto. Der Betreiber kann ein bestehendes Konto mit `rgl grant-admin shop/app.json --data /uploads/private EMAIL` freischalten. Der Befehl verwendet dieselbe private Konfiguration wie der Dienst. Die native Datenbank und die Worker-D1-Datenbank sind eigenständige Installationen.

## Linux-Dienst und private Konfiguration

Die Unit in `deploy/riegelwerk.service` verwendet den Systembenutzer `riegelwerk`. Lege diesen ohne Login-Shell an, installiere das Paket als root unter `/opt/riegelwerk` und lege `/uploads/private` als Verzeichnis mit Modus 0700 für den Dienstbenutzer an. Die Projektdateien gehören root. Richte `/opt/riegelwerk/private` für die Provisionierung der Schlüssel ein. Das aktive Schlüsselverzeichnis und die Konfigurationsdatei müssen dem Dienstkonto gehören und für andere Benutzer gesperrt sein.

```sh
sudo -u riegelwerk /opt/riegelwerk/build/rgl keys init /opt/riegelwerk/private/keys
sudo -u riegelwerk /opt/riegelwerk/build/rgl config init /opt/riegelwerk/private/settings.json
```

Die einmalige Initialisierung erzeugt ein zufälliges 256-Bit-`appSecret`. Ergänze die private JSON-Datei vor dem Dienststart. Die Unit setzt `RGL_CONFIG` auf diese Datei, manuell ist auch `--config DATEI` möglich.

| Feld | Verwendung |
| --- | --- |
| `database.driver`, `database.directory` | SQLite und Verzeichnis für Datenbank, WAL, Dateispeicher und Fehlerlog |
| `publicOrigin` | Exakte öffentliche HTTPS-Origin einschließlich eines abweichenden Ports. Relevant für Host-Prüfung, MCP und Passkeys. |
| `keyDirectory` | Separat gesichertes, schreibgeschützt eingebundenes Schlüsselverzeichnis |
| `appSecret` | Schützt den Index der Sitzungstoken per HMAC. Ein Wechsel meldet bestehende Sitzungen ab. |
| `services` | Benannte externe API-Dienste mit `base` und optionalen festen `headers`, einschließlich vertraulicher Zugangsdaten |
| `smtp` | `null` deaktiviert den Versand. Unterstützt `url`, `from`, `username`, `password` und optional `caFile`. Beispielschema unten. |
| `stripe` | `null` für Demobestellungen. Für Kartenzahlungen setze `mode`, `secretKey` und `webhookSecret`. [Stripe einrichten und testen](payments.de.md) |
| `invoice` | `issuer`, `address`, `taxId`. Betrag in der Bestellwährung, Verkäuferdaten und Positionen werden bei Bestellung festgehalten. |

```json
{"url":"smtps://smtp.example.org:465","from":"shop@example.org","username":"shop","password":"<SMTP-Secret>"}
```

Lege Zertifikatskette und privaten TLS-Schlüssel als `private/chain.pem` und `private/server.key` ab. Installiere die Unit, führe `systemctl daemon-reload` und `systemctl enable --now riegelwerk` aus. HTTPS und WSS teilen Port 8443. Standardmäßig müssen Netzwerk-Clients TLS 1.3 und die hybride Gruppe X25519MLKEM768 unterstützen. Um Clients ohne Post-Quanten-Unterstützung zuzulassen, starte den Server mit `--tls-key-exchange preferred` oder setze `RGL_TLS_KEY_EXCHANGE=preferred`. Fähige Clients handeln weiterhin X25519MLKEM768 aus. [Post-Quanten-Richtlinie](post-quantum.de.md) Die Authentisierung des Servers hängt zusätzlich vom verwendeten Zertifikat ab.

Jeder native Listener außerhalb von Loopback benötigt TLS 1.3 und die Linux-Dateisandbox. Der Prozess muss als unprivilegierter Benutzer laufen. Der laufende Kernel muss Landlock ABI 3 oder neuer bereitstellen. Im Upstream-Kernel ist ABI 3 seit Linux 6.2 verfügbar. Das schreibgeschützte Projekt muss außerhalb von `/tmp` und `/uploads` liegen. Das private Datenverzeichnis lässt sich per `--data` oder `database.directory` auf ein Unterverzeichnis eines dieser beiden Pfade setzen. Die mitgelieferte systemd-Unit verwendet ein dienstprivates `/tmp`. Die Sandbox erlaubt den Zugriff auf die benötigten Systembibliotheken, Schriften, CA- und DNS-Daten, Programme und Geräte. Die Unit ergänzt ein schreibgeschütztes System, private Geräte und einen Dienst ohne Linux-Capabilities. [Landlock-ABI-Versionen](https://man7.org/linux/man-pages/man7/landlock.7.html#VERSIONS)

Für Serverdateien ist ausschließlich die exakte URL-Zuordnung in `publicFiles` vorgesehen. Ein neues Dokument in einem Asset-Ordner wird dadurch nicht automatisch öffentlich. Bild-URLs benötigen einen registrierten Upload. Rechnungen, Logs und Aufnahmen befinden sich außerhalb der öffentlichen Zuordnung. Beim Lesen öffnet der Server die Pfadteile ohne Symlink-Folgen und liefert nur reguläre Dateien mit einem Hardlink aus.

### Whitelist für ausgehende Verbindungen

Ab Linux 6.7 (Landlock ABI 4) beschränkt die Sandbox auch TCP. Der Server darf nur seinen Listener-Port binden. Verbinden darf er sich nur mit den Ports, die seine Konfiguration braucht: 443 für Stripe und HTTPS-Dienste, der Port aus `smtp.url`, die Ports konfigurierter Dienste und Port 53 für DNS über TCP. Kindprozesse wie `curl`, `wget`, FFmpeg und ImageMagick erben diese Grenzen. Beim Start protokolliert der Server das Ergebnis, zum Beispiel `Network sandbox: TCP bind 8443, connect 53, 443, 465`. Auf älteren Kerneln startet er mit einer Warnung. Mit `--sandbox-network required` oder `RGL_SANDBOX_NETWORK=required` verweigert er stattdessen den Start.

Ports benennen keine Hosts. Um nur bestimmte Hosts zu erlauben, betreibe einen Egress-Proxy und setze `RGL_EGRESS_PROXY=http://127.0.0.1:3128`. Verbindungen zu Stripe, Diensten und SMTP sowie `curl`- und `wget`-Profile laufen dann als CONNECT-Tunnel über den Proxy. TLS bleibt Ende-zu-Ende, einschließlich des Post-Quanten-Schlüsselaustauschs. Loopback-Dienste bleiben direkt. Die Sandbox erlaubt dann nur den Proxy-Port, die Ports lokaler Dienste und DNS. [`deploy/egress/squid.conf`](../deploy/egress/squid.conf) enthält die erlaubten Hosts. [`deploy/egress/riegelwerk-egress.nft`](../deploy/egress/riegelwerk-egress.nft) lässt den Benutzer `riegelwerk` nur Loopback und DNS erreichen, auch wenn der Prozess übernommen wurde.

## Daten, Konten und Fehler

* Kontaktdaten, Bestelldetails, sensible konfigurierte Felder, Aufnahmedaten sowie Payload und Ergebnis neuer Jobs erhalten authentifizierte Verschlüsselung. OpenSSL kapselt mit ML-KEM-768 einen Schlüssel ein. HKDF-SHA-384 leitet den AES-256-GCM-Schlüssel ab. Der authentifizierte Kontext bindet das Chiffrat an seinen Verwendungsort. Suchindizes für E-Mail-Adressen verwenden HMAC. Bestellstatus, Zeitpunkt, Datensatz-IDs und Größen sind weiterhin Metadaten.
* Passwörter verwenden Argon2id mit zufälligem Salt pro Passwort (16 Byte), 64 MiB Speicher, drei Durchläufen und vier Lanes. Die Anmeldung erlaubt 80 Versuche pro Quelladresse in fünf Minuten. Gegen ein Konto zählen nur falsche Passwörter: zehn pro Konto und Quelladresse sowie 200 pro Konto aus allen Quellen. Eine erfolgreiche Anmeldung zählt nicht. Ein einzelner Angreifer kann den Inhaber deshalb nicht aussperren. Das Anwendungssecret ersetzt diesen Salt nicht. Bei aktivem Passkey prüft libfido2 unter anderem RP-ID, signierte Challenge und Benutzerverifikation. Das TLS-Zertifikat und die konfigurierte `publicOrigin` müssen zur Shop-Domain passen. Ein Passkey lässt sich im Konto nach erneuter Passworteingabe hinzufügen. Für Geräteverlust kann der Kunde vorab einen zweiten Passkey hinterlegen. Ein automatisierter Recovery-Prozess und eine E-Mail-Adressbestätigung sind nicht Bestandteil dieser Version.
* Sichere Datenbank und vollständiges Schlüsselverzeichnis getrennt. Schlüsselverlust macht verschlüsselte Datensätze unlesbar. `rgl keys rotate VERZEICHNIS` und ein anschließender Neustart verwenden den neuen Schlüssel für neue Schreibvorgänge. Alte Datensätze benötigen die bisherigen Schlüssel. Bestehende Worker-Daten, alte Klartext-Backups und bereits vorhandene generische Datensammlungen werden nicht automatisch umgeschlüsselt. Vor der Umstellung einer bestehenden generischen Installation offene Altjobs beenden und Bestandsdaten kontrolliert migrieren.
* Fehler erhalten einen stabilen öffentlichen Code und eine zufällige Referenznummer. Das private JSON-Zeilenlog `error.log` verwendet Modus 0600 und rotiert bei 4 MiB nach `error.log.1`. Der Browser zeigt verständliche DE/EN-Meldungen als Toast. Der Server protokolliert Transportschicht, Zeit, Fehlercode, Status und Referenz. Passwörter, HTTP-Header, Formulardaten und Medieninhalte gehören nicht ins Fehlerlog.
* Eine Rechnung lässt sich aus den gespeicherten Bestelldaten reproduzieren. Der SMTP-Job verwendet TLS mit Zertifikatsprüfung, einen festen Absender und die Kontoadresse als Empfänger. Er hat einen Deduplizierungsschlüssel und eine stabile Message-ID. Bei einem Verbindungsabbruch nach Annahme durch den Mailserver ist eine Mehrfachzustellung möglich. Standardmäßig erzeugt der Referenzshop Demobestellungen. Einmalzahlungen in EUR oder USD laufen über [Stripe Checkout](payments.de.md). Rechnungen für Stripe-Bestellungen stehen nach Zahlungsbestätigung bereit.
* Die native Aufnahme speichert für jedes angemeldete Konto bis zu acht private Aufnahmen. Die Oberfläche zeigt Kameravorschau und Mikrofonpegel erst nach Freigabe. Start, Stopp und Löschen sind explizit. Bei der Aufnahme gehen Teile an den Server. FFmpeg liest den Datenstrom über eine Pipe und schreibt MP4/H.264 oder MP3 zurück. Die Aufnahme ist auf 60 Sekunden, 12 MiB Eingabe und zwei gleichzeitige Konvertierungen beschränkt. Die Download-Route prüft die Eigentümerschaft.
* `shop/assets.json` steuert die Asset-Version. Beim Release erhöhen und den Prozess neu starten bzw. den Worker neu bauen. Der HTML-Einstieg und die Modulbasis wechseln gemeinsam, etwa zu `/v/15/ui/app.js?v=15`. Auch relative Imports erhalten dadurch neue Cache-Schlüssel.

### Shop-Konten auf dem Worker

Die Demo verwendet eigene Konten mit E-Mail-Adresse und Kennwort. Für diesen Modus auf einem selbst gehosteten Worker spiele die Migration `0007_shop_passwords.sql` ein, setze `RGL_SHOP_AUTH=password` und konfiguriere `RGL_PUBLIC_ORIGIN` mit der kanonischen HTTPS-Adresse. Hinterlege als `RGL_PROFILE_KEY` 32 zufällige Bytes in Base64url ohne Padding. Sichere diesen Schlüssel zusammen mit den Backups. Er schützt die gespeicherten E-Mail-Adressen und ihren Suchindex. Jedes Kennwort erhält ein zufälliges Salt und einen scrypt-Hash mit N=32768, r=8 und p=3.

Registrierung, Anmeldung, Abmeldung und Kennwortwiederherstellung verwenden JSON-POST unter `/api/v1/actions/`. Die Sitzung verwendet ein sicheres HttpOnly-Cookie. Ein Kennwortwechsel beendet alle Sitzungen. Bei der Registrierung und nach einer Wiederherstellung zeigt der Shop einmalig einen Wiederherstellungscode. Unter **Mein Konto** kann ein Kunde mit seinem aktuellen Kennwort und einem gegebenenfalls hinterlegten Passkey einen Ersatzcode erstellen. Für die zusätzliche Wiederherstellung per E-Mail hinterlege die Server-Secrets `RGL_RESEND_API_KEY` und `RGL_MAIL_FROM` mit dem Schlüssel des Maildienstes und einer bestätigten Absenderadresse. E-Mail-Links gelten eine Stunde.

Für ein Betreiberkonto hinterlege die bestätigte Konto-ID und die normalisierte E-Mail-Adresse im Secret `RGL_ADMIN_BOOTSTRAP` als JSON-Objekt mit den Feldern `account`, `email` und `hash`. Setze `SHOP_ADMIN_EMAIL` auf dieselbe Adresse. Der Hash hat das Format `scrypt$32768$8$3$SALT$DIGEST` mit einem zufälligen Salt von 16 Bytes und einem Hashwert von 32 Bytes, jeweils in Base64url ohne Padding. Bei derselben bestätigten Konto-ID bleiben vorhandene Passkeys und Shopdaten erhalten. Jede Verwaltungssitzung benötigt eine eigene Passkey-Bestätigung. Beim ersten Schlüssel für ein neues Betreiberkonto muss die vertrauenswürdige Hosting-Identität sowohl die Konto-ID als auch die E-Mail-Adresse bestätigen. Die Betreiberadresse ist für die öffentliche Registrierung gesperrt.

### Produktbilder und optionale Browsereinstellungen

Der native Shop dekodiert hochgeladene PNG-, JPEG- und WebP-Bilder vor der Veröffentlichung, berücksichtigt die Kameraausrichtung, verkleinert proportional und entfernt Metadaten. Die private Einstellung `imageNormalization` hat die Standardwerte `{"format":"webp","maxEdge":1600,"quality":82}`. Als Format sind `webp` und `png` möglich. Die längste Kante darf 1–2048 Pixel und die WebP-Qualität 1–100 betragen. Das Uploadlimit beträgt 2 MiB. ImageMagick läuft über `/usr/bin/prlimit` (util-linux), mit höchstens zwei gleichzeitigen Bildprozessen, zehn Sekunden CPU pro Prozess und Grenzen für Speicher und Ausgabe. Bei einem Konvertierungsfehler wird kein Bild veröffentlicht. Im Worker überschreibt `RGL_IMAGE_NORMALIZATION` die Vorgaben mit demselben JSON-Objekt. Er verarbeitet statische Rasterbilder bis vier Megapixel und speichert neu kodierte Bildpunkte.

Die notwendige Sitzung genügt zum Einkaufen. Unter Cookie-Einstellungen können Besucher das Merken von Sprache und Darstellung erlauben und widerrufen. Der Auswahlcookie gilt 180 Tage. Nach Einwilligung wird die Sprache in einem eigenen Cookie und die Darstellung im lokalen Browserspeicher gespeichert. Ein Widerruf entfernt diese Einstellungen. Zum Abschluss einer Passkey-Anmeldung und für angeforderte Katalogexporte nutzt der aktuelle Tab den Sitzungsspeicher. Der Shop lädt keine Analyse- oder Werbeskripte. Die Datenschutzerklärung des Händlers muss auch seine Hosting- und Zahlungsanbieter berücksichtigen.

### HTTP-Cache und Aktualisierung

Der native Prozess liest beim Start Dateien aus der expliziten Liste `publicFiles`. Sein Cache hält bis zu 16 MiB Nutzdaten einschließlich komprimierter Darstellungen. Dateien bis 1 MiB kommen für diesen Cache infrage. Größere Dateien nutzen den bestehenden begrenzten Dateileser mit Byte-Ranges. Für JavaScript, CSS, SVG und die öffentliche UI-Konfiguration berechnet der Server Brotli und gzip einmal beim Start. Beim Abruf berücksichtigt er `Accept-Encoding` einschließlich Gewichtungen und setzt `Vary`.

Eine versionierte Ressource darf ein Jahr im Browser bleiben. Unversionierte Dateiadressen verlangen eine erneute Prüfung. Jede im Speicher gehaltene Darstellung hat einen eigenen starken ETag. Ein passendes `If-None-Match` ergibt 304 ohne Inhalt, ein passendes starkes `If-Range` ermöglicht die Fortsetzung derselben Darstellung. Geschützte Aufnahmen durchlaufen bei jeder Anfrage die Berechtigungsprüfung.

Die öffentliche UI-Datei enthält Übersetzungen, Routendefinitionen, vorbereitete Ansichten und Designvorgaben. Ihre Adresse enthält den SHA-256 des Inhalts. Ein geänderter Text in `shop/messages.json` oder eine geänderte RGL-Ansicht erhält nach Neustart bzw. Worker-Build automatisch eine neue Adresse, sobald sich die Ausgabe ändert. Bei Änderungen an JavaScript, CSS, Bildern oder Schriften die Version in `shop/assets.json` erhöhen. Shop-HTML, Warenkörbe, gespeicherte Designeinstellungen, Rechnungen und Kontodaten verwenden `private, no-store`. Änderungen an Preisen oder am gespeicherten Design wirken nach dem Commit über den bestehenden Aktualisierungskanal.

Der Listener verarbeitet bis zu 64 aufeinanderfolgende HTTP-Anfragen je Verbindung. Leerlauf zwischen Anfragen endet nach einer Sekunde. Das Einlesen einer aktiven HTTP-Anfrage und das Senden der Antwort haben jeweils eine Frist von zehn Sekunden. [Messverfahren und Ergebnisse](performance.de.md)

[WebAuthn](https://www.w3.org/TR/webauthn-3/) · [ML-KEM / FIPS 203](https://csrc.nist.gov/pubs/fips/203/final) · [Argon2 / RFC 9106](https://www.rfc-editor.org/rfc/rfc9106) · [Linux Landlock](https://docs.kernel.org/userspace-api/landlock.html)

## PDF und SMTP im eigenen RGL-Programm

`pdf.invoice(path, invoice)` schreibt eine PDF-Datei in den privaten Dateispeicher. Die Rechnungsdaten enthalten `number`, `date`, `order`, `name`, `street`, `postal`, `city`, `country`, `items` und `total`. Jede Position hat `name`, `qty` und den Einzelpreis `price` in Cent. Der Aussteller kommt aus der privaten Konfiguration. Die Funktion berechnet die Summe in Cent und lehnt eine abweichende übermittelte Gesamtsumme ab.

`mail.send("office", subject, text)` versendet eine Textnachricht. Der Betreiber ordnet dem Alias in `smtp.recipients` eine feste Mailadresse zu. Die gesonderte Shop-Aktion für Kundenrechnungen verwendet ausschließlich die gespeicherte Kontoadresse und hängt das PDF an. SMTP-Aktionen mit externen Seiteneffekten lassen sich in registrierten RGL-Jobs ausführen.

## HTTP-Eingang und Remote Code Execution

Die kritischen Weblücken der letzten Zeit fallen in drei Klassen: Requestdaten, die ein Framework in Code verwandelt (React2Shell, CVE-2025-55182), Requestdaten, die eine Shell- oder CGI-Kommandozeile erreichen (php-cgi-Argumentinjektion, TinyWeb CVE-2026-27613), und Speicherfehler in Protokollparsern (mod_http2 und NGINX 2026). Der native Server vermeidet jede Klasse, und die Tests prüfen das:

- **Kein Code aus Requests.** RGL-Quellen werden nur beim Start aus Dateien übersetzt. Der Language Server liest die Standardeingabe eines lokalen Prozesses und ist über HTTP nicht erreichbar. Request-Bodys werden als JSON mit maximal 48 Ebenen gelesen und bleiben Daten: Schlüssel wie `__proto__`, `constructor` oder `then` haben keine Bedeutung.
- **Keine Shell.** Externe Programme (ImageMagick, FFmpeg, curl, wget, konfigurierte Shell-Profile) starten mit `posix_spawn`, absolutem Pfad und fester Argumentliste. Nutzerdaten gehen über die Standardeingabe oder stehen hinter `--`. Bildformate kommen aus den Magic Bytes, nie aus einem Dateinamen, und jeder Konverter läuft mit Grenzen für CPU, Speicher, Dateigröße und Deskriptoren.
- **Nur HTTP/1.1, kleine Grenzen.** Es gibt keinen HTTP/2- oder HTTP/3-Stack als Angriffsfläche. Header sind auf 16 KiB begrenzt, Bodys auf 2 MiB, und ein Request muss innerhalb von zehn Sekunden ankommen. Requests mit `Content-Length` und `Transfer-Encoding` zugleich, doppelten oder vorzeichenbehafteten Längen, unbekannten Transfer-Codings, gefalteten Headern oder übergroßen Chunk-Größen werden abgelehnt oder beenden die Verbindung. Ein vorgeschalteter Proxy lässt sich so nicht zu Request Smuggling verleiten.
- **Dateien.** Statische und Medienpfade werden Segment für Segment mit `openat(O_NOFOLLOW)` geöffnet; Punktsegmente, versteckte Dateien, symbolische Links und hart verlinkte Dateien werden abgewiesen.
- **Eindämmung.** Optionale Landlock-Regeln begrenzen Dateien und ausgehende Ports des Prozesses ([Whitelist für ausgehende Verbindungen](#whitelist-für-ausgehende-verbindungen)). Auch eine Lücke in einer Abhängigkeit kann dann keine anderen Dateien lesen und keine beliebigen Verbindungen öffnen.

`native/test_http_hardening.py` schickt bei jedem `make test` Smuggling-, Path-Traversal-, Fehlformat- und Prototype-Pollution-Proben. `native/fuzz_http.py [Sekunden]` mutiert echte Requests gegen einen laufenden Server; mit `RGL_BIN` läuft er gegen einen AddressSanitizer-Build.

## Gastdaten, Live-Verbindungen und lokale Identität

Der native Server akzeptiert JSON mit bis zu 48 verschachtelten Objekten oder Arrays. Im Worker dürfen Action-Nachrichten höchstens 65.536 UTF-8-Bytes umfassen. Im nativen Server teilen sich TLS-Handshakes, HTTP und WebSockets fünf aktive Plätze pro direkter Client-IP. Bei einem kurzen Download-Schub können bis zu sechs weitere Sockets derselben IP maximal zwei Sekunden vor dem Handshake auf einen Platz warten. Bei anhaltender Auslastung antwortet HTTP mit 429, bei TLS schließt der Server vor dem Handshake. Für native Live-Verbindungen stehen acht der 32 Anfrageplätze zur Verfügung, höchstens vier pro Quelladresse. Im Worker-Hub gelten 256 Verbindungen insgesamt und zwölf pro Quelle. Beide Laufzeiten schließen inaktive Live-Verbindungen nach zwei Minuten. Die Herkunft wird vom direkten Socket beziehungsweise vom vertrauenswürdigen Cloudflare-Eingang bestimmt. Hinter einem gemeinsamen Proxy können mehrere Kunden dasselbe Kontingent nutzen.

Ein öffentlicher Katalogaufruf legt keine Gastzeile an. Ein nativer Gastbeleg für Lesezugriffe gilt eine Stunde. Nach der ersten Warenkorbänderung oder dem Beginn der Anmeldung gilt eine gespeicherte Sitzung sieben Tage. Abgelaufene Gastsitzungen und ihre Warenkörbe, Wiederholungsschlüssel und Ereignisse werden beim Start und alle fünf Minuten gelöscht. Pro Quelle sind 60 neue gespeicherte Gastsitzungen in fünf Minuten möglich, insgesamt 10.000 gleichzeitig. Ein Gast kann 512 unterschiedliche Warenkorb-Additionsschlüssel speichern. Der Ereignisabruf ist ein Änderungsfeed mit begrenzter Historie. Die Bestellungen bleiben unabhängig davon abrufbar.

Vor dem Worker-Update die D1-Migration `0002_guest_carts.sql` anwenden. Bestehende Gastwarenkörbe erhalten ab der Migration 30 Tage Laufzeit. Gastwarenkörbe verfallen 30 Tage nach der letzten Änderung. Früher angelegte Kundenwarenkörbe und Bestellungen bleiben erhalten. Die Bereinigung erfolgt bei Gaständerungen und durch den konfigurierten Cron-Trigger. Die Obergrenzen gelten für 128 aktive Gastwarenkörbe pro Quelle und 10.000 insgesamt.

Mit `RGL_DEV_EMAIL` zuerst die Startseite über den exakt konfigurierten Loopback-Host und Port öffnen. Das lokale Werkzeug gibt dort ein HttpOnly-Cookie für diesen Prozess aus. Änderungen und WebSocket-Verbindungen benötigen dieses Cookie. Bei einem Neustart die Seite neu laden.

## Rechnungsversand und Passkeys

Der PDF-Download steht nach einer Demobestellung oder einer bestätigten Stripe-Zahlung bereit. Für SMTP muss der Betreiber den Besitz der registrierten Adresse außerhalb des Shops bestätigen und danach folgenden lokalen Befehl ausführen. Für bestehende Konten gilt dieselbe Regel. Schlüsselverzeichnis und private Konfiguration müssen mit denen des laufenden Shops übereinstimmen.

```sh
rgl confirm-mailbox shop/app.json --data /pfad/zum/shopzustand kunde@example.org
```

Der Dienst prüft die Bestätigung beim Anfordern und beim Zustellen. Pro Rechnung entsteht ein Versandjob. Wiederholte Anforderungen geben denselben Job zurück. Je fünf Minuten sind fünf neue Rechnungen pro Konto und Zieladresse, 15 pro Quelle und 40 insgesamt möglich. Bis zu 100 Rechnungsjobs dürfen gleichzeitig auf Zustellung warten oder laufen.

Der erste Passkey benötigt das Kontopasswort. Bei weiteren Passkeys gibt `passkey.enroll` zunächst ein Ticket für eine bestehende Anmeldeinformation zurück. Nach der erfolgreichen WebAuthn-Bestätigung akzeptiert dieselbe Sitzung das einmalige Ticket im Feld `proof` von `passkey.enroll`. Die Oberfläche führt durch beide Schritte.


### Medien abrufen

Der native Server liefert deklarierte Assets sowie veröffentlichte Bilder und eigene Aufnahmen mit `Accept-Ranges: bytes`. Ein GET mit `Range: bytes=0-1023`, `bytes=1024-` oder `bytes=-1024` liefert den Ausschnitt mit 206. Ein Bereich außerhalb der Datei liefert 416 und die Gesamtlänge. HEAD liefert Metadaten ohne Inhalt. Bei mehreren Bereichen oder If-Range ohne passenden Validator liefert GET die ganze Datei. Bei privaten Aufnahmen prüft der Server zuerst die Sitzung und den Eigentümer und entschlüsselt anschließend nur die betroffenen Blöcke.
