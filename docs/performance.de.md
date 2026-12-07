# Ladezeit, Datenvolumen und Serverlast

[English](performance.md) · **Deutsch** · [Alle Handbücher](README.de.md)

Messung vom 7. Dezember 2026 am nativen C++-Shop. Der Vergleichsstand war `f41a523` mit Element-Inspektor und TCP_NODELAY. Beide Release-Binaries wurden mit GCC 14.2, C++20 und `-O2` auf demselben Linux-x86-64-System gebaut. Client und Server liefen auf derselben Maschine mit TLS 1.3 und OpenSSL 3.5.9. Alle Tests verwendeten eine eigene temporäre Datenbank.

## Was ein Besucher lädt

Chromium 156 öffnete die deutsche Startseite bei 1280 × 800 CSS-Pixeln und Pixeldichte 1. Der Browser simulierte 40 ms Netzwerklatenz, 10 Mbit/s Download und 2 Mbit/s Upload. Jeder Durchlauf begann mit einem leeren Browserprofil. Für den zweiten Besuch navigierte derselbe Tab nach `about:blank` und zurück zur Adresse. Der Browser durfte seinen Cache normal verwenden.

| Messwert | Vorher | Mit Cache und neuem Transport |
| --- | ---: | ---: |
| Erster Besuch, übertragene Bytes | 565.830 | 287.661 |
| Zweiter Besuch, übertragene Bytes | 261.174 | 6.768 |
| Erster Besuch, HTTP-Anfragen mit Übertragung | 35 | 32 |
| Zweiter Besuch, HTTP-Anfragen mit Übertragung | 9 | 1 |
| HTML-Antwortkörper der Startseite | 38.471 B | 6.468 B |
| Größtes sichtbares Inhaltselement (LCP), erster Besuch | 900 ms | 460 ms |
| LCP, zweiter Besuch | 388 ms | 168 ms |

Die Tabelle zeigt den Median von je drei Durchläufen. Die Bytes sind die Summe von `transferSize` aus Navigation Timing und Resource Timing für die eigene Herkunft, einschließlich der vom Browser angesetzten Headergröße. WebSocket-Nachrichten und TLS-Handshake-Bytes werden dabei nicht gezählt. LCP stammt aus einem `PerformanceObserver` in Chromium. Das Titelbild wurde in dieser Fenstergröße mit 960 statt 1.672 Pixeln Breite geladen.

## Wie viele Anfragen der Server beantwortet

Je Durchlauf stellten 16 parallele HTTPS-Clients insgesamt 1.000 GET-Anfragen. Je vier Clients nutzten eine Loopback-Adresse. Jeweils ein Fünftel der Zugriffe betraf die Startseite, ein Produkt, JavaScript, CSS und eine 1.024-Byte-Range eines Videos. Jeder Client verwendete seine eigene Gast-Sitzung, bot gzip an und nutzte angebotene Keep-Alives. Für jede Antwort prüfte der Test Status und Inhalt. Die Anfragen zum Anlegen der Testsitzungen zählen außerhalb der Messung.

| Messwert, Median aus drei Durchläufen | Vorher | Mit Cache und neuem Transport |
| --- | ---: | ---: |
| Erfolgreiche Anfragen je Durchlauf | 1.000 | 1.000 |
| Anfragen pro Sekunde | 990,1 | 2.163,5 |
| Antwortzeit, Median | 13,94 ms | 3,67 ms |
| Antwortzeit, 95. Perzentil | 31,23 ms | 19,44 ms |
| Neue TLS-Verbindungen je Durchlauf | 1.000 | 16 |
| Übertragene Antwortkörper je Durchlauf | 21.486.000 B | 4.490.800 B |

Zusatzlauf mit 32 parallelen Clients über acht direkte Client-Adressen. Alle **10.000** Antworten bestanden die Inhaltsprüfung. Gemessen wurden 1.957,6 Anfragen/s, 9,53 ms Median und 43,70 ms am 95. Perzentil. Für diesen Lauf öffneten die Clients 160 TLS-Verbindungen.

Diese Messungen beschreiben den Leseverkehr im Sechs-Produkte-Demoshop. Die Kapazität für parallele Checkouts, große Kataloge und Lastspitzen im öffentlichen Internet muss mit dem jeweiligen Datenbestand und der Zielhardware gemessen werden. Der [anschließende Lasttest](shop-scale.de.md) verwendet 250 Produkte und 2.000 gespeicherte Käufer.

## Reproduzieren

Aus dem jeweiligen Checkout mit den [nativen Abhängigkeiten](operations.de.md) ausführen. Für die Vergleichsmessung auf dem älteren Commit dieselben zwei Benchmarkskripte in dessen Verzeichnis `native/` kopieren. Der Browsertest verwendet Python Playwright, Chromium und OpenSSL. `CHROMIUM_BIN` kann auf die lokale Chromium-Binärdatei zeigen.

```sh
make -j2
python3 native/bench_http.py --requests 1000 --clients 16
python3 native/bench_http.py --requests 10000 --clients 32
python3 native/bench_browser.py --wan
```

Die Reihenfolge der beiden Hauptmessungen war jeweils A, B, B, A, A, B. Die Skripte geben die Messwerte als JSON aus. `make test` prüft zusätzlich getrennte Warenkörbe auf derselben TLS-Verbindung, neue Kontext-URLs nach Textänderungen, aktuelle Preise, Design und Bestellschutz sowie ETags, HEAD und Byte-Ranges. Die bestehenden Browsertests führen Anmeldung, Bestellung, Inspektor und Komponenten aus.
