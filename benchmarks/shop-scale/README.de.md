# Lasttest mit 250 Produkten und 2.000 Käufern

[English](README.md) · **Deutsch** · [Alle Handbücher](../../docs/README.de.md)

Die Skripte erstellen isolierte Testdaten und starten den nativen C++-Server auf Loopback mit TLS 1.3. Als Ausgangscode dient der [gemessene Stand mit Asset-Caching](https://github.com/Maetti79/WebAssembler/commit/3988d58c838ec239a0790fd440f156b8c60c1459). Die Serverlaufzeit braucht kein Node.

## Reproduzieren

Linux mit den [nativen Entwicklungsbibliotheken](../../docs/operations.de.md), einem C++20-Compiler, Python 3, OpenSSL 3.5 oder neuer und dem gebauten Server verwenden. Die Skripte importieren die mit dem Projekt gelieferten Testclients aus `native/`. Für die Messung im Browser werden Python-Playwright und Chromium gebraucht. Alle folgenden Pfade sind Beispiele. `prepare_scale.py` verlangt ein neues Ausgabeverzeichnis.

```sh
cd /pfad/zu/WebAssembler/benchmarks/shop-scale
make -C /pfad/zu/WebAssembler -j2
python3 prepare_scale.py /pfad/zu/WebAssembler /tmp/webassembler-skalentest
python3 verify_scale.py /tmp/webassembler-skalentest/fixture
CHROMIUM_BIN=/usr/bin/chromium python3 measure_scale.py /pfad/zu/WebAssembler \
    --fixture-root /tmp/webassembler-skalentest --output messwerte.json --mobile --checkout
python3 sustained.py /pfad/zu/WebAssembler /tmp/webassembler-skalentest/fixture
python3 dashboard_scale.py /pfad/zu/WebAssembler /tmp/webassembler-skalentest/fixture --output dashboard.json
python3 scaled_catalog.py /pfad/zu/WebAssembler /tmp/webassembler-skalentest/fixture
```

Für einen Vorher-nachher-Vergleich beide Checkouts mit denselben Compileroptionen bauen und denselben Testbestand verwenden. Für die sechs Vergleichsläufe wurde bei `measure_scale.py` jeweils `--datasets fixture --mobile` gewählt. Die Reihenfolge war alt, neu, neu, alt, alt, neu. Der [Testbericht](../../docs/shop-scale.de.md) beschreibt die Bedingungen. [results.json](results.json) enthält die aggregierten und einzelnen Messwerte.

Der Aufbau leitet aus den sechs Beispielprodukten verkäufliche Varianten mit eigenen IDs, Namen und Preisen ab. Die Varianten verwenden die sechs vorhandenen Produktfotos. Jedes Konto erhält einen eigenen zufälligen Salt, einen echten Argon2id-Verifier sowie einen mit dem nativen Schlüsseltresor verschlüsselten Kontakt. Die Kennwörter für die ausschließlich lokalen Testkonten werden aus einem zufälligen Wert pro Durchlauf erzeugt. Personen und Adressen sind synthetisch.

Die Bestellungen entstehen über die echten nativen Warenkorb- und Checkout-Methoden. Jede Bestellung enthält eine bis drei Positionen mit jeweils ein bis drei Stück. Der Test vergleicht jeden erzeugten Datensatz mit der unabhängig berechneten Summe. Um die Berichtsfilter zu prüfen, verteilt er die 2.000 Bestellungen auf 90 UTC-Kalendertage und alle drei Statuswerte. Der erste der 2.000 Käufer erhält über die reguläre native Freischaltung die Adminrolle. Die übrigen Käufer verwenden gewöhnliche Kundenkonten.

Jede Messreihe arbeitet auf einer SQLite-Backupkopie. Der Hauptbestand bleibt bei 2.000 Bestellungen, auch wenn ein separater Test dort weitere Checkouts auf einer Kopie durchspielt. Die zum Test gehörenden Zugangsdaten, Datenbanken, Zertifikate und Schlüssel bleiben beim jeweiligen Lauf im privaten temporären Verzeichnis.
