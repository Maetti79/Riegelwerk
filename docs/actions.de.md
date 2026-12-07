# Aktionen, Ereignisse und Tasks

[English](actions.md) · **Deutsch** · [Alle Handbücher](README.de.md)

Der native Shop registriert seine öffentlichen Operationen in `shop/operations.json`. Jede Operation hat einen stabilen Namen, eine Zugriffsregel, einen Handler und ein Eingabeschema. Die Ansichten, der HTTP-Endpunkt und MCP verwenden dieselbe Registrierung und dieselben Transaktionen. Die .rgl-Methode `Store.checkout` prüft den Kundenstatus zusätzlich vor dem Lesen der Bestellpositionen.

| Operation | Wer | Ergebnis |
| --- | --- | --- |
| `products.list` | Gast | Sichtbare Produkte mit Preisen in Cent |
| `basket.add` | Gast | Fügt eine Menge hinzu. Für jeden neuen Vorgang eine neue UUID als `key` verwenden. Wiederholung mit derselben UUID zählt einmal. |
| `basket.get`, `basket.set` | Gast | Eigener Warenkorb. Null als Menge entfernt einen Artikel. |
| `account.register`, `account.login`, `account.logout` | Gast oder Konto, je nach Vorgang | Registrierung oder Anmeldung rotiert die Sitzung und übernimmt den Gastwarenkorb. |
| `order.place` | Angemeldeter Kunde | Bestellnummer, auch bei Wiederholung desselben Checkout-Schlüssels |
| `events.list` | Gast oder Kunde | Persistente öffentliche und eigene Ereignisse, maximal 100 nach `after`. Der zurückgegebene Cursor dient zum Weiterlesen. |
| `invoice.get`, `invoice.email` | Kunde, eigene Bestellung | PDF-Link oder ID des Versandjobs. Der Empfänger ist die im Konto gespeicherte Adresse. |
| `catalog.export`, `task.get` | Administration, beim Versandstatus auch Auftragseigentümer | Export als dauerhafter Task, Status abfragen |
| `recording.start/append/finish/list/delete` | Kunde, eigene Aufnahmen | Geordnete Übertragung, Konvertierung, privater Download und Löschung |
| `passkey.enroll/options/verify`, `account.complete` | Je nach Schritt Konto oder begonnene Anmeldung | Gerätebestätigung und Abschluss der ursprünglichen Sitzung |

Ereignisse wie `basket.updated`, `account.registered` und `order.placed` werden zusammen mit dem jeweiligen Geschäftsvorgang in SQLite festgeschrieben. Eine abgebrochene Transaktion hinterlässt kein Bestellereignis. Ein Task darf später fertig werden. Der Export liefert sofort eine ID, während die Queue das Archiv erstellt.

## HTTP

`GET /api/v1/actions` liefert die Verträge. `POST /api/v1/actions/NAME` erhält ein JSON-Objekt und liefert `value` und gegebenenfalls Browserbefehle. Cookies über alle Schritte behalten und nach jeder Rotation aktualisieren. API-Clients können eine bereits ausgestellte Sitzung auch im Bearer-Header übergeben. Ein anonymer Checkout liefert HTTP 401 und die möglichen nächsten Aktionen. Für Passwörter Eingabeaufforderungen oder einen Secret Store verwenden.

```sh
base=http://127.0.0.1:8080
jar=$(mktemp)
curl -sS -c "$jar" -b "$jar" -H 'Content-Type: application/json' \
  -d '{}' "$base/api/v1/actions/products.list"
curl -sS -c "$jar" -b "$jar" -H 'Content-Type: application/json' \
  -d '{"id":"ripple","qty":1,"key":"65876a8c-f2d3-4438-a49c-46cb0d625791"}' \
  "$base/api/v1/actions/basket.add"
```

`account.register` nimmt `name`, `email` und `password`. Nach erfolgreicher Registrierung ist der Kunde angemeldet. `account.login` nimmt `email` und `password`. Bei aktiviertem Passkey enthält die Antwort `signed: false`, ein kurzlebiges Ticket und eine `verificationUrl`. Die Benutzerin öffnet die Adresse und bestätigt den Passkey. Der anfragende Client ruft dann mit seiner ursprünglichen Sitzung `account.complete` auf. PDF und Aufnahmen werden über authentifizierte Downloads ausgeliefert.

## MCP

Der native Endpunkt `POST /mcp` beherrscht JSON-RPC-Initialisierung, `ping`, `tools/list` und `tools/call`. Er antwortet mit JSON. Clients senden die Accept-Typen `application/json, text/event-stream`. Die Versionen 2025-03-26, 2025-06-18 und 2025-11-25 sind für diese Methoden implementiert. Die Shop-Tasks sind über die benannten Shop-Tools abrufbar.

