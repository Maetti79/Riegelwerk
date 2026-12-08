# Shop administration

**English** · [Deutsch](management.de.md) · [All guides](README.md)

<a name="shopverwaltung"></a>

Sign in as an administrator and open `/en/admin` or `/de/verwaltung`. The dashboard shows total order value, order count, distinct buyers and average order value. It calculates monetary values from the line prices saved at checkout. In the native shop, choose EUR or USD for reports. In live mode revenue includes only settled live orders. The navigation groups reports, sales, catalog and settings. [Configure the shop and try a voucher](demo-shop.md)

<a name="recherchieren"></a>

## Find customers and orders

Date range, order status and search text filter the metrics, charts and order table together. Both date boundaries are inclusive UTC dates. When both bounds are set, ranges of up to 93 days use daily totals. Other ranges use monthly totals. Leave both dates empty to include the full history. Each chart also provides its exact values in a table.

Search orders by any part of an order number, customer ID, name or email address. A separate customer search includes registered profiles with no orders. The hosted shop also includes signed-in buyers who ordered before creating their optional shop profile. Each results page contains up to 20 entries.

Select a customer to see their contact details and ten most recent orders. For a longer history, filter the full order table to that customer. Open an order to see its items, quantities, unit prices, line totals, delivery address and processing status. The status selector offers **Received**, **Prepared** and **Completed**.

<a name="sortiment-und-lieferung"></a>

## Currencies, tax classes, stock and digital products

These features are part of the native shop. The Worker adapter continues to offer EUR and USD with a single tax rate.

**Currencies.** Under **Shipping and tax**, choose the currencies the shop offers: EUR, USD, GBP, CHF, SEK, DKK, NOK, PLN or CZK. Each one gets its own flat shipping fee. A product needs a price in every currency in which it should appear. Customers see only the offered currencies, and a product without a price in the selected currency is hidden from listings and cannot go into an order. Card payments use the currency of the order and Stripe's minimum amount for that currency.

**Tax classes.** With **Prices include VAT**, define up to 20 tax classes, each with an identifier, a rate and labels in five languages. The first class is the standard rate and also applies to shipping. Assign a class to a product in the product editor. The checkout summary and the invoice show VAT per rate. Value vouchers are a means of payment and do not reduce the taxable amount. A class that a product still uses cannot be removed.

**Stock.** Leave **Stock** empty for unlimited goods. With a number, the shop refuses to put more into a basket than is available and reserves the quantity when the order is placed. A card payment that expires or is canceled returns the reserved quantity. Product pages show "Only N left" from five downwards and "Sold out" at zero.

**Digital products.** Set **Product type** to **Digital** and upload the file (up to 64 MiB). The file is stored encrypted in the database. Orders with only digital goods have no shipping fee. When an order is settled (a demo order at once, a card payment once Stripe confirms it), the buyer finds the download on their account page. The link works only for the buyer's account, for the number of days and downloads set under **Shipping and tax** (7 days and 5 downloads by default). Resuming a download with a byte range does not count again. Stock can limit digital products, for example a numbered edition.

| Action | Access | Input | Result |
| --- | --- | --- | --- |
| `file.start` | Admin | `name`, `size` in bytes | Upload ID and `chunkSize` |
| `file.append` | Admin | `id`, `seq` from 0, `data` as Base64 of at most `chunkSize` bytes | Next expected `seq`; a retried chunk is accepted |
| `file.finish` | Admin | `id` | The finished file. Reference it as the product's `download` |
| `file.list` | Admin | – | Uploaded files |
| `downloads.list` | Customer | – | The customer's downloads with remaining count, expiry and URL |

An AI agent can upload a file over MCP with the same three calls. `product.save` accepts the optional fields `type` (`physical` or `digital`), `stock` (an integer, or `null` for unlimited), `taxClass`, `prices` (for example `{"CHF": 4200}`) and `download`. Fields an older client does not send keep their stored values.

<a name="aktionen"></a>

## Actions

| Action | Input | Result |
| --- | --- | --- |
| `admin.dashboard` | Optional `from`, `to`, `q`, `status`, `customerId`, `page`, native `currency` | Metrics, time series, status breakdown and a page of orders |
| `admin.customers` | Optional `q`, `page` | Searchable customer directory |
| `admin.customer` | `id` | Contact details, totals and recent orders |
| `admin.order` | `id` | Historical order lines and delivery details |
| `admin.products` | Optional `q`, `page` | Active and hidden products for editing |

All five queries call `auth.admin()` in `shop/shop.rgl`. The native handler also checks authorization before accessing data. Use `POST /api/v1/actions/<action>` over HTTP. The native MCP runtime uses the same action catalog and permissions. Private HTML and JSON responses carry `Cache-Control: private, no-store`.

For historical reports, the C++ server decrypts order and account data inside the process. It caches up to 8,192 summaries keyed by a fingerprint of the encrypted record. Changed records are read again. It decrypts a detailed delivery address when an individual order is opened. This keeps the summaries in memory and avoids an additional plaintext copy of contacts or orders in the database.

<a name="shop-texte-und-kontakt"></a>

## Shop texts and contact messages

**Shop texts** (native shop) replace the built-in copy per language: the home page eyebrow, title, italic title and introduction, the subtitle in the footer and the introduction on the contact page. You can also replace the home page image. Empty fields fall back to the default text. The shop name and logo are set in the layout editor. Imprint, terms, privacy and cookie texts remain under **Legal pages**. Search engines see the edited texts in the page title and description.

The **contact page** (`/en/contact`, `/de/kontakt`) shows the company, address and email from the merchant details. In the native shop it also has a form. Messages are stored encrypted and appear under **Messages**, where you can reply by email, mark them as done or delete them. A hidden field catches simple bots, and each source address can send 20 messages in five minutes.

| Action | Access | Input | Result |
| --- | --- | --- | --- |
| `contact.send` | Guest | `name`, `email`, `message` (10–4,000 characters), optional `lang` | `{"received": true}` |
| `contact.list` | Admin | Optional `state`: `open` (default) or `all` | Messages, newest first |
| `contact.update` | Admin | `id`, `state`: `new`, `done` or `deleted` | `true` |

`merchant.save` accepts `content` with the keys `heroSmall`, `heroTitle`, `heroItalic`, `heroText`, `footerLine` and `contactIntro`, each an object with texts per language, plus `heroImage` as an image path.
