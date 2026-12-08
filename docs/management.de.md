# Shopverwaltung

[English](management.md) · **Deutsch** · [Alle Handbücher](README.de.md)

Eine freigeschaltete Admin-Sitzung öffnet die Verwaltung unter `/de/verwaltung` beziehungsweise `/en/admin`. Die Startansicht zeigt die Summe der Bestellwerte, die Anzahl der Bestellungen und unterschiedlichen Käufer sowie den durchschnittlichen Bestellwert. Alle Geldwerte beruhen auf den gespeicherten Positionspreisen zum Bestellzeitpunkt. Die Demo erfasst Bestellungen und ihren Bearbeitungsstatus.

Im nativen Shop lassen sich Verkäufe in EUR und USD getrennt auswerten. Im Livebetrieb zählt nur der Umsatz bezahlter Live-Bestellungen. Die Navigation bündelt Auswertung, Verkauf, Sortiment und Einstellungen. [Shop einrichten und einen Gutschein testen](demo-shop.de.md)

## Recherchieren

Zeitraum, Bestellstatus und Suchbegriff gelten gemeinsam für Kennzahlen, Diagramme und Bestelltabelle. Beide Datumsgrenzen sind inklusive und beziehen sich auf UTC. Für Zeiträume bis einschließlich 93 Tagen mit zwei gesetzten Grenzen liefert das Berichtsmodell Tageswerte, sonst Monatswerte. Leere Datumsfelder umfassen den gesamten Bestand. Die präzisen Zeitwerte sind beim Diagramm als Tabelle zugänglich.

Die Bestellsuche akzeptiert Teile der Nummer, Kundenkennung, des Namens oder der E-Mail-Adresse. Eine separate Kundensuche umfasst auch registrierte Shopprofile ohne Bestellung. Der gehostete Shop berücksichtigt zusätzlich angemeldete Käufer, die vor dem Anlegen ihres optionalen Shopprofils bestellt haben. Jede Ergebnisseite enthält bis zu 20 Einträge.

Der Kundenname führt zur Kontaktansicht und den letzten zehn Bestellungen. Bei längeren Verläufen lässt sich die komplette Bestelltabelle auf diesen Kunden filtern. Die einzelne Bestellung zeigt den bestellten Artikel, Menge, Einzelpreis, Positionssumme, Lieferadresse und Bearbeitungsstatus. Der Statuswähler bietet „Eingegangen“, „Vorbereitet“ und „Abgeschlossen“ an.

## Aktionen

| Aktion | Eingabe | Ergebnis |
| --- | --- | --- |
| `admin.dashboard` | Optional `from`, `to`, `q`, `status`, `customerId`, `page` | Kennzahlen, Zeitreihe, Statusverteilung und Bestellseite |
| `admin.customers` | Optional `q`, `page` | Durchsuchbares Kundenverzeichnis |
| `admin.customer` | `id` | Kontakt, Summen und aktuelle Bestellungen |
| `admin.order` | `id` | Historische Bestellpositionen und Lieferdetails |
| `admin.products` | Optional `q`, `page` | Aktive und ausgeblendete Produkte zur Bearbeitung |

Alle fünf Abfragen werden im Riegelwerk-Programm `shop/shop.rgl` durch `auth.admin()` geschützt. Der native Handler prüft die Berechtigung auch vor dem Zugriff auf die Daten. HTTP verwendet `POST /api/v1/actions/<aktion>`. Die native MCP-Laufzeit verwendet denselben Aktionskatalog und dieselben Berechtigungen. Private HTML- und JSON-Antworten tragen `Cache-Control: private, no-store`.

Für historische Auswertungen entschlüsselt der C++-Server Bestell- und Kontodaten innerhalb des Prozesses. Ein begrenzter Speicher für bis zu 8.192 Auszüge verwendet einen Fingerabdruck des verschlüsselten Datensatzes. Geänderte Datensätze werden neu gelesen. Detaillierte Lieferadressen werden bei der Einzelabfrage entschlüsselt. Die Datenbank erhält keine zusätzliche unverschlüsselte Kopie der Kontakte oder Bestellungen.

<a name="sortiment-und-lieferung"></a>

## Währungen, Steuerklassen, Lagerbestand und digitale Produkte

Diese Funktionen gehören zum nativen Shop. Der Worker-Adapter bietet weiterhin EUR und USD mit einem Steuersatz.

**Währungen.** Unter **Versand und Steuern** wählst du die angebotenen Währungen: EUR, USD, GBP, CHF, SEK, DKK, NOK, PLN oder CZK. Jede bekommt eine eigene Versandpauschale. Ein Produkt braucht in jeder Währung, in der es erscheinen soll, einen Preis. Kunden sehen nur die angebotenen Währungen. Ein Produkt ohne Preis in der gewählten Währung fehlt in den Listen und kann nicht bestellt werden. Kartenzahlungen laufen in der Währung der Bestellung, mit dem Mindestbetrag von Stripe für diese Währung.

