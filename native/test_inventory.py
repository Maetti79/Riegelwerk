"""Tax classes, further currencies, stock levels and digital products in the native shop."""
import base64
import json
import os
import tempfile
import unittest
import uuid
from pathlib import Path
import test_stripe as stripe_fixture
from test_actions import CREDS, order
from test_storefront import Client, Server

CLASSES = [
    {"id": "standard", "labels": {l: "Standard" for l in ("de", "en", "fr", "it", "es")}, "rateBps": 1900},
    {"id": "reduced", "labels": {l: "Reduced" for l in ("de", "en", "fr", "it", "es")}, "rateBps": 700},
]


def call(client, name, args=None):
    status, body, _ = client.request("/api/v1/actions/" + name, {} if args is None else args)
    return status, body


class Shop(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.server = Server(Path(tmp.name))
        self.addCleanup(self.server.close)
        self.admin = Client(self.server)
        self.ok(self.admin, "account.register", {**CREDS, "email": "owner@example.test"})
        self.server.grant("owner@example.test")
        self.buyer = Client(self.server)
        self.ok(self.buyer, "account.register", {**CREDS, "email": "buyer@example.test"})

    def ok(self, client, name, args=None):
        status, body = call(client, name, args)
        self.assertEqual(status, 200, (name, body))
        return body["value"]

    def merchant(self, **changes):
        current = self.ok(self.admin, "merchant.settings")["settings"]
        update = {k: current[k] for k in ("company", "email", "address", "vatId", "currency", "selling", "taxMode",
                                          "taxRateBps", "countries", "shippingCents", "categories", "legal", "revision",
                                          "currencies", "taxClasses", "downloads")}
        update.update(changes)
        return self.ok(self.admin, "merchant.save", update)

    def product(self, **changes):
        stored = next(p for p in self.ok(self.admin, "products.list") if p["id"] == "ripple")
        record = {k: stored[k] for k in ("id", "name", "category", "kind", "description", "material", "size",
                                         "price", "rank", "active", "image")}
        record.update(changes)
        return call(self.admin, "product.save", record)

    def test_tax_classes_split_vat_per_rate(self):
        self.merchant(taxMode="inclusive_vat", taxClasses=CLASSES, shippingCents={"EUR": 500, "USD": 500})
        self.assertEqual(self.product(taxClass="reduced")[0], 200)
        self.ok(self.buyer, "basket.set", {"id": "ripple", "qty": 2})
        self.ok(self.buyer, "basket.set", {"id": "arc", "qty": 1})
        quote = self.ok(self.buyer, "checkout.quote", {"currency": "EUR"})
        products = {p["id"]: p["price"] for p in self.ok(self.buyer, "products.list")}
        reduced, standard = 2 * products["ripple"], products["arc"] + 500
        expected = {"reduced": (reduced, round(reduced * 700 / 10700)),
                    "standard": (standard, round(standard * 1900 / 11900))}
        self.assertEqual({t["class"]: (t["gross"], t["tax"]) for t in quote["taxes"]}, expected)
        self.assertEqual(quote["tax"], sum(t for _, t in expected.values()))
        # A class still used by a product cannot be removed.
        status, body = call(self.admin, "merchant.save", {**self.ok(self.admin, "merchant.settings")["settings"],
                                                          "taxClasses": CLASSES[:1]})
        self.assertEqual((status, body["error"]), (409, "taxClassInUse"))
        self.assertEqual(self.product(taxClass="missing")[0], 400)

    def test_further_currencies_need_a_price_and_must_be_enabled(self):
        self.assertEqual(call(self.buyer, "commerce.currency", {"currency": "CHF"})[0], 400)
        self.merchant(currencies=["EUR", "USD", "CHF"], shippingCents={"EUR": 0, "USD": 0, "CHF": 700})
        self.assertEqual(self.product(prices={"CHF": 4200})[0], 200)
        self.assertEqual(self.product(prices={"XYZ": 4200})[0], 400)
        self.ok(self.buyer, "commerce.currency", {"currency": "CHF"})
        self.ok(self.buyer, "basket.set", {"id": "ripple", "qty": 1})
        quote = self.ok(self.buyer, "checkout.quote", {"currency": "CHF"})
        self.assertEqual((quote["currency"], quote["subtotal"], quote["shipping"]), ("CHF", 4200, 700))
        placed = self.ok(self.buyer, "order.place", {**order(), "currency": "CHF"})
        self.assertTrue(placed["id"].startswith("RGL-"))
        self.ok(self.buyer, "basket.set", {"id": "arc", "qty": 1})
        self.assertEqual(call(self.buyer, "checkout.quote", {"currency": "CHF"})[1]["error"], "unavailable")
        page = self.buyer.request("/en/catalog?currency=CHF", headers={"Accept": "text/html"})[1]
        self.assertIn(b"CHF", page)

    def test_stock_is_reserved_by_orders_and_limits_the_cart(self):
        self.assertEqual(self.product(stock=2)[0], 200)
        self.assertEqual(call(self.buyer, "basket.set", {"id": "ripple", "qty": 3})[1]["error"], "outOfStock")
        self.ok(self.buyer, "basket.set", {"id": "ripple", "qty": 2})
        other = Client(self.server)
        self.ok(other, "account.register", {**CREDS, "email": "other@example.test"})
        self.ok(other, "basket.set", {"id": "ripple", "qty": 1})
        self.ok(self.buyer, "order.place", order())
        stored = next(p for p in self.ok(self.admin, "products.list") if p["id"] == "ripple")
        self.assertEqual(stored["stock"], 0)
        status, body = call(other, "order.place", order())
        self.assertEqual((status, body["error"]), (409, "outOfStock"))
        # Saving the product without a stock field keeps the stored level.
        self.assertEqual(self.product()[0], 200)
        self.assertEqual(next(p for p in self.ok(self.admin, "products.list") if p["id"] == "ripple")["stock"], 0)
        self.assertEqual(self.product(stock=None)[0], 200)
        self.assertNotIn("stock", next(p for p in self.ok(self.admin, "products.list") if p["id"] == "ripple"))

    def upload(self, data, name="Manual.pdf"):
        started = self.ok(self.admin, "file.start", {"name": name, "size": len(data)})
        size = started["chunkSize"]
        for seq, offset in enumerate(range(0, len(data), size)):
            chunk = {"id": started["id"], "seq": seq, "data": base64.b64encode(data[offset:offset + size]).decode()}
            self.ok(self.admin, "file.append", chunk)
            self.ok(self.admin, "file.append", chunk)  # A retry is harmless.
        status, body = call(self.admin, "file.finish", {"id": started["id"]})
        self.assertEqual(status, 200, body)
        return started["id"]

    def test_digital_products_deliver_limited_downloads_to_the_buyer_only(self):
        data = os.urandom(120_000)
        self.assertEqual(call(self.buyer, "file.start", {"name": "x", "size": 1})[0], 403)
        file = self.upload(data)
        self.assertEqual(self.product(type="digital")[0], 400)
        self.assertEqual(self.product(type="digital", download=file)[0], 200)
        self.merchant(downloads={"days": 3, "limit": 2}, shippingCents={"EUR": 900, "USD": 900})
        self.ok(self.buyer, "basket.set", {"id": "ripple", "qty": 1})
        self.assertEqual(self.ok(self.buyer, "checkout.quote", {"currency": "EUR"})["shipping"], 0)
        self.ok(self.buyer, "order.place", order())
        grants = self.ok(self.buyer, "downloads.list")
        self.assertEqual([(g["name"], g["remaining"], g["size"]) for g in grants], [("Ripple", 2, len(data))])
        url = grants[0]["url"]
        stranger = Client(self.server)
        self.ok(stranger, "account.register", {**CREDS, "email": "stranger@example.test"})
        self.assertEqual(stranger.request(url, method="GET")[0], 404)
        self.assertEqual(Client(self.server).request(url, method="GET")[0], 401)
        status, body, headers = self.buyer.request(url, method="GET")
        self.assertEqual((status, body), (200, data))
        self.assertIn("attachment", headers["Content-Disposition"])
        status, part, _ = self.buyer.request(url, method="GET", headers={"Range": "bytes=100000-100009"})
        self.assertEqual((status, part), (206, data[100000:100010]))
        self.assertEqual(self.buyer.request(url, method="GET")[0], 200)
        self.assertEqual(self.buyer.request(url, method="GET")[0], 404)


class PaidStock(unittest.TestCase):
    action = stripe_fixture.Payments.action
    hook = stripe_fixture.Payments.hook

    def setUp(self):
        stripe_fixture.Payments.setUp(self)

    def test_expired_payment_returns_stock(self):
        admin = Client(self.server)
        self.assertEqual(self.action(admin, "account.register", {**CREDS, "email": "op@example.test"})[0], 200)
        self.server.grant("op@example.test")
        stored = next(p for p in self.action(admin, "products.list", {})[1]["value"] if p["id"] == "ripple")
        record = {k: stored[k] for k in ("id", "name", "category", "kind", "description", "material", "size",
                                         "price", "rank", "active", "image")}
        self.assertEqual(self.action(admin, "product.save", {**record, "stock": 1})[0], 200)
        self.assertEqual(self.action(self.user, "basket.set", {"id": "ripple", "qty": 1})[0], 200)
        quote = self.action(self.user, "checkout.quote", {"currency": "EUR"})[1]["value"]
        placed = self.action(self.user, "order.place", {**order(), "expectedTotal": quote["total"]})[1]["value"]
        self.assertTrue(self.action(self.user, "order.pay", {"id": placed["id"]})[1]["value"]["url"])
        level = lambda: next(p for p in self.action(admin, "products.list", {})[1]["value"] if p["id"] == "ripple")["stock"]
        self.assertEqual(level(), 0)
        session = next(iter(self.mock.sessions.values()))[1]
        self.assertEqual(self.hook({**session, "status": "expired"}, "checkout.session.expired"), 200)
        self.assertEqual(level(), 1)


if __name__ == "__main__":
    unittest.main()
