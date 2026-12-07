# Nativen Shop betreiben

Der getestete Build verwendet Debian 13, C++20 und OpenSSL ab 3.5 mit X25519MLKEM768. Das Release-Archiv enthält Shop, Browserdateien, den Interpreter und die systemd-Unit. Dynamische Systembibliotheken, FFmpeg und die optional eingesetzten systemweiten Medienprogramme kommen aus der Distribution.

```sh
sudo apt-get update
sudo apt-get install g++ make pkg-config libboost-dev nlohmann-json3-dev libsqlite3-dev libarchive-dev libcurl4-openssl-dev libxml2-dev libssl-dev libargon2-dev libcairo2-dev libfido2-dev openssl imagemagick ffmpeg curl wget fonts-dejavu-core poppler-utils python3
make -j2
make test
```

## Lokalen Shop starten

```sh
private=$(mktemp -d)
./build/wa keys init "$private/keys"
export WA_KEY_DIR="$private/keys"
./build/wa serve shop/app.json --data "$private/data" --port 8080
```

Unter `http://127.0.0.1:8080/de` startet der Shop, unter `/de/komponenten` die Testseite. `/en/components` ist die englische Fassung. Für einen dauerhaften Betrieb private Verzeichnisse auf beständigem Speicher einrichten. Der lokale Shop benötigt ein neues Kundenkonto. Der Betreiber kann ein bestehendes Konto mit `wa grant-admin shop/app.json --data /uploads/private EMAIL` freischalten. Der Befehl verwendet dieselbe private Konfiguration wie der Dienst. Die native Datenbank und die Worker-D1-Datenbank sind eigenständige Installationen.

## Linux-Dienst und private Konfiguration

Die Unit in `deploy/webassembler.service` verwendet den Systembenutzer `webassembler`. Lege diesen ohne Login-Shell an, installiere das Paket als root unter `/opt/webassembler` und lege `/uploads/private` als Verzeichnis mit Modus 0700 für den Dienstbenutzer an. Die Projektdateien gehören root. Richte `/opt/webassembler/private` für die Provisionierung der Schlüssel ein. Das aktive Schlüsselverzeichnis und die Konfigurationsdatei müssen dem Dienstkonto gehören und für andere Benutzer gesperrt sein.

```sh
sudo -u webassembler /opt/webassembler/build/wa keys init /opt/webassembler/private/keys
sudo -u webassembler /opt/webassembler/build/wa config init /opt/webassembler/private/settings.json
```

Die einmalige Initialisierung erzeugt ein zufälliges 256-Bit-`appSecret`. Ergänze die private JSON-Datei vor dem Dienststart. Die Unit setzt `WA_CONFIG` auf diese Datei, manuell ist auch `--config DATEI` möglich.

| Feld | Verwendung |
| --- | --- |
| `database.driver`, `database.directory` | SQLite und Verzeichnis für Datenbank, WAL, Dateispeicher und Fehlerlog |
| `publicOrigin` | Exakte öffentliche HTTPS-Origin einschließlich eines abweichenden Ports. Relevant für Host-Prüfung, MCP und Passkeys. |
| `keyDirectory` | Separat gesichertes, schreibgeschützt eingebundenes Schlüsselverzeichnis |
| `appSecret` | Schützt den Index der Sitzungstoken per HMAC. Ein Wechsel meldet bestehende Sitzungen ab. |
| `services` | Benannte externe API-Dienste mit `base` und optionalen festen `headers`, einschließlich vertraulicher Zugangsdaten |
| `smtp` | `null` deaktiviert den Versand. Unterstützt `url`, `from`, `username`, `password` und optional `caFile`. Beispielschema unten. |
| `invoice` | `issuer`, `address`, `taxId`. Betrag in EUR, Verkäuferdaten und Positionen werden bei Bestellung festgehalten. |

```json
{"url":"smtps://smtp.example.org:465","from":"shop@example.org","username":"shop","password":"<SMTP-Secret>"}
```

Lege Zertifikatskette und privaten TLS-Schlüssel als `private/chain.pem` und `private/server.key` ab. Installiere die Unit, führe `systemctl daemon-reload` und `systemctl enable --now webassembler` aus. HTTPS und WSS teilen Port 8443. Netzwerk-Clients müssen TLS 1.3 und die hybride Gruppe X25519MLKEM768 unterstützen. Die Authentisierung des Servers hängt zusätzlich vom verwendeten Zertifikat ab.

Auch eigene WA-Anwendungen verlangen für einen Listener außerhalb von Loopback TLS 1.3 und die Linux-Dateisandbox. Ohne Landlock ABI 3 oder neuer bricht der Start ab. Sie erlaubt das Lesen des Projekts, Schreiben in `/uploads` und im privaten `/tmp` sowie die benötigten Systembibliotheken, Fontdateien, CA-/DNS-Daten, Systemprogramme und Geräte. Die Unit ergänzt ein schreibgeschütztes System, private Geräte und einen Dienst ohne Linux-Capabilities. Für Serverdateien ist ausschließlich die exakte URL-Zuordnung in `publicFiles` vorgesehen. Ein neues Dokument in einem Asset-Ordner wird dadurch nicht automatisch öffentlich. Bild-URLs benötigen einen registrierten Upload. Rechnungen, Logs und Aufnahmen befinden sich außerhalb der öffentlichen Zuordnung. Beim Lesen öffnet der Server die Pfadteile ohne Symlink-Folgen und liefert nur reguläre Dateien mit einem Hardlink aus.

