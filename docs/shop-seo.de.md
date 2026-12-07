# Suchmaschinen und Produktdaten

[English](shop-seo.md) · **Deutsch** · [Alle Handbücher](README.de.md)

Die öffentlichen Ansichten liefern Seitentitel, Beschreibungen, Social-Media-Vorschauen und JSON-LD direkt im HTML. Die Produktseite übernimmt Name, Beschreibung, Material, Größe und Bild aus dem aktuellen Katalog. Änderungen an Produktdaten sind beim nächsten Seitenaufruf sichtbar. Bei der Navigation im Browser aktualisiert sich der Dokumentkopf ebenfalls.

## Öffentlichen Shop konfigurieren

Im nativen Serverprozess beziehungsweise als Worker-Konfiguration setzen und neu starten oder veröffentlichen.

~~~sh
RGL_SEO_ORIGIN=https://shop.example.com
RGL_SEO_INDEX=true
RGL_SEO_OFFERS=true
~~~

| Einstellung | Wirkung |
| --- | --- |
| `RGL_SEO_ORIGIN` | Feste öffentliche HTTPS-Adresse des Shops. Lokale Tests unterstützen HTTP auf `localhost`, `127.0.0.1` und `[::1]`. |
| `RGL_SEO_INDEX` | Der Wert `true` aktiviert mit gültiger Adresse die Indexierung öffentlicher Seiten und `/sitemap.xml`. Die Grundeinstellung ist `noindex`. |
| `RGL_SEO_OFFERS` | Der Wert `true` ergänzt kaufbare Produkte um `Offer`. EUR und USD haben eigene Centpreise im Katalog. Ein Angebot setzt einen Preis in der angezeigten Währung voraus. Die private Demo zeigt die Produktdaten ohne Verkaufsangebot. |

Die kanonischen URLs und wechselseitigen Verweise für Deutsch, Englisch, Französisch, Italienisch und Spanisch verwenden den konfigurierten Ursprung. Bei einer vom Shopstandard abweichenden Währung enthält die kanonische URL den Währungsparameter. `x-default` verweist auf die deutsche Variante. Sortierung und Darstellungsmodus verwenden die kanonische URL der Ergebnisliste. Eine Kategorieauswahl der Kollektionsseite verweist auf ihre eigene Kategorie-URL. Jede reguläre Katalogseite ab Seite zwei erhält ihre eigene kanonische URL und entsprechende Sprachvarianten.

Die Sitemap enthält den Shop, die Kollektion, die Kategorien, aktive Produkte, die FAQ und die Entwicklerseite. Ab 2.001 Einträgen verweist ein Sitemap-Index auf Teildateien. Jeder Eintrag umfasst fünf lokalisierte URLs mit wechselseitigen Sprachverweisen. Interne Suchergebnisse, Anmelde-, Konto-, Warenkorb-, Bestell- und Verwaltungsseiten sowie Fehlerseiten erhalten `noindex`. Persönliche Daten erscheinen weder in der Sitemap noch in den strukturierten Daten. Zugriffsbeschränkungen der privaten Installation gelten unabhängig von den Crawler-Einstellungen.

## Strukturierte Daten prüfen

Die Startseite beschreibt `WebSite` und `Organization`. Listen verwenden `CollectionPage`, einzelne Produkte `Product` und öffentliche Unterseiten eine `BreadcrumbList`. Bei aktivierten Angeboten verwendet die Produktseite den aktuellen Preis und die Währung aus dem Shop. Die Produktdaten enthalten ausschließlich Angaben, die der Katalog führt.

Nach Veröffentlichung kann die öffentliche Produkt-URL im Rich Results Test geprüft und die Sitemap in der Search Console eingereicht werden. Sichtbare Suchergebnisse hängen vom Crawling und der Auswahl der Suchmaschine ab. [Produktdaten](https://developers.google.com/search/docs/appearance/structured-data/product-snippet) · [Sprachvarianten](https://developers.google.com/search/docs/specialty/international/localized-versions) · [Sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) · [Rich Results Test](https://search.google.com/test/rich-results)
