# WebAssembler

WebAssembler führt eine eigene Sprache für Webanwendungen aus. Der native Linux-Server ist ein C++20-Programm. Ein Aufruf von `wa serve` öffnet den HTTP-Port, lädt die registrierten `.wa`-Dateien und startet den Job-Runner. Der Browser erhält zunächst HTML und CSS und kann danach benannte Aktionen über WebSocket oder HTTP auslösen.

## WebAssembler-Shop nativ starten

Der vollständige Referenzshop läuft im C++-Prozess. Kundenkonten mit optionalem Passkey, Warenkorb, Bestellung, Rechnung, SMTP-Jobs und Layout-Editor verwenden SQLite. Frontend, API und MCP teilen sich die benannten Shop-Aktionen. Ein Gast kann einkaufen und muss sich vor dem Bestellen anmelden oder registrieren.

Installiere die Systempakete aus dem [Betriebshandbuch](docs/operations.md), dann:

```sh
make -j2
private=$(mktemp -d)
./build/wa keys init "$private/keys"
export WA_KEY_DIR="$private/keys"
./build/wa serve shop/app.json --port 8080 --data "$private/data"
```

Shop unter `/de` und `/en`, Komponenten unter `/de/komponenten` und `/en/components`. Der Produktkatalog bietet Suche, Filter, Sortierung sowie Karten- und Tabellenansicht. Die interaktive Testseite zeigt Formularzustände, Spinner, Modals, Tour, Drag-and-drop, Galerie, QR-Code sowie Kamera- und Audiosteuerung.

