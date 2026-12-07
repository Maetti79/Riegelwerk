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
