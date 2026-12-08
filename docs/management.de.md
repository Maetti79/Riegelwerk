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

## E-Mails, Passwort-Reset und Bestellablauf

Der native Shop schreibt jede Kundenmail in derselben Transaktion wie die gemeldete Änderung in einen verschlüsselten **Postausgang**. Ein Hintergrund-Worker stellt sie per SMTP mit TLS 1.3 zu. Eine zurückgerollte Änderung verschickt nie eine Nachricht, und eine Nachricht übersteht einen Neustart oder einen SMTP-Ausfall: Die Zustellung wird sechsmal mit wachsenden Pausen wiederholt. Ohne `smtp`-Einstellungen bleiben Nachrichten **zurückgehalten** und lassen sich später unter **Postausgang** senden. Jede Nachricht trägt `Auto-Submitted: auto-generated`, den Shopnamen als Absendernamen und einen nach RFC 2047 kodierten Betreff.

| Nachricht | Wird gesendet, wenn | Platzhalter |
| --- | --- | --- |
| Registrierung: E-Mail bestätigen | sich jemand registriert oder einen neuen Link anfordert | `name`, `shop`, `link` |
| Passwort zurücksetzen | jemand für eine registrierte Adresse einen Reset anfordert | `name`, `shop`, `link`, `minutes` |
| Bestellbestätigung (mit Rechnungs-PDF) | eine Demo- oder Gutscheinbestellung eingeht oder Stripe die Zahlung bestätigt | `name`, `shop`, `order`, `items`, `total`, `link` |
| Stornierung | ein Admin die Bestellung storniert | `name`, `shop`, `order`, `total`, `reason`, `link` |
| Versandbestätigung | ein Admin die Bestellung als versandt markiert | `name`, `shop`, `order`, `carrier`, `tracking`, `link` |
| Rücksendung eingegangen | ein Admin die Rücksendung erfasst | `name`, `shop`, `order`, `link` |
| Erstattung | eine Erstattung gelingt | `name`, `shop`, `order`, `amount`, `link` |
| Kontaktanfrage (an dich) | jemand das Kontaktformular nutzt; geht an die Kontakt-E-Mail aus den Händlerangaben | `name`, `email`, `message`, `shop` |

Unter **E-Mails** bearbeitest du Betreff und Text jeder Nachricht pro Sprache als reinen Text mit `{{Platzhaltern}}`, siehst eine Vorschau mit Beispielwerten und stellst mit leeren Feldern den Standardtext wieder her. Unbekannte Platzhalter und Zeilenumbrüche im Betreff werden abgelehnt, damit eine Vorlage keine Mail-Header einschleusen kann. Unter **Rechnungsvorlage** legst du pro Sprache Titel, Einleitung und Fußzeile (etwa die Bankverbindung) fest und lädst ein Beispiel-PDF.

**Bestellmails gehen nur an bestätigte Postfächer.** Die Registrierungsmail enthält einen Bestätigungslink; ihn zu öffnen oder ein Passwort-Reset abzuschließen bestätigt die Adresse. Bis dahin erhält ein Konto nur Bestätigungs- und Reset-Mails. So kann niemand über den Shop Mails an fremde Adressen schicken. Die Kontoseite erinnert daran und bietet einen neuen Link an.

**Passwort-Reset.** Die Antwort auf eine Anfrage ist gleich, ob die Adresse ein Konto hat oder nicht. Jede Quelle darf 10-mal, jede Adresse 3-mal in fünf Minuten anfragen. Der Link gilt 60 Minuten und funktioniert einmal. Das neue Passwort meldet das Konto auf allen Geräten ab, hebt eine Sperre nach Fehlversuchen auf und bestätigt das Postfach. Links stehen im URL-Fragment (`#…`), das Browser nie an einen Server senden, und die zugestellte Kopie im Postausgang behält nur Empfänger und Betreff.

**Bestellablauf.** Das Bestelldetail in der Verwaltung bietet die nächsten Schritte:

