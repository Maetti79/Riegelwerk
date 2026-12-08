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

## Emails, password reset and the order workflow

The native shop writes every customer email to an encrypted **outbox** in the same transaction as the change it reports, and a background worker delivers it over SMTP with TLS 1.3. A rolled-back change never sends a message, and a message survives a restart or an SMTP outage: delivery retries six times with growing pauses. Without `smtp` settings messages are kept as **held** and can be sent later from **Outbox**. Each message carries `Auto-Submitted: auto-generated`, the shop name as sender name and an RFC 2047 encoded subject.

| Message | Sent when | Placeholders |
| --- | --- | --- |
| Sign-up: confirm email | A customer registers or asks for a new link | `name`, `shop`, `link` |
| Password reset | Someone asks for a reset for a registered address | `name`, `shop`, `link`, `minutes` |
| Order confirmation (with invoice PDF) | A demo or voucher order is placed, or Stripe confirms the payment | `name`, `shop`, `order`, `items`, `total`, `link` |
| Cancellation | An administrator cancels the order | `name`, `shop`, `order`, `total`, `reason`, `link` |
| Shipping confirmation | An administrator marks the order as shipped | `name`, `shop`, `order`, `carrier`, `tracking`, `link` |
| Return received | An administrator records the return | `name`, `shop`, `order`, `link` |
| Refund | A refund succeeds | `name`, `shop`, `order`, `amount`, `link` |
| Contact message (to you) | Someone uses the contact form; goes to the contact email from the merchant details | `name`, `email`, `message`, `shop` |

Under **Emails** you edit the subject and body of each message per language as plain text with `{{placeholders}}`, preview the result with sample values and restore the built-in text by saving empty fields. Unknown placeholders and line breaks in the subject are rejected, so a template cannot add mail headers. Under **Invoice template** you set the title, an introduction and a footer (for example bank details) per language and download a sample PDF.

**Order messages go only to confirmed mailboxes.** The sign-up message contains a confirmation link; following it, or completing a password reset, confirms the address. Until then an account receives only the confirmation and reset messages, so nobody can use the shop to send mail to an address they do not control. The account page reminds the customer and offers a new link.

**Password reset.** The answer to a reset request is the same whether or not the address has an account. Each source can ask 10 times and each address 3 times in five minutes. The link is valid for 60 minutes and works once. Setting the new password signs the account out on every device, lifts a lockout from failed sign-ins and confirms the mailbox. Links travel in the URL fragment (`#…`), which browsers never send to a server, and the delivered copy in the outbox keeps only recipient and subject.

**Order workflow.** The order detail in the back office offers the next steps:

- **Ship** a paid order with optional carrier and tracking number. The customer sees both on the order page.
- **Return received** for a shipped order, optionally putting the items back in stock.
- **Refund** any part of the amount paid. Card payments are refunded through the Stripe Refunds API with the refund id as idempotency key: after a timeout the same action repeats the same refund and never pays twice. Demo orders record the refund only.
- **Cancel** an order that has not shipped. An open Stripe Checkout Session is expired first, so it can no longer be paid; if Stripe already completed it, the shop waits for the payment event. Cancelling a paid order puts stock back, ends download links, returns voucher value and refunds the rest unless you untick it.

The revenue figures subtract refunds. Canceled and returned orders change only through these actions. A canceled order has no invoice download; if you need a credit note for an order that was already invoiced, issue it outside the shop for now.

| Action | Access | Input | Result |
| --- | --- | --- | --- |
| `account.verify` | Guest | `token` | `{"verified": true}` |
| `account.verify.resend` | Customer | Optional `lang` | `{"sent": true}` or `{"verified": true}` |
| `password.reset.request` | Guest | `email`, optional `lang` | `{"sent": true}` |
| `password.reset.complete` | Guest | `token`, `password` (12+ characters) | `{"reset": true}` |
| `mail.templates` | Admin | – | Types, placeholders, built-in and changed texts, invoice template |
| `mail.template.save` | Admin | `type`, `lang`, `subject`, `body` | `true` |
| `mail.preview` | Admin | `type`, `lang`, optional draft `subject`, `body` | Rendered `subject` and `body` |
| `mail.outbox` | Admin | Optional `state` | Latest 100 messages |
| `mail.retry` | Admin | `id` | `true` |
| `invoice.template.save` | Admin | `lang`, `title`, `intro`, `footer` | `true` |
| `invoice.preview` | Admin | `lang`, `title`, `intro`, `footer` | Base64 PDF |
| `order.ship` | Admin | `id`, optional `carrier`, `tracking`, `notify` | `{"status": "shipped"}` |
| `order.return` | Admin | `id`, optional `restock`, `note`, `notify` | `{"status": "returned"}` |
| `order.refund` | Admin | `id`, `amount` in cents, optional `reason` | Refund id, amount and state |
| `order.cancel` | Admin | `id`, optional `reason`, `refund` (default `true`) | `{"status": "canceled"}` plus the refund |

