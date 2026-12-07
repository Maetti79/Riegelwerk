# Shop administration

**English** · [Deutsch](management.de.md) · [All guides](README.md)

<a name="shopverwaltung"></a>

Sign in as an administrator and open `/en/admin` or `/de/verwaltung`. The dashboard shows total order value, order count, distinct buyers and average order value. It calculates monetary values from the line prices saved at checkout. In the native shop, choose EUR or USD for reports. In live mode revenue includes only settled live orders. The navigation groups reports, sales, catalog and settings. [Configure the shop and try a voucher](demo-shop.md)

<a name="recherchieren"></a>

## Find customers and orders

Date range, order status and search text filter the metrics, charts and order table together. Both date boundaries are inclusive UTC dates. When both bounds are set, ranges of up to 93 days use daily totals. Other ranges use monthly totals. Leave both dates empty to include the full history. Each chart also provides its exact values in a table.

Search orders by any part of an order number, customer ID, name or email address. A separate customer search includes registered profiles with no orders. The hosted shop also includes signed-in buyers who ordered before creating their optional shop profile. Each results page contains up to 20 entries.

Select a customer to see their contact details and ten most recent orders. For a longer history, filter the full order table to that customer. Open an order to see its items, quantities, unit prices, line totals, delivery address and processing status. The status selector offers **Received**, **Prepared** and **Completed**.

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
