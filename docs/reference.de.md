# WebAssembler-Referenz für den Worker

[English](reference.md) · **Deutsch** · [Alle Handbücher](README.de.md)

Der eigenständige C++-Server und seine Operationen sind im [nativen Handbuch](native.de.md) beschrieben.

Eine Anweisung pro Zeile. Blöcke enden mit `end`. Mit `#` beginnen Kommentare. Ausdrücke kennen Zahlen, Zeichenketten, Listen, Booleans, `null`, Klammern, Memberzugriff und die Operatoren `+`, `-`, `*`, `/`, `==`, `!=`, `<`, `<=`, `>`, `>=`, `and`, `or`, `not`. `and` und `or` werten ihren rechten Ausdruck bei feststehendem Ergebnis nicht aus. Ein Aufruf bekommt ein Ausführungsbudget.

| Syntax | Bedeutung |
| --- | --- |
| `class Cart implements PricePolicy` | Klasse mit optionalen Interfaceverträgen |
| `interface PricePolicy` | Geforderte Methoden und Parameteranzahl deklarieren |
| `method total(items)` | Instanzmethode definieren |
| `new Cart()` | Objekt erzeugen und gegebenenfalls `init` aufrufen |
| `set self.name = name` | Feld der aktuellen Instanz schreiben |
| `let sum = 0`, `set sum = sum + 1` | Lokalen Wert setzen |
| `if valid then … else … end` | Zwei Ausführungspfade, jeweils auf eigenen Zeilen |
| `switch status`, `case "new"`, `default`, `end` | Wertabhängige Auswahl |
| `for each item in items` | Listenelemente durchlaufen |
| `while count < 10` | Bedingte Wiederholung |
| `return value` | Methode mit Ergebnis verlassen |

## Hostoperationen

Die Anwendung registriert Namensräume beim Erzeugen ihrer Laufzeit. Geschäftsregeln können nur Methoden der bereitgestellten Objekte aufrufen. Methoden für SQL, Dateien und Browserereignisse liegen in getrennten Hostadaptern.

| Aufruf | Wirkung |
| --- | --- |
| `db.read(collection, id)`, `db.list(collection)` | Datensätze einer deklarierten Collection lesen |
| `db.save(collection, id, data)`, `db.remove(collection, id)` | Datensatz schreiben oder entfernen |
| `file.read(path)`, `file.size(path)`, `file.list()` | Logische Datei, Größe oder Pfade lesen |
| `file.write(path, bytes, type)`, `file.remove(path)` | Datei im gebundenen Speicher verwalten |
| `form.check(schema, input)` | Serverseitige Feldregeln prüfen |
| `upload.save(file)` | Bildformat anhand der Bytes und Größenlimit prüfen, Datei speichern |
| `auth.admin()` | Fortsetzung auf das konfigurierte Administratorkonto beschränken |
| `http.header(name)`, `http.setHeader(name, value)` | Request-Header lesen und Response-Header setzen |
| `http.setStatus(code)`, `http.redirect(path, code)` | Status oder Weiterleitung derselben Origin setzen |
| `ui.text(target, value)`, `ui.visible(target, value)` | Gebundenes Element aktualisieren |
| `ui.open(target)`, `ui.close()`, `ui.go(path)` | Registriertes Fenster öffnen, schließen oder zu einer bekannten Route wechseln |

## Ansichten und CSS

Die Ansichtslaufzeit baut aus `ui.stack`, `ui.panel`, `ui.title`, `ui.headline`, `ui.label`, `ui.paragraph`, `ui.link` und `ui.disclosure` HTML. Geschäftsdaten werden beim Rendern maskiert. `shop/views.rgl` zeigt komplette Beispiele. `panel`, `stack`, `field`, `button`, `window`, `menu` und `spinner` bezeichnen dieselben Komponenten in Oberfläche und CSS. Die Standardfarben und Abstände stehen in `shop/design.json`. SVG-Symbole liefert `icon(name)`. Für Textsymbole gibt es `glyph.add`, `glyph.close`, `glyph.more`, `glyph.check` und `glyph.minus`.

Die Routenauflösung verwendet denselben Katalog auf Server und Client. `router.link("product", "de", {id:"arc"})` liefert `/de/objekt/arc`. `router.match` ermittelt Route, Sprache und Parameter. Pro Route können Header-Modus und Response-Header hinterlegt werden. Eine initiale Anfrage liefert HTML, CSS und die Clientlaufzeit. Links, Verlauf und Sprachwechsel verwenden echte URLs.

## Live-Verbindung

`/live` akzeptiert typisierte JSON-Nachrichten. `POST /api/action` bietet dieselben fachlichen Aktionen für den HTTP-Fallback. Der Client führt ausschließlich bekannte Befehle aus. Eine Aktion trägt eine Sequenznummer zur Zuordnung der Antwort. Der Checkout ergänzt einen persistent geprüften Anforderungsschlüssel.

```json
{"type":"action","seq":1,"name":"cart","input":{"id":"ripple","qty":2}}
```

Ein Produktdetail kann einen Feldwert abonnieren. Jede Verbindung erhält erst den aktuellen Wert und anschließend geänderte Werte. Nach einem Verbindungsabbruch meldet der Client sein Abonnement erneut an. Dieselbe Workerinstanz benachrichtigt verbundene Clients unmittelbar nach einer Änderung. Andere Instanzen gleichen die Datenbankrevision beim nächsten Synchronisationstakt ab. Aktuell prüft der Client sichtbare Tabs alle sechs Sekunden.

```json
{"type":"watch","field":{"model":"product","id":"ripple","field":"price","target":"product.price","lang":"de"}}
```

Anwendungsaktionen und abonnierbare Felder sind explizit registriert. Neue fachliche Operationen erhalten einen Eintrag in der Referenz, einen serverseitigen Handler und bei Bedarf eine Übersetzung. Zugriff auf fremde Bestellungen und administrative Funktionen wird serverseitig kontrolliert.

## Integrationen und Jobs

Die erweiterte Referenz beschreibt externe APIs, SOAP, JSON, AJAX, Shellprofile, Hintergrundjobs, Bildverarbeitung und ZIP-Archive. [Befehle und Beispiele](extensions.de.md)