- **Versenden**: eine bezahlte Bestellung mit optionalem Versanddienstleister und Sendungsnummer. Kund:innen sehen beides auf der Bestellseite.
- **Rücksendung erhalten** für eine versandte Bestellung, optional mit Rückbuchung ins Lager.
- **Erstatten**: einen beliebigen Teil des bezahlten Betrags. Kartenzahlungen werden über die Stripe-Refunds-API erstattet, mit der Erstattungs-ID als Idempotenzschlüssel: Nach einem Timeout wiederholt dieselbe Aktion dieselbe Erstattung und zahlt nie doppelt. Demobestellungen erfassen die Erstattung nur.
- **Stornieren**: eine noch nicht versandte Bestellung. Eine offene Stripe-Checkout-Sitzung wird zuerst beendet, damit sie nicht mehr bezahlt werden kann; hat Stripe sie schon abgeschlossen, wartet der Shop auf das Zahlungsereignis. Bei bezahlten Bestellungen gehen Bestand und Gutscheinwert zurück, Download-Links enden, und der Rest wird erstattet, sofern du das Häkchen nicht entfernst.

Die Umsatzzahlen ziehen Erstattungen ab. Stornierte und zurückgesendete Bestellungen ändern sich nur über diese Aktionen. Eine stornierte Bestellung hat keinen Rechnungsdownload; brauchst du eine Gutschrift für eine bereits berechnete Bestellung, erstelle sie vorerst außerhalb des Shops.

| Aktion | Zugriff | Eingabe | Ergebnis |
| --- | --- | --- | --- |
| `account.verify` | Gast | `token` | `{"verified": true}` |
| `account.verify.resend` | Kunde | optional `lang` | `{"sent": true}` oder `{"verified": true}` |
| `password.reset.request` | Gast | `email`, optional `lang` | `{"sent": true}` |
| `password.reset.complete` | Gast | `token`, `password` (ab 12 Zeichen) | `{"reset": true}` |
| `mail.templates` | Admin | – | Typen, Platzhalter, Standard- und geänderte Texte, Rechnungsvorlage |
| `mail.template.save` | Admin | `type`, `lang`, `subject`, `body` | `true` |
| `mail.preview` | Admin | `type`, `lang`, optional Entwurf `subject`, `body` | Gerenderter `subject` und `body` |
| `mail.outbox` | Admin | optional `state` | Die letzten 100 Nachrichten |
| `mail.retry` | Admin | `id` | `true` |
| `invoice.template.save` | Admin | `lang`, `title`, `intro`, `footer` | `true` |
| `invoice.preview` | Admin | `lang`, `title`, `intro`, `footer` | PDF als Base64 |
| `order.ship` | Admin | `id`, optional `carrier`, `tracking`, `notify` | `{"status": "shipped"}` |
| `order.return` | Admin | `id`, optional `restock`, `note`, `notify` | `{"status": "returned"}` |
| `order.refund` | Admin | `id`, `amount` in Cent, optional `reason` | Erstattungs-ID, Betrag und Status |
| `order.cancel` | Admin | `id`, optional `reason`, `refund` (Standard `true`) | `{"status": "canceled"}` plus Erstattung |

Links in Nachrichten verwenden `publicOrigin` aus der privaten Konfiguration. Setze dort die öffentliche HTTPS-Adresse des Shops.

## API-Schlüssel für Agenten und Skripte

Unter **API-Schlüssel** erstellst du Schlüssel für KI-Agenten, MCP-Clients und Skripte. Ein Schlüssel handelt für die Administratorin oder den Administrator, die ihn erstellt haben, aber nur innerhalb seiner **Bereiche (Scopes)**. Er kann sich nie anmelden, kein Passwort bestätigen, keine Schlüssel oder Konten verwalten und nicht als Kunde handeln. Sende ihn als `Authorization: Bearer rgl_…` an `/api/v1/actions/<Aktion>` oder `/mcp`; aus einem Cookie wird er nie angenommen.

| Bereich | Erlaubt |
| --- | --- |
| `shop:read` | Berichte, Bestellungen, Kunden, Einstellungen, Vorlagen, Postausgang, Katalogexport |
| `catalog:write` | Produkte, Bilder, digitale Dateien |
| `orders:write` | Bestellstatus, Versand, Rücksendungen, Kontaktnachrichten |
| `payments:write` | Erstattungen, Stornierungen, Gutscheine |
| `settings:write` | Händlerangaben, Layout, Mail- und Rechnungsvorlagen, Mails erneut senden |