Links in messages use `publicOrigin` from the private configuration. Set it to the shop's public HTTPS address.

## API keys for agents and scripts

Under **API keys** you create keys for AI agents, MCP clients and scripts. A key acts for the administrator who created it, but only within its **scopes**, and it can never sign in, confirm a password, manage keys or accounts, or act as a customer. Send it as `Authorization: Bearer rgl_…` to `/api/v1/actions/<action>` or `/mcp`; browsers never accept it from a cookie.

| Scope | Allows |
| --- | --- |
| `shop:read` | Reports, orders, customers, settings, templates, outbox, catalog export |
| `catalog:write` | Products, images, digital files |
| `orders:write` | Order status, shipping, returns, contact messages |
| `payments:write` | Refunds, cancellations, vouchers |
| `settings:write` | Merchant details, layout, email and invoice templates, resending mail |

Each admin action declares its scope in `shop/operations.json`, and the action list (`GET /api/v1/actions`, MCP `tools/list`) shows it, so an agent can see which key it needs. The secret is shown once; the database keeps only an HMAC. Keys expire after 1 to 365 days (default 90), can be revoked at once, stop working when their creator loses admin rights, and allow about 300 calls a minute. Every call is recorded with action and result (newest 10,000 per key). At most 20 keys are active.

**Password confirmation.** Refunds, cancellations, issuing vouchers, saving merchant details and creating or revoking keys need a password or passkey proof from the last ten minutes. Signing in counts; later the back office asks for the password and then repeats the action. A key with `payments:write` or `settings:write` needs no password: the scope is the permission.

| Action | Access | Input | Result |
| --- | --- | --- | --- |
| `account.confirm` | Customer (session) | `password` | `{"confirmed": true, "seconds": 600}` |
| `apikey.list` | Admin (session) | – | Keys with name, scopes, expiry, last use, call count |
| `apikey.create` | Admin (session, confirmed) | `name`, `scopes`, optional `days` | `id` and the `token`, shown once |
| `apikey.revoke` | Admin (session, confirmed) | `id` | `true` |

Errors: `scope` (the key lacks the scope), `stepUp` (confirm the password first), `keyLimit` (20 active keys).


## Shop title, categories and pages

**Shop** holds the shop's title and subtitle. The title (shop name) appears in the header, the browser tab, search results and as the sender name of emails; it is the same value as the brand in the layout editor. The subtitle is one sentence per language; it appears in the footer and, when set, as the home page title ("Subtitle · Title"). Invoices and the imprint keep the legal company name from the merchant details.

**Categories** have a URL identifier and a name in each language, plus an optional description per language (up to 600 characters). The description introduces the category page and becomes its search description. Arrange categories with *Move up* and *Move down*; the storefront uses this order. Each category shows how many products use it, and a category in use cannot be removed.

**Pages** are your own static pages, such as "About us" or "Shipping and returns", next to the legal pages (imprint, terms, privacy, cookies). Each page has a URL identifier (`/en/page/about`, `/de/seite/about`), a title and a text per language (a blank line starts a new paragraph, up to 20,000 bytes), and can be a draft, published, and linked in the footer. Drafts and unknown pages answer 404. A page written in one language only is shown in that language everywhere. Published pages are in the sitemap; visitors receive the titles for links and the text only of the page they open. At most 30 pages.

`merchant.save` accepts `descriptions` on each category and a `pages` array (`id`, `title`, `body`, `published`, `footer`). Errors: `field.description`, `field.pages`.
