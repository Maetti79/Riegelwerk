<h1><a href="public/riegelwerk-logo.svg"><img src="public/riegelwerk-logo.svg" width="292" alt="Riegelwerk"></a></h1>

[English](README.md) · **Deutsch** · [Alle Handbücher](docs/README.de.md) · [Migrationsanleitung](docs/upgrade.de.md) · [Mitwirken](CONTRIBUTER.md#deutsch)

Riegelwerk ist ein **KI-first-Webframework** mit eigener Sprache (`.rgl`) und nativem C++20-Server. Entwickler legen fest, welche Operationen eine Anwendung ausführen darf. Ein KI-Coding-Agent kann gezielt eine Aktion finden und ändern, die Browser, HTTP-Clients und MCP-Agenten gemeinsam nutzen.

- **Post-Quanten-TLS 1.3 (ML-KEM-768).** Der native Server handelt die hybride Gruppe X25519MLKEM768 aus und verschlüsselt sensible Felder mit ML-KEM-768. [Post-Quanten-Anleitung](docs/post-quantum.de.md)
- **KI-first-Design.** Jede Geschäftsoperation ist eine benannte Aktion mit Zugriffsregel und Eingabeschema. Shop, HTTP-API und MCP-Agenten rufen denselben Handler auf. Ein Agent bedient den Shop deshalb mit denselben Rechten wie ein Mensch.
- **Freundlich zu KI-Coding-Agenten und Vibe-Codern.** Kleine `.rgl`-Methoden, ein Ort pro Geschäftsregel, ein Element-Inspektor, der zur genauen Methode und Übersetzung hinter einem Bedienelement führt, und [Arbeitsregeln für Agenten](AGENTS.de.md). Änderung beschreiben, vom Agenten umsetzen lassen, Diff prüfen.

**Projektstand.** Das Open-Source-Projekt ist eine Referenzimplementierung. Der Shop erfasst Demobestellungen. Automatisierte Tests und Messwerte sind veröffentlicht. Eine unabhängige Sicherheitsprüfung für den Produktivbetrieb ist bisher nicht dokumentiert. [Sicherheitsmeldungen und Kontakt](SECURITY.de.md)

**[Den vollständigen Demo-Shop selbst betreiben](docs/demo-shop.de.md)** mit sechs Beispielprodukten, fünf Sprachen, EUR und USD, Wertgutscheinen, Kundenkonten mit optionalen Passkeys, PDF-Rechnungen und Händlerverwaltung. Die Demo funktioniert ohne Zahlungs- und E-Mail-Zugangsdaten.

## Eine Aktion vom Shop bis zum MCP-Agenten

Im nativen Shop löst **In den Warenkorb** die Aktion `basket.add` aus. Ein HTTP-Client sendet `POST /api/v1/actions/basket.add`, ein MCP-Client verwendet `tools/call` mit `name: "basket.add"`. Alle drei übergeben `id`, `qty` und `key` und führen `Store.add` aus.

~~~rgl
  method add(input)
    form.check("add", input)
    let cart = shop.add(input)
    ui.text("cart.count", shop.count(cart))
    return cart
  end
~~~

Der [Aktionskatalog](shop/operations.json) gibt `basket.add` für Gäste frei. Die [RGL-Methode](shop/shop.rgl) prüft die Eingabe, ruft den registrierten Shopdienst auf und aktualisiert den Warenkorbzähler. Eine Wiederholung mit demselben Schlüssel zählt einmal. `order.place` erfordert ein angemeldetes Kundenkonto. Der [Element-Inspektor](docs/actions.de.md#element-inspektor) liefert einem Editor oder Agenten genau das Sprachfeld oder die laufende RGL-Methode hinter einem Bedienelement.

RGL führt geprüften Projektcode mit freigegebenen Hostfunktionen und einem Ausführungslimit aus. Eine freigegebene Funktion kann Daten ändern oder E-Mails senden. Entwickler prüfen diese Freigaben und setzen Berechtigungen im Host durch. Für KI-Änderungen zählen erfolgreich abgeschlossene Aufgaben, Regressionen und Tokens je akzeptierter Änderung. Der [Laufzeittest](docs/shop-scale.de.md) misst den Server. Bei 250 Produkten und 2.000 gespeicherten Käufern sank das HTML der Startseite auf Loopback von 131.060 auf 6.580 Bytes. Der größte Lauf verwendete 32 parallele Clients. [Arbeitsregeln für Mitwirkende und KI-Agenten](AGENTS.de.md)

## Laufzeit auswählen

| Laufzeit | Anmeldung | Speicher | Admin-Rolle |
| --- | --- | --- | --- |
| Nativer C++-Shop (Hauptlaufzeit) | Eigene Konten mit E-Mail/Passwort und optionalen Passkeys | Lokales SQLite und private Dateien | Bestehendes Konto per `rgl grant-admin` freischalten |
| Selbst gehosteter Cloudflare-Worker | Verifiziertes Cloudflare-Access-JWT | D1 für Datensätze, R2 für Dateien | Gespeichertes Admin-Flag, einmalig an das bestätigte Konto mit `SHOP_ADMIN_EMAIL` vergeben |
| Gehostete Demo auf ChatGPT Sites (Worker-Adapter) | E-Mail und Shop-Kennwort, optionaler Passkey für Kunden | D1 und R2 | Vorab eingerichtetes Betreiberkonto mit Admin-Flag und bestätigtem Passkey |

Die [gehostete Demo](https://riegelwerk.maetti79.chatgpt.site/de) läuft auf dem **Worker-Adapter**. Mit deinem persönlichen Demogutschein kannst du eine Testbestellung aufgeben. [In der gehosteten Demo bestellen](docs/demo-shop.de.md#in-der-gehosteten-demo-bestellen)

Gäste finden **Anmelden** in der Kopfzeile und im mobilen Menü. Auf der [Anmeldeseite der Demo](https://riegelwerk.maetti79.chatgpt.site/de/anmelden) kannst du unter **Passwort vergessen?** mit deinem einmaligen Wiederherstellungscode ein neues Shop-Kennwort setzen. Bewahre den Code bei der Registrierung auf.

Der vollständige Shop ohne Node.js läuft auf dem nachfolgend beschriebenen nativen Server. Dessen [API- und MCP-Aktionen](docs/actions.de.md) gehen über die lesenden MCP-Inspektorwerkzeuge der gehosteten Demo hinaus.

## Riegelwerk-Shop nativ starten

**Voraussetzungen für einen öffentlichen Listener.** Der Schnellstart bindet an Loopback. Das Binden an andere Adressen erfordert TLS 1.3, die Gruppe X25519MLKEM768 (oder `--tls-key-exchange preferred` für ältere Clients) und `--sandbox PROJEKT`. Die Sandbox lehnt root ab und benötigt Landlock ABI 3 oder neuer (im Upstream-Kernel ab Linux 6.2, mit aktiviertem Landlock). Das schreibgeschützte Projekt muss außerhalb von `/tmp` und `/uploads` liegen. Das private Datenverzeichnis lässt sich per `--data` oder `database.directory` wählen. Im Sandboxbetrieb muss es ein Unterverzeichnis von `/uploads` oder `/tmp` sein. Die mitgelieferte systemd-Unit verwendet `/uploads/private` und ein dienstprivates `/tmp`. [Betriebshandbuch](docs/operations.de.md) · [Sandbox-Implementierung](native/sandbox.cpp) · [ABI-Tabelle des Kernels](https://man7.org/linux/man-pages/man7/landlock.7.html#VERSIONS)

Der vollständige Referenzshop läuft im C++-Prozess. Kundenkonten mit optionalem Passkey, Warenkorb, Bestellung, Rechnung, SMTP-Jobs und Layout-Editor verwenden SQLite. Frontend, API und MCP teilen sich die benannten Shop-Aktionen. Ein Gast kann einkaufen und muss sich vor dem Bestellen anmelden oder registrieren.

Installiere die Systempakete aus dem [Betriebshandbuch](docs/operations.de.md), dann:

```sh
make -j2
private=$(mktemp -d)
./build/rgl keys init "$private/keys"
export RGL_KEY_DIR="$private/keys"
./build/rgl serve shop/app.json --port 8080 --data "$private/data"
```

Shop unter `/de` und `/en`, Komponenten unter `/de/komponenten` und `/en/components`. Der Produktkatalog bietet Suche, Filter, Sortierung sowie Karten- und Tabellenansicht. Die interaktive Testseite zeigt Formularzustände, Spinner, Modals, Tour, Drag-and-drop, Galerie, QR-Code sowie Kamera- und Audiosteuerung.

[API und MCP](docs/actions.de.md) · [TLS, Dateisandbox, Schlüssel und SMTP](docs/operations.de.md) · [Sprache und Editor](docs/language.de.md) · [Demo-Shop](https://riegelwerk.maetti79.chatgpt.site/de) · [Komponenten im Shop](https://riegelwerk.maetti79.chatgpt.site/de/komponenten) · [Komponenten für eigene RGL-Anwendungen](docs/components.de.md)

## Riegelwerk-Shop mit dem Worker-Adapter starten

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
node scripts/rgl.mjs check shop/shop.rgl
node scripts/rgl.mjs run shop/shop.rgl CartPrice.total '[[{"price":3400,"qty":2}]]'
```

Die letzte Zeile ergibt `6800` Cent. Für lokale Entwicklung mit Adminrechten lassen sich `RGL_DEV_EMAIL` und `SHOP_ADMIN_EMAIL` vor dem Start auf dieselbe lokale Testadresse setzen. Die Entwicklungsidentität gilt ausschließlich im lokalen Adapter. Die gehostete Demo prüft vor jedem Zugriff auf die Verwaltung die Shopsitzung und einen bestätigten Passkey.

## Integrationen

SOAP, Medienaufnahme und -konvertierung, PDF-Rechnungen, SMTP und der Katalogexport demonstrieren die Möglichkeiten von Hostfunktionen. Das Aktionsmodell selbst besteht aus benanntem Vertrag, Zugriffsregel und Handler. Mehrere Integrationen sind heute in den Builds gebündelt. [Integrationen, Hintergrundjobs und ausführbare Beispiele](docs/extensions.de.md)

## Einstiegspunkte

| Pfad | Einstieg für |
| --- | --- |
| [`shop/app.json`](shop/app.json) | Manifest des nativen Shops. Verknüpft RGL-Quellen, Routen, Aktionsverträge, Jobs und freigegebene öffentliche Dateien. |
| [`shop/operations.json`](shop/operations.json) und [`shop/shop.rgl`](shop/shop.rgl) | Aktionsnamen, Zugriffsregeln, Eingabeschemata und die gemeinsamen Methoden für Shop, HTTP-API und natives MCP. |
| [`native/`](native/) | C++-Server und Sprachimplementierung. Einstieg über [`main.cpp`](native/main.cpp), [`parser.cpp`](native/parser.cpp), [`vm.cpp`](native/vm.cpp) und [`http.cpp`](native/http.cpp). |
| [`native/shop_store.cpp`](native/shop_store.cpp) und [`native/shop_accounts.cpp`](native/shop_accounts.cpp) | SQLite-Operationen für Warenkorb, Bestellungen und Konten im nativen Shop. [`admin_reports.cpp`](native/admin_reports.cpp) enthält die Auswertungen. |
| [`conformance/`](conformance/) | Gemeinsame Sprachtestfälle für beide Interpreter. |
| [`shop/`](shop/) und [`public/shop/`](public/shop/) | RGL-Ansichten und HTTP-Regeln, Routen, Texte in fünf Sprachen, Jobs und Browseransichten. [`public/framework.css`](public/framework.css) definiert die Oberflächenelemente. |
| [`framework/`](framework/), [`server/shop.mjs`](server/shop.mjs) und [`drizzle/`](drizzle/) | Worker-Vergleichsimplementierung, Shop-Speicheradapter und D1-Migrationen. [Worker-Referenz](docs/reference.de.md) |

## Shop bedienen

Die Produktliste lässt sich nach Kategorie, Suchbegriff, Name und Preis filtern bzw. sortieren. Im Checkout entsteht eine persistente Testbestellung mit Preis-Snapshot und Bestellnummer. Mehrfache Übermittlung derselben Anforderung liefert dieselbe Bestellung. Der native Shop unterstützt Wertgutscheine und einmalige Kartenzahlungen in EUR und USD über [Stripe Checkout](docs/payments.de.md). Der Betreiber konfiguriert Versandpauschalen und Steuerbehandlung. Bestandsreservierung und Versandbuchung erfordern separate Integrationen. Impressum, Bedingungen und Datenschutz beschreiben den privaten Demoshop und benötigen vor einem kommerziellen Einsatz Betreiberangaben und angepasste Texte.

Gäste können ihren Warenkorb vor der Anmeldung füllen. Beim Anmelden wird der Gastwarenkorb mit dem Kundenkonto zusammengeführt. Bei der privat veröffentlichten Demo erfolgt die Zugangskontrolle durch die Plattform bereits vor dem Aufruf des Shops.

Das mehrsprachige [Verwaltungsdashboard](docs/management.de.md) zeigt Bestellwerte, Bestellungen, Käufer und den durchschnittlichen Bestellwert. Zeiträume, Status und Suchbegriffe filtern auch Diagramme und Tabellen. Die Kundensuche öffnet das Konto und seine Bestellungen. Produktmetadaten, strukturierte Daten und mehrsprachige Sitemaps lassen sich über die [SEO-Konfiguration](docs/shop-seo.de.md) steuern.

Der [Lasttest mit 250 Produkten und 2.000 Käufern](docs/shop-scale.de.md) dokumentiert Browserübertragung, HTTPS-Durchsatz, Verwaltungsabfragen und wiederholte Checkouts.

Im Adminbereich lassen sich Produkte und Übersetzungen anlegen oder ändern, Bilder hochladen, Produkte ausblenden und Bestellstatus setzen. Im Layout-Editor lassen sich Name, Logo, Schrift, Palette, Radius, Abstände, Schatten, Seitenkopf, Fußbereich und Seitenmenü ändern. Die Vorschau reagiert auf die Eingaben. Speichern übernimmt das Design für den Shop.

## Worker selbst hosten

`npm run build` erzeugt `dist/server/index.js` und das portable Quellpaket `dist/riegelwerk.zip`. Die Konfiguration in `deploy/wrangler.example.toml` zeigt D1, R2 und das optionale Durable Object für instanzübergreifende WebSockets. Die SQLite-Migrationen liegen in `drizzle/`.

Ein portabler Worker verwendet standardmäßig signierte Cloudflare-Access-Assertions. Mit der [Konfiguration für Shop-Konten](docs/operations.de.md#shop-konten-auf-dem-worker) kannst du den Worker mit E-Mail und Kennwort betreiben. Konfiguriere `RGL_ACCESS_ISSUER` (Team-URL ohne abschließenden Schrägstrich), `RGL_ACCESS_AUD` (AUD-Tag der Anwendung) und `SHOP_ADMIN_EMAIL`. Der Adapter prüft Signatur, Ablauf, Aussteller, Audience, Token-Typ, Nutzer-ID und E-Mail. Ohne Verifikationskonfiguration funktionieren öffentliche Seiten und Gastzugriffe. Die Sites-Demo verwendet einen separaten Einstiegspunkt mit eigenen Shop-Konten. Die lokale Entwicklungsidentität `RGL_DEV_EMAIL` ist auf Loopback beschränkt.

Wende vor einem Worker-Update die D1-Migrationen aus `drizzle/` an. Für Liefer- und Rechnungsadressen benötigt der Worker das Secret `RGL_PROFILE_KEY`. Erzeuge dafür 32 zufällige Bytes und kodiere sie als Base64url ohne Füllzeichen. Behalte den Schlüssel bei Updates, damit gespeicherte Adressen lesbar bleiben. Der native Server nutzt seinen eigenen Schlüsseltresor.

Mit `RGL_LIVE` laufen die WebSockets des Worker-Shops in einem gemeinsamen Durable Object. Ohne Binding benachrichtigt der Worker seine lokalen Verbindungen und gleicht die gespeicherte Revision in sichtbaren Tabs alle sechs Sekunden ab. Der private Sites-Shop verwendet diesen Abgleich.

## Lizenz

Riegelwerk und der Demo-Shop stehen unter der [MIT-Lizenz](LICENSE). Die mitgelieferten Schriften [Inter](docs/inter-OFL.txt) und [JetBrains Mono](docs/jetbrains-mono-OFL.txt) verwenden die SIL Open Font License 1.1. Die [Lizenzhinweise zum QR-Generator](docs/qr-license.txt) enthalten die MIT-Lizenz von Kazuhiko Arase und die Apache-2.0-Distributionslizenz von `qrcode-terminal`.