Jede Admin-Aktion nennt ihren Bereich in `shop/operations.json`, und die Aktionsliste (`GET /api/v1/actions`, MCP `tools/list`) zeigt ihn an. So sieht ein Agent, welchen Schlüssel er braucht. Das Geheimnis wird einmal angezeigt; die Datenbank speichert nur einen HMAC. Schlüssel laufen nach 1 bis 365 Tagen ab (Standard 90), lassen sich sofort widerrufen, funktionieren nicht mehr, wenn ihr Ersteller keine Adminrechte mehr hat, und erlauben etwa 300 Aufrufe pro Minute. Jeder Aufruf wird mit Aktion und Ergebnis protokolliert (die neuesten 10.000 pro Schlüssel). Höchstens 20 Schlüssel sind aktiv.

**Passwortbestätigung.** Erstattungen, Stornierungen, Gutscheine ausgeben, Händlerangaben speichern sowie Schlüssel erstellen oder widerrufen verlangen einen Passwort- oder Passkey-Nachweis aus den letzten zehn Minuten. Die Anmeldung zählt; danach fragt die Verwaltung nach dem Passwort und wiederholt die Aktion. Ein Schlüssel mit `payments:write` oder `settings:write` braucht kein Passwort: Der Bereich ist die Berechtigung.

| Aktion | Zugriff | Eingabe | Ergebnis |
| --- | --- | --- | --- |
| `account.confirm` | Kunde (Sitzung) | `password` | `{"confirmed": true, "seconds": 600}` |
| `apikey.list` | Admin (Sitzung) | – | Schlüssel mit Name, Bereichen, Ablauf, letzter Nutzung, Aufrufzahl |
| `apikey.create` | Admin (Sitzung, bestätigt) | `name`, `scopes`, optional `days` | `id` und der `token`, einmalig angezeigt |
| `apikey.revoke` | Admin (Sitzung, bestätigt) | `id` | `true` |

Fehler: `scope` (dem Schlüssel fehlt der Bereich), `stepUp` (erst Passwort bestätigen), `keyLimit` (20 aktive Schlüssel).


## Shop-Titel, Kategorien und Seiten

**Shop** enthält Titel und Untertitel des Shops. Der Titel (Shopname) erscheint in der Kopfzeile, im Browser-Tab, in Suchergebnissen und als Absendername der E-Mails; er ist derselbe Wert wie die Marke im Layout-Editor. Der Untertitel ist ein Satz pro Sprache; er steht in der Fußzeile und, wenn gesetzt, im Titel der Startseite („Untertitel · Titel“). Rechnungen und Impressum behalten den Firmennamen aus den Händlerangaben.

**Kategorien** haben eine URL-Kennung und einen Namen pro Sprache, dazu optional eine Beschreibung pro Sprache (bis 600 Zeichen). Die Beschreibung leitet die Kategorieseite ein und wird zu ihrer Suchbeschreibung. Mit *Nach oben* und *Nach unten* legst du die Reihenfolge fest, die der Shop verwendet. Jede Kategorie zeigt, wie viele Produkte sie nutzen; eine genutzte Kategorie lässt sich nicht entfernen.

**Seiten** sind eigene statische Seiten wie „Über uns“ oder „Versand & Rückgabe“, neben den Rechtstexten (Impressum, AGB, Datenschutz, Cookies). Jede Seite hat eine URL-Kennung (`/de/seite/ueber-uns`, `/en/page/ueber-uns`), Titel und Text pro Sprache (eine Leerzeile beginnt einen neuen Absatz, bis 20.000 Bytes) und kann Entwurf, veröffentlicht und in der Fußzeile verlinkt sein. Entwürfe und unbekannte Seiten antworten mit 404. Eine nur in einer Sprache geschriebene Seite erscheint überall in dieser Sprache. Veröffentlichte Seiten stehen in der Sitemap; Besucher erhalten die Titel für Links und den Text nur der Seite, die sie öffnen. Höchstens 30 Seiten.

`merchant.save` akzeptiert `descriptions` an jeder Kategorie und ein Feld `pages` (`id`, `title`, `body`, `published`, `footer`). Fehler: `field.description`, `field.pages`.
