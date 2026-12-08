"""Editable shop texts and the contact form of the native shop."""
import tempfile
import unittest
from pathlib import Path
from test_actions import CREDS
from test_storefront import Client, Server


class Content(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.server = Server(Path(tmp.name))
        self.addCleanup(self.server.close)
        self.admin = Client(self.server)
        self.ok(self.admin, "account.register", {**CREDS, "email": "owner@example.test"})
        self.server.grant("owner@example.test")

    def call(self, client, name, args=None):
        status, body, _ = client.request("/api/v1/actions/" + name, {} if args is None else args)
        return status, body

    def ok(self, client, name, args=None):
        status, body = self.call(client, name, args)
        self.assertEqual(status, 200, (name, body))
        return body["value"]

    def save(self, **changes):
        settings = self.ok(self.admin, "merchant.settings")["settings"]
        update = {k: settings[k] for k in ("company", "email", "address", "vatId", "currency", "selling", "taxMode",
                                           "countries", "shippingCents", "categories", "legal", "revision",
                                           "currencies", "taxClasses", "downloads", "content")}
        update.update(changes)
        return self.call(self.admin, "merchant.save", update)

    def test_edited_texts_replace_the_defaults_per_language(self):
        status, _ = self.save(company="Atelier Nord", address="Hafenstraße 1\n20457 Hamburg",
                              content={"heroTitle": {"en": "Made in Hamburg", "de": "   "},
                                       "footerLine": {"en": "Small batch ceramics"}})
        self.assertEqual(status, 200)
        page = self.admin.request("/en", headers={"Accept": "text/html"})[1].decode()
        self.assertIn("Made in Hamburg", page)
        self.assertIn("Lighting, ceramics", page)  # untouched keys keep their default
        german = self.admin.request("/de", headers={"Accept": "text/html"})[1].decode()
        hero = german.split('id="initial-state"')[0]
        self.assertNotIn("Made in Hamburg", hero)  # whitespace-only means "use the default"
        self.assertIn("Objekte mit", hero)
        state = self.ok(Client(self.server), "shop.state")
        self.assertEqual(state["commerce"]["content"]["footerLine"], {"en": "Small batch ceramics"})
        self.assertEqual(self.save(content={"price": {"en": "free"}})[0], 400)
        self.assertEqual(self.save(content={"heroText": {"en": "x" * 401}})[0], 400)
        self.assertEqual(self.save(content={"heroImage": "https://tracker.test/pixel.png"})[0], 400)
        self.assertEqual(self.save(content={"heroImage": "/img/fold.webp"})[0], 200)
        self.assertIn('src="/img/fold.webp"', self.admin.request("/en", headers={"Accept": "text/html"})[1].decode())
        contact = self.admin.request("/en/contact", headers={"Accept": "text/html"})[1].decode()
        self.assertIn("Atelier Nord", contact)
        self.assertIn("Hafenstraße 1", contact)

    def test_contact_messages_are_stored_encrypted_and_listed_for_admins(self):
        guest = Client(self.server)
        message = {"name": "Ada", "email": "ada@example.test", "message": "Is the Arc lamp dimmable?", "lang": "en"}
        self.assertEqual(self.ok(guest, "contact.send", message), {"received": True})
        self.assertEqual(self.ok(guest, "contact.send", {**message, "website": "http://spam.test"}), {"received": True})
        self.assertEqual(self.call(guest, "contact.send", {**message, "message": "short"})[0], 400)
        self.assertEqual(self.call(guest, "contact.send", {**message, "email": "nope"})[0], 400)
        self.assertEqual(self.call(guest, "contact.list")[0], 403)
        inbox = self.ok(self.admin, "contact.list")
        self.assertEqual([(m["name"], m["message"], m["state"]) for m in inbox],
                         [("Ada", "Is the Arc lamp dimmable?", "new")])
        database = (self.server.data / "rgl.sqlite").read_bytes()
        self.assertNotIn(b"dimmable", database)
        self.ok(self.admin, "contact.update", {"id": inbox[0]["id"], "state": "done"})
        self.assertEqual(self.ok(self.admin, "contact.list"), [])
        self.assertEqual(len(self.ok(self.admin, "contact.list", {"state": "all"})), 1)
        self.ok(self.admin, "contact.update", {"id": inbox[0]["id"], "state": "deleted"})
        self.assertEqual(self.ok(self.admin, "contact.list", {"state": "all"}), [])
        self.assertEqual(self.call(self.admin, "contact.update", {"id": inbox[0]["id"], "state": "done"})[0], 404)


if __name__ == "__main__":
    unittest.main()
