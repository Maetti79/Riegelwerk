# Contributing to Riegelwerk

**English** · [Deutsch](#deutsch)

Riegelwerk is an AI-first framework with a native C++ server. The reference shop gives contributors a place to exercise a business action from the storefront, HTTP API and MCP. Pick one row below and describe the first change you want to make in a GitHub issue or pull request. Translators, shop operators and people who can review EU checkout wording are welcome alongside developers.

## Where help is wanted

| Area | A useful first contribution | How to show it works |
| --- | --- | --- |
| Inventory reservations | Track available and reserved quantities per SKU. Reserve stock when checkout starts, confirm it on payment and release it on cancellation or timeout. | Have two buyers order the last unit concurrently. Only one can reserve it. Repeat a payment notification and an expiry job and verify the final stock. |
| Shipping | Start with one carrier adapter for **DHL**, **DPD** or **Sendcloud**. Support label creation, a tracking reference and cancellation. | Use the provider sandbox or recorded synthetic responses. Retry a timed-out request and show that the shop keeps one shipment and one label. |
| European payments | Add **Mollie** as an optional provider alongside Stripe. Add **SEPA Direct Debit** with mandate references and pending, settled, failed and returned payment states. | Exercise a pending debit and a subsequent return. Duplicate or out-of-order notifications must leave the order and voucher balance consistent. |
| EU tax and checkout | Support destination- and product-specific VAT rates with effective dates and country totals for OSS reporting. Add editable, localized withdrawal instructions and review the final payment button for each market. | Save the applied tax rate on the invoice. Include fixtures for a rate change, a refund and the final paid-order screen. State which country and language were reviewed. |
| Shop languages | **French, Italian and Spanish already ship.** Review the full purchase journey in FR, IT and ES. Add **Dutch (NL)** and **Polish (PL)** across routes, messages, product text, checkout and receipts. | In each locale, search for a product, place a demo order and open its receipt. Check missing keys, currency formatting and the language switcher. |
| Distribution | Package the existing Linux release as a **Docker image**, **Nix package** or **Debian package**. One format makes a good first PR. | Install on a clean machine, start the native shop as an unprivileged user, then upgrade it and verify that orders and keys persist. The deployed shop should run without Node.js. |

For EU checkout work, identify the source, jurisdiction and effective date in the PR so an operator or qualified reviewer can verify the change. The European Commission documents OSS. The Consumer Rights Directive covers withdrawal information and payment-order wording, including Article 8(2). [VAT One Stop Shop](https://vat-one-stop-shop.ec.europa.eu/index_en) · [Consumer Rights Directive](https://eur-lex.europa.eu/eli/dir/2011/83/oj/eng)

## Making a pull request

1. Trace the action from its name and access rule to its RGL handler. Keep provider credentials on the server. [Action catalog](shop/operations.json) · [Shop handlers](shop/shop.rgl) · [Working rules](AGENTS.md)
2. Use synthetic orders and provider test accounts. For a change to a shared action, check guest, customer and admin access and verify that another customer cannot read or change the record.
3. Describe the behavior and how you tested it. Run `make -j2 test` for native changes, `npm ci && npm test` for the shared UI or Worker, and `make conformance` for language changes. [Run the demo shop](docs/demo-shop.md)
4. Send security findings through the private reporting channel. [Security policy](SECURITY.md)

## Deutsch

Der Referenzshop macht eine Geschäftsaktion von der Oberfläche bis zur HTTP-API und zu MCP nachvollziehbar. Such dir einen Beitrag aus und beschreibe in einem GitHub-Issue oder Pull Request, welchen Fall du umsetzen oder prüfen möchtest. Auch Übersetzungen, fachliche Prüfung und Erfahrungen aus dem Shopbetrieb sind willkommen.

| Bereich | Gesuchter Beitrag | Woran wir ihn prüfen |
| --- | --- | --- |
| Lagerbestand | Verfügbare und reservierte Mengen je Artikel führen. Beim Checkout reservieren, nach Zahlung abbuchen und bei Abbruch oder Zeitablauf freigeben. | Zwei Käufer bestellen gleichzeitig das letzte Stück. Nur einer erhält die Reservierung. Wiederholte Zahlungs- oder Ablaufmeldungen verändern den Bestand nur einmal. |
| Versand | Je einen Adapter für **DHL**, **DPD** oder **Sendcloud** entwickeln. Mit Versandetikett, Sendungsnummer und Storno beginnen. | Einen Timeout in der Testumgebung nachstellen. Nach dem erneuten Aufruf bestehen eine Sendung und ein Etikett. |
| Zahlungsarten | **Mollie** als weiteren Zahlungsanbieter neben Stripe anbinden. **SEPA-Lastschrift** mit Mandatsreferenz, ausstehender Buchung, Einlösung, Fehlschlag und Rücklastschrift abbilden. | Eine Rücklastschrift sowie doppelte und verspätete Meldungen durchspielen. Bestellstatus und Gutscheinguthaben müssen stimmen. |
| EU-Steuern und Verbraucherrecht | Zeitlich gültige Umsatzsteuersätze nach Lieferland und Warengruppe sowie Ländersummen für OSS ergänzen. Widerrufsbelehrung und Beschriftung des verbindlichen Bestellbuttons je Markt prüfen. | Den angewandten Steuersatz auf der Rechnung festhalten. Einen Steuersatzwechsel, eine Erstattung und den letzten Bestellschritt mit Land, Sprache und Quellenstand dokumentieren. |
| Shopsprachen | **FR, IT und ES sind vorhanden.** Den Kaufablauf auf Französisch, Italienisch und Spanisch prüfen. **NL und PL** mit Routen, Produkttexten, Checkout und Belegen ergänzen. | Je Sprache ein Produkt suchen, eine Testbestellung aufgeben und den Beleg öffnen. Fehlende Texte, Währungsformatierung und Sprachwechsel prüfen. |
| Pakete | Den vorhandenen Linux-Build als **Docker-Image**, **Nix-Paket** oder **Debian-Paket** bereitstellen. Ein Paketformat reicht für den ersten Beitrag. | Auf einem frischen System installieren, ohne Root-Rechte starten und ein Upgrade durchführen. Bestellungen und Schlüssel bleiben erhalten. Der native Shop läuft ohne Node.js. |

Für den Einstieg helfen der Aktionskatalog und die Regeln für Änderungen. Im Pull Request beschreibst du den geprüften Ablauf, die Rollen und die Testergebnisse. Für Steuer- und Rechtstexte gehören Quelle, Land und Gültigkeitsdatum dazu. Sicherheitsmeldungen gehen über den privaten Meldeweg. [Aktionskatalog](shop/operations.json) · [Arbeitsregeln](AGENTS.de.md) · [Demo-Shop starten](docs/demo-shop.de.md) · [Sicherheitsmeldungen](SECURITY.de.md)
