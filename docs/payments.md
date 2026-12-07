# Stripe Checkout

**English** · [Deutsch](payments.de.md) · [All guides](README.md)

The native C++ shop accepts one-time EUR and USD card payments through Stripe Checkout. Stripe is optional. The default setting, `"stripe": null`, creates demo orders locally. The hosted Worker preview lets customers try a simulated purchase with personal demo credit. [Try the hosted checkout](demo-shop.md#try-the-hosted-checkout)

## Configure test mode

In the native back office, **Settings → Payments, email and server** shows the active Stripe mode. To change it, edit the private JSON file selected by `RGL_CONFIG`. The supplied systemd service uses `/opt/riegelwerk/private/settings.json`. Stripe credentials belong in that file on the server. [Linux service setup](operations.md)

1. Set `publicOrigin` to the canonical shop origin. Register the public HTTPS endpoint `/api/webhooks/stripe` in your Stripe testing environment. Stripe must be able to reach it without a customer session.
2. Select `checkout.session.completed`, `checkout.session.expired` and `checkout.session.async_payment_succeeded`. Copy the endpoint signing secret and your test secret API key into the private settings file. Keep its mode at 0600 and restart the native service.
3. Check the active mode in the back office. As a customer, add a product and check out with an amount due. On the Stripe test page, enter the test card `4242 4242 4242 4242`, a future expiry date and any three-digit CVC. After Stripe confirms payment, open the order in **My account** for the PDF invoice. The payment also appears in Stripe's testing environment. [Stripe test cards](https://docs.stripe.com/testing)

The relevant private settings look like this. Replace the example values with credentials from the same Stripe environment.

```json
{
  "publicOrigin": "https://shop.example.org",
  "stripe": {
    "mode": "test",
    "secretKey": "<Stripe test secret key>",
    "webhookSecret": "<endpoint signing secret>"
  }
}
```

For local testing, the Stripe CLI can forward events to a loopback listener. Use the signing secret printed by that listener and place a fresh shop order to obtain a matching Checkout Session.

```sh
stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded --forward-to http://127.0.0.1:8080/api/webhooks/stripe
```

## Value vouchers

In the native back office, use **Sales → Vouchers** to issue a voucher in a single currency. `checkout.quote` returns the product total, shipping, voucher credit and remaining amount due. A voucher covering the full order settles locally. A partial voucher reserves credit while Stripe collects the remaining amount. Test/demo balances are separate from live balances. [Walk through a sample order](demo-shop.md)

## Actions and settlement

| Action | Result |
| --- | --- |
| `order.place` | Saves the customer’s order, prices and integer-cent total. Reuse the same order key when retrying. |
| `order.pay` with `{"id":"…"}` | Opens or resumes the customer’s Stripe Checkout Session. Open the returned `url` in a browser to enter card details. |
| `payment.status` with `{"id":"…"}` | Returns `pending`, `paid`, `expired`, `canceled` or `demo`. |

The storefront, HTTP API and MCP invoke these same customer-only actions. The receipt displays the saved order state. Only a signed Stripe event matching the order, attempt, currency and amount can mark it paid. Pending payments hold back invoice delivery and fulfillment. When a payment session with a reserved voucher expires, the shop releases the balance and closes that payment. Start a new order to use the balance again. An expired payment without a voucher can start another session for the same order. A lost provider response is retried using the persisted attempt key. If that attempt is beyond Stripe’s creation window and no session ID or signed event was received, reconcile the order in Stripe before taking another payment.

Live mode also requires complete merchant details, localized legal text, delivery and tax settings, and the explicit sales switch in administration. Enable live mode with a live API key, the live endpoint signing secret and an HTTPS origin. Existing demo and test orders retain their original modes. Set `stripe` to `null` to return new orders to demo checkout. Configure refunds in Stripe separately.

[Stripe Checkout](https://docs.stripe.com/payments/checkout) · [Webhook signatures](https://docs.stripe.com/webhooks/signature) · [Native operations](operations.md)
