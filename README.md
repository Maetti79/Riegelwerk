# WebAssembler · Formwerk

Ein ausführbares Webframework mit zweisprachigem Designshop. Die Sprache verwendet kurze Namen wie `db.read`, `file.size` und `ui.text`. Die erste Seite kommt als HTML mit CSS. Danach verarbeitet der Server benannte Aktionen über WebSocket. Das Frontend erhält Ergebnisse und UI-Befehle. Bei unterbrochener Verbindung verwendet es HTTP und gleicht den Katalog beim Wiederverbinden ab.

## Lokal starten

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

## Neu in 0.2.0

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

Die gehostete Anmeldung erfolgt über ChatGPT. Die Shopregistrierung ergänzt ein Profil. Gäste können in einer für Gäste erreichbaren Installation einkaufen. Ihr Warenkorb wird beim Anmelden mit dem Konto zusammengeführt. Bei einer privat veröffentlichten Site greift die Plattformanmeldung bereits vor dem Shop.

Im Adminbereich lassen sich Produkte und DE/EN-Texte anlegen oder ändern, Bilder hochladen, Produkte ausblenden und Bestellstatus setzen. Im Layout-Editor lassen sich Name, Logo, Schrift, Palette, Radius, Abstände, Schatten, Seitenkopf, Fußbereich und Seitenmenü ändern. Die Vorschau reagiert auf die Eingaben. Speichern übernimmt das Design für den Shop.

## Auslieferung

`npm run build` erzeugt einen einzelnen Worker in `dist/server/index.js` sowie das portable Quellpaket `dist/webassembler.zip`. Der Worker erwartet `DB` (D1), `BUCKET` (R2) und `SHOP_ADMIN_EMAIL`. Das Quellpaket enthält Anwendung, Framework, Bilder, Dokumentation und Tests. Private Konfiguration und Kundendaten liegen außerhalb des Pakets. Der lokale Start funktioniert unabhängig von der Hostingplattform.

## Lizenz

WebAssembler und die Formwerk-Beispielanwendung stehen unter der [MIT-Lizenz](LICENSE).
