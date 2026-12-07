# Lasttest des nativen Shops mit 250 Produkten und 2.000 Käufern

[English](shop-scale.md) · **Deutsch** · [Alle Handbücher](README.de.md)

Am 7. Dezember 2026 wurden zwei optimierte C++-Builds auf demselben lokalen Testbestand verglichen. Der Vergleichsstand ist [3988d58](https://github.com/Maetti79/WebAssembler/commit/3988d58c838ec239a0790fd440f156b8c60c1459) mit TLS-Keep-Alive und Asset-Caching. Der zweite Build ergänzt seitenspezifische Datenabfragen, Shop-SEO und das Verwaltungsdashboard.

## Was sich für Besucher ändert

| Messgröße | Vorher | Jetzt |
| --- | ---: | ---: |
| HTML der Startseite | 131.060 B | 6.580 B |
| HTML der Produktseite | 116.447 B | 5.113 B |
| HTML der FAQ | 117.124 B | 4.182 B |
| HTML des angemeldeten Kundenkontos | 116.968 B | 2.319 B |
| Mobiler Erstbesuch, gesamte Übertragung | 412.253 B | 294.160 B |
| Mobiler Wiederbesuch, gesamte Übertragung | 131.360 B | 6.880 B |
| Größtes sichtbares Element (LCP), erster Besuch | 656 ms | 456 ms |
| LCP beim Wiederbesuch | 300 ms | 124 ms |

Die Startseite enthält sechs Produktkarten. Eine Detailseite enthält das gewählte Produkt und drei Empfehlungen. Die FAQ lädt keine Produkte. Über alle elf Katalogseiten wurden 250 verschiedene Produkt-IDs gefunden. Die Suche fand auch das letzte Produkt in beiden Sprachen. Die reguläre Katalog-API kann weiterhin den gesamten Katalog liefern.

## Durchsatz über TLS 1.3

| Arbeitslast | Messgröße | Vorher | Jetzt |
| --- | --- | ---: | ---: |
| 1.000 Abrufe, 16 parallele Clients | Antworten/s | 1.066,8 | 1.828,4 |
| Gleicher Lauf | Antwortzeit p95 | 45,43 ms | 26,44 ms |
| Gleicher Lauf | Antwortdaten gesamt | 51,76 MB | 4,72 MB |
| 10.000 Abrufe, 32 parallele Clients | Antworten/s | 1.262,0 | 1.464,2 |
| Gleicher Lauf | Antwortzeit p95 | 75,90 ms | 65,37 ms |

Der Mix enthält zu gleichen Teilen Startseite, Produktseite, JavaScript, CSS und einen 1-KiB-Videoausschnitt. Der Test prüft Status, Medienbereich und Inhalt der Antworten. Im kurzen Test wurden Alt und Neu in sechs Durchläufen verschachtelt und die Mediane der jeweils drei Durchläufe ausgewertet. Die Durchsatzspannweite lag bei 961–1.222 beziehungsweise 1.112–1.867 Antworten/s. Der längere Test wurde je Stand einmal ausgeführt. Ein p95 von 65,37 ms bedeutet, dass 95 % der gemessenen Abrufe innerhalb dieser Zeit antworteten.

## Verwaltung und Bestellungen

Der Bestand enthält 2.000 verschiedene Käufer, 2.000 verschlüsselte Bestellungen mit jeweils eigener Rechnungsnummer und 90 UTC-Kalendertage. Die unabhängig aus Artikelpreisen und Mengen berechnete Summe beträgt **559.124,25 €**. Dashboard, Statusverteilung und Zeitreihe ergaben denselben Wert. Für sieben Tage und den Status „In Vorbereitung“ stimmten alle 46 Bestellungen und **11.410,25 €** mit der Kontrollrechnung überein.

| Native Admin-Abfrage | Median | p95 | Wiederholungen |
| --- | ---: | ---: | ---: |
| Vollständiges Dashboard nach dem Start, kalter Auszugscache | 370,83 ms | – | 1 |
| Vollständiges Dashboard mit gefülltem Cache | 29,05 ms | 45,91 ms | 20 |
| Sieben Tage, Status „In Vorbereitung“ | 4,45 ms | 10,10 ms | 20 |
| Erste Suche über alle verschlüsselten Kundenkontakte | 341,17 ms | – | 1 |
| Kundensuche mit gefülltem Cache | 19,78 ms | 27,97 ms | 20 |
| Detail einer Bestellung | 1,60 ms | 2,56 ms | 20 |

Die anfänglichen 2.131 B HTML der Verwaltung enthalten die Seitenstruktur. Kennzahlen, Diagramme und die erste Seite der Bestelltabelle werden gemeinsam nachgeladen. Diese Antwort umfasste im Test weitere 8.521 B. Bei kaltem Cache fällt zuerst die Entschlüsselung der historischen Bestell- beziehungsweise Kontodaten an. Geprüft wurden auch der Zugriff als Gast und als gewöhnlicher Käufer, die Rechnung des berechtigten Kunden, eine Statusänderung und die unveränderten historischen Preise nach einer Katalogänderung.

Vier angemeldete Käufer legten auf einer separaten Datenbankkopie je 25 neue Bestellungen an. Zu jeder Bestellung wurde derselbe Checkout mit demselben Schlüssel wiederholt. Es entstanden genau 100 neue Bestellungen und 100 neue Rechnungsnummern. Der Median des ersten Checkout-Aufrufs betrug 5,06 ms, das p95 12,50 ms. Die Demo bucht keine reale Zahlung.

## Messbedingungen und Reproduktion

Linux x86-64, neun zugewiesene logische CPUs, GCC 14.2, Optimierung mit `-O2`, OpenSSL 3.5.9, SQLite und TLS 1.3 über Loopback. Client und Server liefen auf derselben Maschine. Jeder Durchlauf erhielt eine SQLite-Backupkopie desselben Bestands. Die Ausgangsdatenbank umfasste 18.440.192 B und bestand die SQLite-Integritätsprüfung. Die Zahl von 2.000 bezeichnet gespeicherte Käufer. Die größte parallel gemessene Last betrug 32 Clients.

Chromium simulierte ein Mobilgerät mit 390 × 844 CSS-Pixeln, Pixeldichte 2, 40 ms Netzlatenz, 10 Mbit/s Download und 2 Mbit/s Upload. Jeder Lauf verwendete ein frisches Browserprofil für den Erstbesuch. Der Wiederbesuch nutzte dessen Browsercache. Erfasst wurden das HTML und die vom Browser gemeldeten Übertragungsgrößen einschließlich seines pauschalen Headeranteils. Die 250 Produktvarianten teilen sich sechs Produktfotos. Ein Shop mit 250 verschiedenen Bildern und Internetlatenzen kann andere Werte liefern.

Der [ausführbare Testaufbau](../benchmarks/shop-scale/README.de.md) erzeugt alle Konten, Schlüssel und Bestellungen lokal. Die [Rohwerte](../benchmarks/shop-scale/results.json) enthalten Größen, Laufzeiten, Vergleichszahlen und Prüfergebnisse.