[API und MCP](docs/actions.md) · [TLS, Dateisandbox, Schlüssel und SMTP](docs/operations.md) · [Sprache und Editor](docs/language.md) · [Demo-Shop](https://formwerk-webassembler.maetti79.chatgpt.site/de) · [Komponenten im Shop](https://formwerk-webassembler.maetti79.chatgpt.site/de/komponenten) · [Komponenten für eigene WA-Anwendungen](docs/components.md)

## WebAssembler-Shop mit dem Worker-Adapter starten

Der frühere Worker-Adapter bleibt als Vergleichsimplementierung vorhanden. Dieser Entwicklungsweg verwendet Node.

Node.js 24 oder neuer und npm werden benötigt.

```sh
npm install
npm start
```

Der lokale Server läuft standardmäßig auf `http://127.0.0.1:5173/de`. Für Englisch öffne `/en`. SQLite und hochgeladene Dateien liegen im automatisch angelegten Verzeichnis `.local/`. Der lokale Server verwendet den Standardbibliotheks-Treiber für SQLite. Das Paket `ws` stellt lokal den WebSocket-Transport bereit.

```sh
npm run build
npm test
node scripts/wa.mjs check shop/shop.wa
node scripts/wa.mjs run shop/shop.wa CartPrice.total '[[{"price":3400,"qty":2}]]'
```

Die letzte Zeile ergibt `6800` Cent. Für lokale Entwicklung mit Adminrechten lassen sich `WA_DEV_EMAIL` und `SHOP_ADMIN_EMAIL` vor dem Start auf dieselbe lokale Testadresse setzen. Die Entwicklungsidentität gilt ausschließlich im lokalen Adapter. Der gehostete Worker verwendet die bestätigte Plattformidentität und eine explizit konfigurierte Administratoradresse.

## Integrationen

WA-Programme können HTTP- und SOAP-Dienste aufrufen, JSON verarbeiten, Bilder verkleinern und Dateien oder ganze Ordner als ZIP packen. Hintergrundjobs laufen über eine persistente Queue. Im Shop startet die Verwaltung einen Katalogexport und bietet das fertige Archiv zum Download an.

[Integrationen, Hintergrundjobs und ausführbare Beispiele](docs/extensions.md)

## Einstiegspunkte

| Datei | Aufgabe |
| --- | --- |
| `shop/shop.wa` | Registrierung, Warenkorb, Preisregel, Bestellung, Produktverwaltung, Upload und Designaktionen |
| `shop/jobs.wa`, `shop/jobs.json` | Handler und Registrierung für Hintergrundjobs |
| `shop/views.wa` | Hero, FAQ und Infoseiten aus wiederverwendbaren Komponenten |
| `shop/http.wa` | HTTP-Verhalten beim Aufruf einer Seite |
| `shop/routes.json` | Benannte Routen, lokalisierte Pfade, Parameter, sichtbarer Header und HTTP-Header |
| `shop/messages.json` | Deutsche und englische Texte |
| `framework/` | Parser, Interpreter, Routing, Formulare, Datei- und Datenbankzugriffe, UI-Komponenten, Ereignisse und Live-Bindungen |
| `public/framework.css` | Designvariablen, Formulare, Menüs, Fenster, Panels, Buttons, Spinner und responsive Modi |
| `public/views.js` | Shopansichten und interaktive Formulare |
| `server/shop.mjs` | Serverseitige Shop-Dienste, Rollenprüfung und atomarer Checkout |
| `db/schema.ts`, `drizzle/` | Datenbankschema und Migration |
| `docs/reference.md` | Befehls- und Komponentenreferenz |

## Shop bedienen

Die Produktliste lässt sich nach Kategorie, Suchbegriff, Name und Preis filtern bzw. sortieren. Im Checkout entsteht eine persistente Testbestellung mit Preis-Snapshot und Bestellnummer. Mehrfache Übermittlung derselben Anforderung liefert dieselbe Bestellung. Es gibt keine Zahlungsabwicklung, Steuerberechnung, Bestandsreservierung oder Versandbuchung. Impressum, Bedingungen und Datenschutz beschreiben den privaten Demoshop und benötigen vor einem kommerziellen Einsatz Betreiberangaben und angepasste Texte.

Die gehostete Anmeldung erfolgt über ChatGPT. Die Shopregistrierung ergänzt ein Profil. Gäste können Produkte auswählen und den Warenkorb füllen. Die Bestellung erfordert eine Anmeldung. Ihr Warenkorb wird beim Anmelden mit dem Konto zusammengeführt. Bei einer privat veröffentlichten Site greift die Plattformanmeldung bereits vor dem Shop.

Das zweisprachige [Verwaltungsdashboard](docs/management.md) zeigt Bestellwerte, Bestellungen, Käufer und den durchschnittlichen Bestellwert. Zeiträume, Status und Suchbegriffe filtern auch Diagramme und Tabellen. Die Kundensuche öffnet das Konto und seine Bestellungen. Produktmetadaten, strukturierte Daten und mehrsprachige Sitemaps lassen sich über die [SEO-Konfiguration](docs/shop-seo.md) steuern.

Der [Lasttest mit 250 Produkten und 2.000 Käufern](docs/shop-scale.md) dokumentiert Browserübertragung, HTTPS-Durchsatz, Verwaltungsabfragen und wiederholte Checkouts.

Im Adminbereich lassen sich Produkte und DE/EN-Texte anlegen oder ändern, Bilder hochladen, Produkte ausblenden und Bestellstatus setzen. Im Layout-Editor lassen sich Name, Logo, Schrift, Palette, Radius, Abstände, Schatten, Seitenkopf, Fußbereich und Seitenmenü ändern. Die Vorschau reagiert auf die Eingaben. Speichern übernimmt das Design für den Shop.

## Worker selbst hosten

`npm run build` erzeugt `dist/server/index.js` und das portable Quellpaket `dist/webassembler.zip`. Die Konfiguration in `deploy/wrangler.example.toml` zeigt D1, R2 und das optionale Durable Object für instanzübergreifende WebSockets. Die SQLite-Migrationen liegen in `drizzle/`.

Ein portabler Worker ermittelt Nutzer ausschließlich aus einer signierten Cloudflare-Access-Assertion. Konfiguriere `WA_ACCESS_ISSUER` (Team-URL ohne abschließenden Schrägstrich), `WA_ACCESS_AUD` (AUD-Tag der Anwendung) und `SHOP_ADMIN_EMAIL`. Der Adapter prüft Signatur, Ablauf, Aussteller, Audience, Token-Typ, Nutzer-ID und E-Mail. Ohne Verifikationskonfiguration funktionieren öffentliche Seiten und Gastzugriffe. Der private Sites-Shop verwendet einen separaten Einstiegspunkt hinter seiner Plattformanmeldung. Die lokale Entwicklungsidentität `WA_DEV_EMAIL` ist auf Loopback beschränkt.

Mit `WA_LIVE` laufen die WebSockets des Worker-Shops in einem gemeinsamen Durable Object. Ohne Binding benachrichtigt der Worker seine lokalen Verbindungen und gleicht die gespeicherte Revision in sichtbaren Tabs alle sechs Sekunden ab. Der private Sites-Shop verwendet diesen Abgleich.

## Lizenz

WebAssembler und der Demo-Shop stehen unter der [MIT-Lizenz](LICENSE).