Für Desktop-Clients startet das gleiche Binary einen lokalen stdio-Client. Er verbindet sich mit dem Shop, behält Cookies im Speicher und prüft bei HTTPS das Zertifikat. Beispielkonfiguration:

```json
{"mcpServers":{"riegelwerk":{"command":"/opt/riegelwerk/build/rgl","args":["mcp","https://shop.example.org"]}}}
```

Die beiden Secrets `RGL_MCP_EMAIL` und `RGL_MCP_PASSWORD` im Prozesskontext dieses Clients hinterlegen. Erst der ausdrückliche Aufruf von `account.register` (Argument `name`), `account.login` oder `passkey.enroll` sendet sie im TLS-geschützten Authorization-Header. Gäste können ohne Zugangsdaten beginnen. Ein direkter HTTP-MCP-Client benötigt für einen mehrstufigen Einkauf einen Cookie-Speicher oder eine zuvor ausgestellte Shop-Sitzung. Ein MCP-Host mit ausschließlicher OAuth-Unterstützung benötigt eine gesonderte OAuth-Anbindung. Der integrierte stdio-Client funktioniert ohne Node.

[Protokoll und Transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

## Eigene native RGL-Anwendungen

Auch ein Manifest ohne Shop bekommt HTTP-API, WebSocket und MCP. Jede Operation unter `actions` verweist auf eine RGL-Methode mit einem Eingabeobjekt. Optional beschreibt `actionInfo` den Zweck, die Art und die Zugriffsregel. `access: "admin"` setzt die Rollenprüfung vor allen drei Transporten durch. Der Handler prüft die fachlichen Felder. Das Beispiel `examples/catalog/app.json` veröffentlicht `quote` und schützt seine Preisänderung und Exporte.

## Element-Inspektor

Im Footer führt **Entwickler** zur Entwicklerseite. Dort startet **Element auswählen** den Inspektionsmodus. Die Umrandung kennzeichnet registrierte Elemente. Ein Klick oder Enter auf dem fokussierten Element öffnet dessen Kontext. Die ursprüngliche Aktion wird im Auswahlmodus unterdrückt. **Textfeld** zeigt den Eintrag in der ausgewählten Shop-Sprache aus `shop/messages.json`. **RGL-Methode** zeigt den kompilierten Methodennamen, den relativen Pfad, die einsbasierten Zeilennummern und den passenden Quellausschnitt. **Kontext kopieren** übernimmt die Auswahl für einen Editor oder KI-Auftrag.

| Werkzeug | Beispielargumente | Antwort |
| --- | --- | --- |
| `element.list` | `{"lang":"de"}` | IDs, Seiten und Beschriftungen der registrierten Elemente |
| `element.inspect` | `{"id":"product.add","lang":"de","part":"text"}` | Ein Sprachfeld mit Pfad, Schlüssel und Wert |
| `element.inspect` | `{"id":"product.add","lang":"de","part":"logic"}` | Nur die zugehörige Methode der laufenden Version. Im nativen Shop standardmäßig nur für Administratoren |

Die beiden Abfragen stehen unter `POST /api/v1/actions/NAME` und über MCP `tools/call` zur Verfügung. Quelltext kann private Geschäftsregeln enthalten. Der native Shop liefert `part: "logic"` daher nur an Administratoren und beantwortet andere Anfragen mit 403 `adminOnly`. Um den Quelltext wie in der offenen Demo allen Besuchern zu zeigen, setze `"inspector": {"publicSource": true}` in der privaten Konfiguration. Beim selbst gehosteten C++-Shop ist der Kaufen-Handler `Store.add`, beim Worker `Store.cart`. Der Worker veröffentlicht unter `POST /mcp` die beiden Inspektor-Werkzeuge. Schreibende Quelltextänderungen erfolgen im Projekt-Checkout. Ein Übersetzungsschlüssel kann von weiteren Ansichten verwendet werden.

Für ein eigenes Element eine stabile ID in `shop/elements.json` mit Seite, Sprachschlüssel und öffentlicher Methode registrieren. Die optionale Eigenschaft `workerMethod` benennt den abweichenden Handler im Worker. Dieselbe ID kommt als `data-rgl-element` an den tatsächlichen Auslöser. In einer .rgl-Ansicht akzeptiert `ui.link` die ID als viertes Argument. Die Auswahl der Methoden erfolgt aus dem kompilierten Programm beim Start. Der Client übergibt eine registrierte ID.