## Daten, Konten und Fehler

* Kontaktdaten, Bestelldetails, sensible konfigurierte Felder, Aufnahmedaten sowie Payload und Ergebnis neuer Jobs erhalten authentifizierte Verschlüsselung. OpenSSL kapselt mit ML-KEM-768 einen Schlüssel ein. HKDF-SHA-384 leitet den AES-256-GCM-Schlüssel ab. Der authentifizierte Kontext bindet das Chiffrat an seinen Verwendungsort. Suchindizes für E-Mail-Adressen verwenden HMAC. Bestellstatus, Zeitpunkt, Datensatz-IDs und Größen sind weiterhin Metadaten.
* Passwörter verwenden Argon2id mit zufälligem Salt pro Passwort (16 Byte), 64 MiB Speicher, drei Durchläufen und vier Lanes. Das Anwendungssecret ersetzt diesen Salt nicht. Bei aktivem Passkey prüft libfido2 unter anderem RP-ID, signierte Challenge und Benutzerverifikation. Das TLS-Zertifikat und die konfigurierte `publicOrigin` müssen zur Shop-Domain passen. Ein Passkey lässt sich im Konto nach erneuter Passworteingabe hinzufügen. Für Geräteverlust kann der Kunde vorab einen zweiten Passkey hinterlegen. Ein automatisierter Recovery-Prozess und eine E-Mail-Adressbestätigung sind nicht Bestandteil dieser Version.
* Sichere Datenbank und vollständiges Schlüsselverzeichnis getrennt. Schlüsselverlust macht verschlüsselte Datensätze unlesbar. `wa keys rotate VERZEICHNIS` und ein anschließender Neustart verwenden den neuen Schlüssel für neue Schreibvorgänge. Alte Datensätze benötigen die bisherigen Schlüssel. Bestehende Worker-Daten, alte Klartext-Backups und bereits vorhandene generische Datensammlungen werden nicht automatisch umgeschlüsselt. Vor der Umstellung einer bestehenden generischen Installation offene Altjobs beenden und Bestandsdaten kontrolliert migrieren.
* Fehler erhalten einen stabilen öffentlichen Code und eine zufällige Referenznummer. Das private JSON-Zeilenlog `error.log` verwendet Modus 0600 und rotiert bei 4 MiB nach `error.log.1`. Der Browser zeigt verständliche DE/EN-Meldungen als Toast. Der Server protokolliert Transportschicht, Zeit, Fehlercode, Status und Referenz. Passwörter, HTTP-Header, Formulardaten und Medieninhalte gehören nicht ins Fehlerlog.
* Eine Rechnung lässt sich aus den gespeicherten Bestelldaten reproduzieren. Der SMTP-Job verwendet TLS mit Zertifikatsprüfung, einen festen Absender und die Kontoadresse als Empfänger. Er hat einen Deduplizierungsschlüssel und eine stabile Message-ID. Bei einem Verbindungsabbruch nach Annahme durch den Mailserver ist eine Mehrfachzustellung möglich. Der Referenzshop erzeugt Demobestellungen. Zahlungsanbieter und steuerliche Berechnung sind gesonderte Integrationen.
* Die native Aufnahme speichert für jedes angemeldete Konto bis zu acht private Aufnahmen. Die Oberfläche zeigt Kameravorschau und Mikrofonpegel erst nach Freigabe. Start, Stopp und Löschen sind explizit. Bei der Aufnahme gehen Teile an den Server. FFmpeg liest den Datenstrom über eine Pipe und schreibt MP4/H.264 oder MP3 zurück. Die Aufnahme ist auf 60 Sekunden, 12 MiB Eingabe und zwei gleichzeitige Konvertierungen beschränkt. Die Download-Route prüft die Eigentümerschaft.
* `shop/assets.json` steuert die Asset-Version. Beim Release erhöhen und den Prozess neu starten bzw. den Worker neu bauen. Der HTML-Einstieg und die Modulbasis wechseln gemeinsam, etwa zu `/v/7/ui/app.js?v=7`. Auch relative Imports erhalten dadurch neue Cache-Schlüssel.

[WebAuthn](https://www.w3.org/TR/webauthn-3/) · [ML-KEM / FIPS 203](https://csrc.nist.gov/pubs/fips/203/final) · [Argon2 / RFC 9106](https://www.rfc-editor.org/rfc/rfc9106) · [Linux Landlock](https://docs.kernel.org/userspace-api/landlock.html)

## PDF und SMTP im eigenen WA-Programm

`pdf.invoice(path, invoice)` schreibt eine PDF-Datei in den privaten Dateispeicher. Die Rechnungsdaten enthalten `number`, `date`, `order`, `name`, `street`, `postal`, `city`, `country`, `items` und `total`. Jede Position hat `name`, `qty` und den Einzelpreis `price` in Cent. Der Aussteller kommt aus der privaten Konfiguration. Die Funktion berechnet die Summe in Cent und lehnt eine abweichende übermittelte Gesamtsumme ab.

`mail.send("office", subject, text)` versendet eine Textnachricht. Der Betreiber ordnet dem Alias in `smtp.recipients` eine feste Mailadresse zu. Die gesonderte Shop-Aktion für Kundenrechnungen verwendet ausschließlich die gespeicherte Kontoadresse und hängt das PDF an. SMTP-Aktionen mit externen Seiteneffekten lassen sich in registrierten WA-Jobs ausführen.