**Steuerklassen.** Mit **Preise enthalten MwSt.** legst du bis zu 20 Steuerklassen an, jeweils mit Kennung, Steuersatz und Bezeichnungen in fünf Sprachen. Die erste Klasse ist der Normalsatz und gilt auch für den Versand. Im Produkt-Editor ordnest du jedem Produkt eine Klasse zu. Bestellübersicht und Rechnung weisen die MwSt. je Steuersatz aus. Wertgutscheine sind ein Zahlungsmittel und mindern die Bemessungsgrundlage nicht. Eine Klasse, die noch ein Produkt verwendet, lässt sich nicht entfernen.

**Lagerbestand.** Lass **Lagerbestand** leer, wenn die Ware unbegrenzt verfügbar ist. Mit einer Zahl legt der Shop nicht mehr in den Warenkorb, als vorhanden ist, und reserviert die Menge bei der Bestellung. Läuft eine Kartenzahlung ab oder wird sie abgebrochen, kehrt die Menge in den Bestand zurück. Produktseiten zeigen ab fünf Stück „Nur noch N verfügbar“ und bei null „Ausverkauft“.

**Digitale Produkte.** Stelle **Produktart** auf **Digital** und lade die Datei hoch (bis 64 MiB). Die Datei liegt verschlüsselt in der Datenbank. Bestellungen mit ausschließlich digitaler Ware haben keine Versandkosten. Sobald eine Bestellung abgeschlossen ist (eine Demobestellung sofort, eine Kartenzahlung nach Bestätigung durch Stripe), findet der Käufer den Download auf seiner Kontoseite. Der Link funktioniert nur im Konto des Käufers, für die unter **Versand und Steuern** eingestellte Zahl an Tagen und Downloads (standardmäßig 7 Tage und 5 Downloads). Das Fortsetzen eines Downloads mit einem Byte-Bereich zählt nicht erneut. Auch digitale Produkte lassen sich über den Lagerbestand begrenzen, etwa als nummerierte Auflage.

| Aktion | Zugriff | Eingabe | Ergebnis |
| --- | --- | --- | --- |
| `file.start` | Admin | `name`, `size` in Byte | Upload-ID und `chunkSize` |
| `file.append` | Admin | `id`, `seq` ab 0, `data` als Base64 von höchstens `chunkSize` Byte | Nächste erwartete `seq`; ein wiederholtes Stück wird akzeptiert |
| `file.finish` | Admin | `id` | Die fertige Datei. Verweise im Produkt mit `download` darauf |
| `file.list` | Admin | – | Hochgeladene Dateien |
| `downloads.list` | Kunde | – | Downloads des Kunden mit Restanzahl, Ablauf und URL |

Ein KI-Agent lädt Dateien über MCP mit denselben drei Aufrufen hoch. `product.save` akzeptiert die optionalen Felder `type` (`physical` oder `digital`), `stock` (Ganzzahl oder `null` für unbegrenzt), `taxClass`, `prices` (zum Beispiel `{"CHF": 4200}`) und `download`. Felder, die ein älterer Client nicht sendet, behalten ihren gespeicherten Wert.

<a name="shop-texte-und-kontakt"></a>

## Shop-Texte und Kontaktnachrichten

**Shop-Texte** (nativer Shop) ersetzen die eingebauten Texte pro Sprache: Überzeile, Titel, kursiver Titel und Einleitung der Startseite, den Untertitel in der Fußzeile und die Einleitung der Kontaktseite. Auch das Bild der Startseite lässt sich austauschen. Leere Felder zeigen den Standardtext. Shopname und Logo stellst du im Layout-Editor ein. Impressum, AGB, Datenschutz und Cookie-Texte bleiben unter **Rechtstexte**. Suchmaschinen sehen die geänderten Texte in Seitentitel und Beschreibung.

Die **Kontaktseite** (`/de/kontakt`, `/en/contact`) zeigt Firma, Anschrift und E-Mail aus den Händlerdaten. Im nativen Shop enthält sie zusätzlich ein Formular. Nachrichten werden verschlüsselt gespeichert und erscheinen unter **Nachrichten**. Dort antwortest du per E-Mail, markierst sie als erledigt oder löschst sie. Ein verstecktes Feld fängt einfache Bots ab, und jede Quelladresse kann 20 Nachrichten in fünf Minuten senden.

| Aktion | Zugriff | Eingabe | Ergebnis |
| --- | --- | --- | --- |
| `contact.send` | Gast | `name`, `email`, `message` (10–4.000 Zeichen), optional `lang` | `{"received": true}` |
| `contact.list` | Admin | Optional `state`: `open` (Standard) oder `all` | Nachrichten, neueste zuerst |
| `contact.update` | Admin | `id`, `state`: `new`, `done` oder `deleted` | `true` |

`merchant.save` akzeptiert `content` mit den Schlüsseln `heroSmall`, `heroTitle`, `heroItalic`, `heroText`, `footerLine` und `contactIntro`, jeweils als Objekt mit Texten pro Sprache, sowie `heroImage` als Bildpfad.
