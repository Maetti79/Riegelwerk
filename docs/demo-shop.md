# Run your own demo shop

**English** · [Deutsch](demo-shop.de.md) · [Operations](operations.md)

The native C++ server runs a complete example store for **Demo GmbH**. The first start seeds six products, four categories and EUR and USD price lists. Shopping, vouchers, customer accounts and PDF invoices work locally with Stripe and SMTP switched off. The browser supports German, English, French, Italian and Spanish.

## Start from source or an archive

Use Debian 13 on x86-64 and the system packages in the [operations guide](operations.md). From a source checkout, run `make -j2`. Alternatively, download the `riegelwerk-linux-x86_64` artifact from a successful [GitHub Actions run](https://github.com/Maetti79/Riegelwerk/actions/workflows/test.yml), unzip it, extract the contained `.tar.gz`, and enter the directory containing `build/rgl` and `shop/`.

Run these commands as your own user. The first two lines select a persistent location outside the project. Initialize the keys once per installation and keep them when restarting.

```sh
shop_state="$HOME/.local/state/riegelwerk-demo"
mkdir -p -m 700 "$shop_state"
export RGL_KEY_DIR="$shop_state/keys"
if [ ! -d "$RGL_KEY_DIR" ]; then ./build/rgl keys init "$RGL_KEY_DIR"; fi
./build/rgl serve shop/app.json --port 8080 --data "$shop_state/data"
```

Open <http://127.0.0.1:8080/en>, add an item and create an account at checkout. Open a second terminal in the same project directory to grant the operator role to your **existing** shop account. Substitute the address you used to register.

```sh
shop_state="$HOME/.local/state/riegelwerk-demo"
export RGL_KEY_DIR="$shop_state/keys"
./build/rgl grant-admin shop/app.json --data "$shop_state/data" owner@example.test
```

Open <http://127.0.0.1:8080/en/admin>. Each deployment has its own administrator and key store. A signed-in customer can add an optional passkey under **My account**. Use the configured HTTPS origin for hardware-key testing. Keep a second key for another device. [Access, TLS and backups](operations.md)

## Try a complete order

1. In the back office, open **Sales → Vouchers**. Issue a USD 100 voucher and copy its displayed code. The list shows its last four characters and remaining balance.
2. Open a separate browser profile as a customer. Choose USD, search for **Ripple**, add one cup and register at checkout. Enter the shipping address and, if different, a billing address.
3. Apply the voucher. The seeded cup costs USD 39 with default shipping. Confirm the zero balance due. The order receipt links to the invoice PDF and the voucher keeps USD 61. The same flow works without a voucher as a simulated demo order.
4. In administration, open the customer, inspect the order and select USD in reports. EUR and USD totals are calculated separately. Edit products, categories, product images and brand design in their respective sections.

## Configure an installation

| In the back office | In the private server configuration |
| --- | --- |
| Merchant identity and address, separate product prices in EUR and USD, delivery countries, shipping and tax treatment | Database and data directory, HTTPS origin and certificate, encryption key directory, SMTP and Stripe credentials, image normalization |
| Imprint, terms, privacy and cookie text for each language | `RGL_CONFIG` selects the file. The admin view shows integration status and the data path. |

Prices are explicit price lists. Currency selection never runs a conversion. The sample legal pages identify the demo operator. Optional storage for language and theme preferences is selected on the cookies page. The shop retains operational session cookies for the cart and authentication. Replace the sample content and settings when adapting the store. The optional [Stripe integration](payments.md) supports test payments with your own Stripe test account. Invoice delivery through [SMTP](operations.md) requires a configured mail server and a verified recipient.

The [hosted preview](https://riegelwerk.maetti79.chatgpt.site/en) uses the Worker adapter with platform sign-in. The downloadable native package contains the merchant settings, redeemable vouchers, Stripe integration and invoice generator used in this guide.
