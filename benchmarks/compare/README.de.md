# Benchmark: Vergleich der Stacks

[English](README.md) · **Deutsch** · [Ergebnisse](../../docs/benchmark.de.md)

Dieser Benchmark vergleicht den nativen Riegelwerk-Shop mit denselben drei Shop-Operationen, geschrieben für drei verbreitete Web-Stacks. Alle Stacks nutzen dieselbe Maschine, dieselben Daten, dieselbe Datensicherheit und denselben Lastgenerator. Ziel ist eine faire, wiederholbare Antwort auf zwei Fragen: Wie viel Last verträgt ein Serverkern, und wo steht Riegelwerk im Vergleich zu anderen Sprachen und Frameworks?

## Was läuft

| Stack | Umsetzung |
| --- | --- |
| Riegelwerk | Der komplette native Shop (`build/rgl serve shop/app.json`) mit Sitzungen, CSP-Nonces, SEO-Metadaten, Übersetzungen, verschlüsselten Kundendaten und idempotenten Warenkörben |
| Node.js | [`baselines/node/server.mjs`](baselines/node/server.mjs): `node:http` und `node:sqlite`, ohne Framework |
| Python | [`baselines/python/app.py`](baselines/python/app.py): FastAPI mit uvicorn (uvloop, httptools), ein Worker, `sqlite3` |
| PHP | [`baselines/php/index.php`](baselines/php/index.php): nginx mit PHP-FPM (vier Worker) und OPcache, PDO SQLite, ohne Framework |

Die Vergleichs-Server sind bewusst minimal. Sie haben keine CSRF- oder Origin-Prüfung, keine Verschlüsselung, keine Template-Engine, keine Übersetzungen und kein SEO. Ihre Werte sind die Obergrenze des jeweiligen Stacks. Ein echter Shop auf diesen Stacks tut pro Anfrage mehr und ist langsamer. WooCommerce, Shopware und Magento laufen auf dem hier gezeigten PHP-Stack.

## Lastprofile

| Name | Riegelwerk | Vergleichs-Server | Arbeit pro Anfrage |
| --- | --- | --- | --- |
| `home` | `GET /en` | `GET /` | Serverseitig gerendertes HTML mit sechs hervorgehobenen Produkten und deren JSON-Zustand |
| `catalog` | `POST /api/v1/actions/products.list` | `POST /api/products` | Alle 250 aktiven Produkte als JSON (etwa 226 KB) |
| `cart` | `POST /api/v1/actions/basket.add` | `POST /api/cart` | Eingabe prüfen, idempotent per frischer UUID einfügen, Warenkorb aktualisieren, Anzahl zurückgeben |

Alle Stacks lesen dieselben 250 Produktdatensätze. Der Lauf kopiert sie aus der Riegelwerk-Fixture in ein identisches SQLite-Schema für die Vergleichs-Server. Alle Stacks betreiben SQLite im WAL-Modus mit `synchronous=FULL`. Jede bestätigte Warenkorb-Änderung wird also auf die Platte geschrieben.

## Methode

- **Ein Kern pro Seite.** Der Server läuft auf CPU 0, der Lastgenerator auf CPU 1 (`taskset`). Die Ergebnisse gelten daher pro Serverkern.
- **Lastgenerator.** [`loadgen`](loadgen/main.go) ist ein kleines Go-Programm, das nur die Standardbibliothek nutzt. Jede Verbindung nutzt Keep-Alive und sendet die nächste Anfrage, sobald die vorige beantwortet ist (geschlossene Schleife). Die Verbindungen kommen von mehreren Loopback-Adressen (127.0.0.1, .2, ...), vier pro Adresse. Riegelwerk begrenzt jede Client-IP als Missbrauchsschutz auf fünf aktive Verbindungen, und der Test soll die Kapazität messen, nicht diese Grenze. Alle Stacks werden gleich behandelt.
- **Latenz bei offener Last.** Für die Latenz unter realistischer Last kommen Anfragen mit fester Rate (25, 50, 75 und 90 % des jeweiligen Maximums). Die Latenz zählt ab dem geplanten Start, Wartezeit ist also enthalten.
- **Serverkosten.** CPU-Zeit und proportionaler Speicher (PSS) des ganzen Server-Prozessbaums, einschließlich nginx- und PHP-FPM-Workern. PSS zählt geteilte Seiten, etwa eine speichergemappte Datenbank, nur einmal.
- **Wiederholungen.** Jeder Stack und jedes Lastprofil läuft dreimal 15 s nach 5 s Aufwärmen, jeweils mit frischem Server und frischer Datenbank. Der Bericht zeigt den Lauf mit dem mittleren Durchsatz. `rps_runs` im JSON listet alle drei.
- **TLS.** Ein eigener Lauf misst neue TLS-1.3-Verbindungen pro Sekunde mit X25519MLKEM768 und mit klassischem X25519.

## Ausführen

Voraussetzungen: ein gebauter Server (`make`), OpenSSL ab 3.5, Go ab 1.24, Node.js ab 22, PHP 8.3 mit `php-fpm` und `pdo_sqlite`, nginx sowie ein Python mit `fastapi` und `uvicorn[standard]`.

```sh
python3 benchmarks/shop-scale/prepare_scale.py "$PWD" /tmp/rgl-scale   # 250 Produkte, 2.000 Käufer
python3 benchmarks/compare/run.py --fixture /tmp/rgl-scale/fixture --output results.json
```

Mit `--only riegelwerk node` oder `--parts compare ramp` läuft nur ein Teil. Ein vollständiger Lauf dauert etwa 25 Minuten. Führe ihn auf einer sonst unbelasteten Maschine aus und nenne zu jedem Ergebnis CPU-Modell und Kernzahl.
