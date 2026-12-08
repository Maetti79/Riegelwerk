# Benchmark: Riegelwerk im Vergleich mit Node.js, Python und PHP

[English](benchmark.md) · **Deutsch** · [Alle Anleitungen](README.de.md) · [Methode und Skripte](../benchmarks/compare/README.de.md) · [Rohdaten](../benchmarks/compare/results.json)

Gemessen am 8. Dezember 2026 auf einem Serverkern: Intel Xeon mit 2,30 GHz in einer Cloud-VM mit 2 vCPUs, Linux 6.18 und OpenSSL 3.5. Der Server lief auf CPU 0, der Lastgenerator auf CPU 1. Als Datensatz diente die [Skalierungs-Fixture](shop-scale.de.md) mit 250 Produkten, 2.000 Käufern und 2.000 verschlüsselten Bestellungen. Jeder Wert ist der Median aus drei Läufen von je 15 Sekunden.

## Zusammenfassung

- **Startseite (serverseitig gerendertes HTML):** etwa **2.760 Anfragen/s pro Kern** bei einem p99 von 34 ms. Das liegt gleichauf mit PHP-FPM und FastAPI bei gleicher Arbeit und bei etwa einem Drittel von reinem Node.js.
- **In den Warenkorb (dauerhafter Schreibvorgang):** etwa **540 Anfragen/s pro Kern**. Jeder Vorgang ist ein idempotenter Schreibvorgang, der auf die Platte geschrieben wird.
- **Beschleunigung in dieser Runde:** Startseite 4,6×, Warenkorb 2,2× (p99 von 1,55 s auf 0,14 s), Katalog-API 1,7×. Die [Änderungen](#was-sich-geändert-hat) stehen unten.
- **Post-Quanten-TLS:** X25519MLKEM768 kostet etwa 0,1 ms Server-CPU pro neuer Verbindung. Das sind etwa 25 % weniger neue Verbindungen pro Sekunde als mit klassischem X25519. Mit Keep-Alive fällt das kaum ins Gewicht.
- **Speicher:** 37–99 MiB PSS für den ganzen Server, bei HTML-Seiten der niedrigste Wert der vier Stacks.

## Ergebnisse pro Serverkern

Die Vergleichs-Server setzen dieselben drei Operationen wie der Shop um, ohne Framework-Funktionen. Sie sind die Obergrenze des jeweiligen Stacks ([was sie weglassen](../benchmarks/compare/README.de.md#was-läuft)). Riegelwerk läuft als kompletter Shop.

### Startseite: HTML mit sechs hervorgehobenen Produkten

| Stack | Anfragen/s | p50 | p99 | CPU pro Anfrage | Speicher (PSS) | Antwort |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Riegelwerk vorher | 607 | 51,2 ms | 138,4 ms | 1,65 ms | – | 7.082 B |
| **Riegelwerk** | **2.763** | 10,5 ms | 33,8 ms | 0,36 ms | 37 MiB | 7.082 B |
| Node.js 22, `node:http` | 9.263 | 3,1 ms | 6,9 ms | 0,11 ms | 111 MiB | 8.125 B |
| Python 3.13, FastAPI + uvicorn | 3.140 | 9,4 ms | 22,0 ms | 0,32 ms | 64 MiB | 8.664 B |
| PHP 8.3, nginx + PHP-FPM + OPcache | 2.699 | 11,2 ms | 23,5 ms | 0,37 ms | 44 MiB | 8.137 B |

### Katalog-API: alle 250 Produkte als JSON (226 KB)

| Stack | Anfragen/s | p50 | p99 | CPU pro Anfrage | Speicher (PSS) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Riegelwerk vorher | 156 | 184,0 ms | 543,7 ms | 6,46 ms | – |
| **Riegelwerk** | **264** | 116,6 ms | 308,2 ms | 3,81 ms | 99 MiB |
| Node.js | 547 | 52,1 ms | 105,4 ms | 1,83 ms | 133 MiB |
| Python FastAPI | 75 | 413,9 ms | 730,0 ms | 13,55 ms | 104 MiB |
| PHP-FPM | 542 | 57,5 ms | 88,3 ms | 1,84 ms | 51 MiB |

### In den Warenkorb: idempotenter Schreibvorgang mit `fsync`

| Stack | Anfragen/s | p50 | p99 | CPU pro Anfrage | Speicher (PSS) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Riegelwerk vorher | 249 | 22,9 ms | 1.552,4 ms | 3,83 ms | – |
| **Riegelwerk** | **537** | 58,5 ms | 139,3 ms | 1,68 ms | 60 MiB |
| Node.js | 2.936 | 9,8 ms | 23,1 ms | 0,18 ms | 75 MiB |
| Python FastAPI | 1.205 | 3,6 ms | 432,0 ms | 0,72 ms | 60 MiB |
| PHP-FPM | 1.203 | 23,3 ms | 78,1 ms | 0,61 ms | 50 MiB |

Bei jedem Hinzufügen prüft Riegelwerk zusätzlich die Gastsitzung und ihre Ratenlimits und protokolliert ein Ereignis. Es liefert den aktualisierten Warenkorb mit Preisen und UI-Befehlen zurück (1.753 B). Die Vergleichs-Server liefern nur eine Zahl (23 B).

## Wie viel Last ein Kern verträgt

Feste Ankunftsrate auf der Startseite. Die Latenz zählt ab dem geplanten Startzeitpunkt, Wartezeit in der Warteschlange ist also enthalten:

| Last (Anteil am Maximum) | Riegelwerk | Node.js | Python FastAPI | PHP-FPM |
| --- | --- | --- | --- | --- |
| 25 % | 691/s, p99 3 ms | 2.316/s, p99 3 ms | 785/s, p99 4 ms | 675/s, p99 2 ms |
| 50 % | 1.382/s, p99 14 ms | 4.632/s, p99 12 ms | 1.570/s, p99 90 ms | 1.349/s, p99 16 ms |
| 75 % | 2.073/s, p99 411 ms | 6.948/s, p99 185 ms | 2.355/s, p99 88 ms | 2.024/s, p99 703 ms |
| 90 % | 2.487/s, p99 1.215 ms | 8.337/s, p99 190 ms | 2.826/s, p99 842 ms | 2.429/s, p99 361 ms |

Plane mit etwa **1.400 HTML-Seitenaufrufen pro Sekunde und Kern**, wenn der p99 unter 20 ms bleiben soll. Angenommen, ein Besucher lädt alle zehn Sekunden eine Seite oder einen API-Aufruf. Dann bedient ein Kern etwa **14.000 gleichzeitig aktive Besucher**, also rund 5 Millionen Seitenaufrufe pro Stunde. Für Kaufspitzen gilt der Warenkorb-Wert von etwa 540/s bei Volllast. Statische Dateien kommen aus dem Speichercache und kosten im Vergleich wenig.

Wie bei jedem Stack steigt die Latenz oberhalb von etwa 60–70 % des Maximums stark an. Plane diesen Puffer ein.

## Post-Quanten-TLS

| Verbindungsart | Anfragen/s | CPU pro Anfrage |
| --- | ---: | ---: |
| Keep-Alive, Startseite über TLS 1.3 mit X25519MLKEM768 | 2.281 | 0,44 ms |
| Neue Verbindung pro Anfrage, X25519MLKEM768 | 1.831 | 0,48 ms |
| Neue Verbindung pro Anfrage, X25519 (klassisch) | 2.442 | 0,37 ms |

Die Zeilen mit neuer Verbindung laden `robots.txt`, der Handshake dominiert also. Der hybride Schlüsselaustausch kostet etwa 0,1 ms mehr CPU pro Handshake. Browser halten Verbindungen offen, für echte Besucher ist der Unterschied daher klein.

## Was sich geändert hat

Ein Profil unter Last (`perf`) zeigte, dass die meiste Zeit in der Datenbankanbindung steckte und nicht in der Shop-Logik:

| Ursache | Anteil der CPU vorher | Änderung |
| --- | ---: | --- |
| Neue SQLite-Verbindung pro Anfrage, Schema jedes Mal neu gelesen | etwa 25 % der Startseite | Verbindungen bleiben pro Worker-Thread offen |
| SQL bei jeder Abfrage neu kompiliert | etwa 17 % der Startseite | Vorbereitete Statements pro Verbindung im Cache |
| Listen-Seiten parsten und sortierten das JSON aller Produkte | etwa zwei Drittel der Startseite nach dem Verbindungs-Fix | Partieller Ausdrucksindex `product_rank` |
| Schreiber schliefen im Busy-Handler von SQLite | p99 1,5 s im Warenkorb | Schreiber warten an einer prozessinternen Sperre |
| Datenbankseiten per `pread()` kopiert | etwa 50 % einer Warenkorb-Anfrage | Speichergemapptes Lesen |
| Produktliste pro Katalog-Anfrage neu aufgebaut | etwa 17 % der Katalog-API | Cache pro Katalog-Revision |

Die Datensicherheit ist unverändert: Jeder Schreibvorgang wird weiter mit `synchronous=FULL` auf die Platte geschrieben.

## Verbleibende Lücken und nächste Schritte

- **Reines Node.js ist bei HTML noch 3× schneller.** Der Rest steckt vor allem in der JSON-Verarbeitung (nlohmann/json) und im Kopieren von Werten durch den RGL-Interpreter. Zwischengespeicherte Seitenteile und rohe JSON-Bytes wären der nächste Schritt.
- **Katalog-API:** Werte werden auf dem Weg durch den Interpreter mehrfach kopiert. Zwischengespeicherte Bytes direkt durchzureichen, würde den Großteil des Abstands zu Node.js und PHP schließen.
- **Warenkorb:** Eine Warenkorb-Anfrage führt viele SQL-Anweisungen aus, darunter Buchhaltung für Sitzung und Ratenlimits. Diese zusammenzulegen würde helfen, ebenso `synchronous=NORMAL`, wenn der Betreiber den Verlust der letzten Commits bei Stromausfall akzeptiert. WAL hält die Datenbank in beiden Fällen konsistent.
- **Latenz oberhalb von 70 % Last** ist höher als bei Node.js. 32 Worker-Threads konkurrieren um einen Kern. Eine an die Kernzahl gekoppelte Thread-Anzahl ist einen Test wert.

## Grenzen dieses Vergleichs

- Die Vergleichs-Server sind minimal und haben keine der Sicherheits- und Produktfunktionen des Shops. Ein echter Shop auf demselben Stack ist langsamer. Zur Einordnung: Veröffentlichte Tests von WooCommerce-Produktseiten unter PHP 8 nennen einige Dutzend Anfragen pro Sekunde, und Messdaten aus laufenden Shopware-6-Shops zeigen mittlere Server-Antwortzeiten von mehreren hundert Millisekunden. Diese Werte stammen von anderer Hardware und anderen Setups und sind nicht direkt vergleichbar.
- Die VM teilt sich einen physischen Host. Läufe schwanken um etwa ±10 %. `rps_runs` in den Rohdaten zeigt jeden Lauf.
- Lastgenerator und Server liefen auf derselben Maschine über Loopback. Das Netzwerk wurde nicht gemessen.
- Jeder Stack hatte einen Kern. Riegelwerk, PHP-FPM und uvicorn mit mehreren Workern skalieren mit weiteren Kernen. Node.js braucht dafür einen Cluster oder mehrere Prozesse.

Reproduzieren mit `python3 benchmarks/compare/run.py`. Die [Methode](../benchmarks/compare/README.de.md) nennt die Voraussetzungen.

[WooCommerce unter PHP 8 (Kinsta)](https://kinsta.com/blog/php-benchmarks/) · [Shopware-6-Antwortzeiten (Tideways)](https://tideways.com/profiler/blog/performance-benchmark-report-second-half-of-2025-for-shopware-6)
