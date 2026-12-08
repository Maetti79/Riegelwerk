# Run your own demo shop

**English** · [Deutsch](demo-shop.de.md) · [Operations](operations.md)

The native C++ server runs a complete example store for **Demo GmbH**. The first start seeds six products, four categories and EUR and USD price lists. Shopping, vouchers, customer accounts and PDF invoices work locally with Stripe and SMTP switched off. The browser supports German, English, French, Italian and Spanish.

## Try the hosted checkout

1. Open the [demo shop](https://riegelwerk.maetti79.chatgpt.site/en), choose EUR or USD, and add one **Ripple** cup to the cart. The sample price is EUR 34 or USD 39.
2. Go to checkout, sign in with your shop email and password and select **Use demo voucher**. Each account starts with EUR 100 and USD 100 in separate balances. Checkout shows how much credit you have left in the selected currency.
3. Review the amount, tick the box for a non-binding test order and select **Place test order**. This also works if the voucher only covers part of the total. The shop simulates the remainder. It does not request payment details or a real address, charge money or ship goods.
4. The receipt opens automatically. Keep the order number. You can reopen the order from **My account → Orders**. With the sample prices and an unused balance, one cup leaves EUR 66 or USD 61 for another order in that currency.

## Shop account and recovery

Register with your email address and a password of at least twelve characters. The shop displays a one-time recovery code to save in your password manager. Under **Sign in → Forgot your password?**, use it to set a new shop password. Recovery gives you a replacement code and ends existing sessions. Enrolled passkeys stay with the account. Shops with transactional email configured also offer a recovery link by email.

Passkeys are optional for customers. Opening the administration area requires the designated administrator’s password and passkey verification.

## Addresses and passkeys

Under **My account → My addresses**, choose **Add addresses**. Enter your shipping address. Leave **Use the shipping address for billing** selected or enter a separate billing address, then choose **Save**. To change either address later, choose **Edit addresses**. Saving an address is optional for the hosted test order.

On the native shop a registered customer can add an optional passkey under **My account** and use it to sign in. On the hosted shop, sign in with your shop password first, then select **Add a passkey or security key** in your account. If you already enrolled a key, select **Verify a security key** when asked to unlock your saved addresses. If an embedded preview does not show the device prompt, open the account page at the shop’s own HTTPS address in a new tab. Start the passkey action there and confirm on your device. [Open the hosted account page](https://riegelwerk.maetti79.chatgpt.site/en/account)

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

Open <http://127.0.0.1:8080/en/admin>. Each deployment has its own administrator and key store. Use your configured HTTPS shop address when enrolling hardware keys. [Access, TLS and backups](operations.md)

## Test a merchant-issued voucher on the native shop

For a quick test as a customer, leave Stripe unconfigured, sign in and select **Use demo voucher** at checkout. To try the operator’s workflow with a chosen face value, follow the steps below.

1. In the back office, open **Sales → Vouchers**. Issue a USD 100 voucher and copy its displayed code. The list shows its last four characters and remaining balance.
2. Open a separate browser profile as a customer. Choose USD, search for **Ripple**, add one cup and register at checkout. Enter the shipping address and, if different, a billing address.
3. Apply the voucher. The seeded cup costs USD 39 with default shipping. Confirm the zero balance due. The order receipt links to the invoice PDF and the voucher keeps USD 61. The same flow works without a voucher as a simulated demo order.
4. In administration, open the customer, inspect the order and select USD in reports. EUR and USD totals are calculated separately. Edit products, categories, product images and brand design in their respective sections.

## Configure an installation

| In the back office | In the private server configuration |
| --- | --- |
| Merchant identity and address, separate product prices in EUR and USD, delivery countries, shipping and tax treatment | Database and data directory, HTTPS origin and certificate, encryption key directory, SMTP and Stripe credentials, image normalization |
| Imprint, terms, privacy and cookie text for each language | `RGL_CONFIG` selects the file. The admin view shows integration status and the data path. |

Prices are explicit price lists. Currency selection never runs a conversion. The sample legal pages identify the demo operator. Optional storage for language and theme preferences is selected on the cookies page. The shop retains operational session cookies for the cart and authentication. Replace the sample content and settings when adapting the store. Sending an invoice by email requires a configured mail server and a verified recipient. [SMTP setup](operations.md)

To test a native card payment, configure the private Stripe test keys, then check out with an amount still due. You can download the PDF invoice once the payment is confirmed. [Configure Stripe test mode](payments.md)
