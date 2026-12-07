# An WebAssembler arbeiten

[English](AGENTS.md) · **Deutsch** · [Alle Handbücher](docs/README.de.md)

Diese Regeln gelten für das gesamte Repository. WebAssembler ist ein KI-first-Framework für kleine, überprüfbare Geschäftsaktionen. Eine KI soll die richtige Regel gezielt finden und ändern können, der Browser soll wenig übertragen und jeder Aufruf soll innerhalb seiner Berechtigungen bleiben.

## Bei der Aktion anfangen

1. Verfolge den vorhandenen Weg vom Bedienelement oder Werkzeug über Aktionsname, Zugriffsregel und Eingabeschema bis zur WA-Methode. Im Shop sind die [Registrierung](shop/operations.json), [Formulare](shop/forms.json) und [WA-Methoden](shop/shop.rgl) die Einstiegspunkte. Der [Element-Inspektor](docs/actions.de.md#element-inspektor) liefert den Übersetzungsschlüssel und die laufende Methode eines Bedienelements.
2. Beschreibe jede Geschäftsregel einmal. Im nativen Server rufen Oberfläche, HTTP und MCP denselben registrierten Handler auf. Halte öffentliche Aktionsnamen, Eingabeschemata, Fehler und Wiederholungsverhalten kompatibel, sofern der Auftrag den Vertrag nicht ausdrücklich ändert. Nutze kurze, aussagekräftige Namen wie `basket.add` oder `order.place`.
3. Fachliche Entscheidungen gehören in `.rgl`, privilegierte Ein- und Ausgabe in eng begrenzte, registrierte Hostoperationen. Der native C++-Server ist die Hauptlaufzeit und kommt im Betrieb ohne Node.js aus. Der Worker hat einen eigenen dokumentierten Funktionsumfang. Ergänze bei Änderungen der Sprachsemantik einen gemeinsamen [Konformitätstest](conformance/) und führe ihn mit beiden Interpretern aus.

## Berechtigungen und Datengrenzen wahren

- Behandle KI-generiertes WA als Projektquelltext, der ein Review braucht. Der Interpreter stellt freigegebene Hostfunktionen bereit und begrenzt die Ausführung. Eine Funktion mit Zugriff auf Bestellungen, Dateien, Shellprofile oder E-Mail kann reale Änderungen auslösen. Prüfe Rolle und Eigentümerschaft serverseitig für jeden Transport.
- Halte Geheimnisse aus öffentlich ausgelieferten Manifesten, Dateien, Beispielen und Logs heraus. Erhalte explizite Dateifreigaben, Pfadprüfungen und die Trennung von privaten Antworten und cachebaren Assets. Nutze synthetische Testdaten.
- Bewahre beim Checkout die fachlichen Garantien. Preise kommen vom Server in ganzen Cent. Bestellungen behalten ihre Positionspreise. Eine Wiederholung mit demselben Schlüssel liefert das vorhandene Ergebnis. Prüfe bei Änderungen an Berechtigungen Gast-, Kunden- und Adminzugriffe.

## Geschwindigkeit und Änderbarkeit messen

- Übertrage nur, was die aktuelle Seite benötigt. Große oder reine Admin-Assets gehören nicht in die erste öffentliche Seitenladung. Verwende vorhandene Komponenten, Sprachschlüssel und Handler.
- Vergleiche Leistungsänderungen vor und nach dem Eingriff mit demselben Bestand. Dokumentiere Bytes, Latenzperzentile, Parallelität und Hardware. Unterscheide gespeicherte Nutzer von gleichzeitig aktiven Clients. Halte bei KI-Änderungen die Aufgabe, das akzeptierte Ergebnis, Regressionen und Tokens je akzeptierter Änderung fest. [Reproduzierbare Messungen](docs/shop-scale.de.md)
- Binde optionale Integrationen wie SOAP, Medienkonvertierung, Rechnungen und SMTP über explizite Operationen an. Eine einzelne Shopfunktion soll keine Integrationsabhängigkeit im Sprachkern erzeugen.

## Den betroffenen Weg prüfen

| Änderung | Passende Prüfung |
| --- | --- |
| Native Laufzeit, Speicher oder Aktion | `make -j2 test` und den betroffenen Einstiegspunkt ausführen. Bei gemeinsamen Aktionen gleichwertige Eingaben, Berechtigungen und Ergebnisse über die betroffenen Transporte prüfen. |
| Parser, VM oder Sprachverhalten | `make conformance` führt dieselben Testfälle im nativen und im JavaScript-Interpreter aus. |
| Worker, gemeinsame UI oder Quellpaket | Mit Node.js 24+ und installierten Abhängigkeiten `npm test` ausführen. Bei sichtbaren Änderungen die betroffenen Browserabläufe in beiden Sprachen prüfen. |
| Öffentlicher Vertrag, Anleitung oder Release-Asset | Englische Standardfassung und deutsche Entsprechung pflegen, Links und Beispiele kontrollieren und bei geänderten Browser-Assets die [Regeln zur Versionierung](docs/operations.de.md#http-cache-und-aktualisierung) beachten. |

Beschreibe die Änderung, die ausgeführten Prüfungen und offene Grenzen. Melde vermutete Sicherheitsprobleme über den [Sicherheitskontakt](SECURITY.de.md).
