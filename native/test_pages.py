"""Shop title and subtitle, category descriptions and order, and static pages in the native shop."""
import json
import tempfile
import unittest
from pathlib import Path

from test_actions import CREDS
from test_storefront import ROOT, Client, Server


class Pages(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.server = Server(Path(tmp.name), extra_env={"RGL_SEO_ORIGIN": "https://shop.example.test", "RGL_SEO_INDEX": "true"})
        self.addCleanup(self.server.close)
        self.admin = Client(self.server)
        self.ok(self.admin, "account.register", {**CREDS, "email": "owner@example.test"})
        self.server.grant("owner@example.test")

    def call(self, client, name, args=None):
        status, body, _ = client.request("/api/v1/actions/" + name, {} if args is None else args)
        return status, body["value"] if status == 200 else body["error"]

    def ok(self, client, name, args=None):
        status, value = self.call(client, name, args)
        self.assertEqual(status, 200, (name, value))
        return value

    def save(self, **changes):
        settings = self.ok(self.admin, "merchant.settings")["settings"]
        update = {k: settings[k] for k in ("company", "email", "address", "vatId", "currency", "selling", "taxMode",
                                           "countries", "shippingCents", "categories", "legal", "revision",
                                           "currencies", "taxClasses", "downloads", "content")}
        update["pages"] = settings.get("pages", [])
        update.update(changes)
        return self.call(self.admin, "merchant.save", update)

    def html(self, path):
        status, body, _ = Client(self.server).request(path, headers={"Accept": "text/html"})
        return status, body.decode() if isinstance(body, bytes) else body

    def test_title_and_subtitle(self):
        design = json.loads((ROOT / "shop/design.json").read_text())
        self.ok(self.admin, "design.save", {**design, "brand": "Atelier Nord"})
        self.assertEqual(self.save(content={"footerLine": {"en": "Ceramics from Hamburg", "de": "Keramik aus Hamburg"}})[0], 200)
        _, home = self.html("/en")
        self.assertIn("<title data-rgl-seo>Ceramics from Hamburg · Atelier Nord</title>", home)
        _, german = self.html("/de")
        self.assertIn("Keramik aus Hamburg · Atelier Nord", german)
        _, catalog = self.html("/en/collection")
        self.assertIn("· Atelier Nord</title>", catalog)
        self.assertEqual(self.ok(self.admin, "mail.preview", {"type": "password.reset", "lang": "en"})["subject"],
                         "Set a new password for Atelier Nord")

    def test_category_descriptions_and_order(self):
        categories = self.ok(self.admin, "merchant.settings")["settings"]["categories"]
        counts = self.ok(self.admin, "merchant.settings")["categoryCounts"]
        self.assertGreater(sum(counts.values()), 0)
        reordered = list(reversed(categories))
        reordered[0] = {**reordered[0], "descriptions": {"en": "Lamps for every room.\nHand made in Hamburg.", "de": " "}}
        self.assertEqual(self.save(categories=reordered)[0], 200)
        state = self.ok(Client(self.server), "shop.state")
        self.assertEqual([c["id"] for c in state["commerce"]["categories"]], [c["id"] for c in reordered])
        self.assertEqual(state["commerce"]["categories"][0]["descriptions"], {"en": "Lamps for every room.\nHand made in Hamburg."})
        first = reordered[0]["id"]
        _, page = self.html("/en/category/" + first)
        self.assertIn("<p>Lamps for every room.</p>", page)
        self.assertIn('<meta data-rgl-seo name="description" content="Lamps for every room. Hand made in Hamburg.">', page)
        long = {**reordered[0], "descriptions": {"en": "x" * 601}}
        self.assertEqual(self.save(categories=[long] + reordered[1:])[1], "field.description")
        foreign = {**reordered[0], "descriptions": {"xx": "Hallo"}}
        self.assertEqual(self.save(categories=[foreign] + reordered[1:])[1], "field.description")

    def test_static_pages(self):
        about = {"id": "about", "published": True, "footer": True,
                 "title": {"en": "About us", "de": "Über uns"},
                 "body": {"en": "We make lamps.\n\n<script>alert(1)</script>", "de": "Wir machen Leuchten."}}
        draft = {"id": "shipping", "published": False, "footer": True, "title": {"en": "Shipping"}, "body": {"en": "Soon."}}
        italian = {"id": "storia", "published": True, "footer": False, "title": {"it": "La nostra storia"}, "body": {"it": "Dal 1990."}}
        self.assertEqual(self.save(pages=[about, draft, italian])[0], 200)
        status, page = self.html("/en/page/about")
        self.assertEqual(status, 200)
        self.assertIn("<h1>About us</h1>", page)
        self.assertIn("<p>We make lamps.</p>", page)
        self.assertNotIn("<script>alert(1)</script>", page)
        self.assertIn("&lt;script&gt;", page)
        self.assertIn("<title data-rgl-seo>About us · Riegelwerk</title>", page)
        status, german = self.html("/de/seite/about")
        self.assertEqual(status, 200)
        self.assertIn("<h1>Über uns</h1>", german)
        # A page in one language is shown in that language elsewhere instead of staying empty.
        self.assertIn("<h1>La nostra storia</h1>", self.html("/en/page/storia")[1])
        for path in ("/en/page/shipping", "/en/page/missing", "/en/page/About"):
            with self.subTest(path=path):
                self.assertEqual(self.html(path)[0], 404)
        _, home = self.html("/en")
        self.assertIn('href="/en/page/about">About us</a>', home)
        self.assertNotIn("/en/page/shipping", home)
        self.assertNotIn("/en/page/storia\"", home)  # published, but not linked in the footer
        # Visitors receive titles for links, and a text only for the page they open.
        state = Client(self.server).request("/api/page/en")[1]["state"]["commerce"]
        self.assertEqual([p["id"] for p in state["pages"]], ["about", "storia"])
        self.assertNotIn("body", state["pages"][0])
        self.assertNotIn("page", state)
        opened = Client(self.server).request("/api/page/en/page/about")[1]["state"]["commerce"]["page"]
        self.assertEqual(opened["title"]["en"], "About us")
        sitemap = Client(self.server).request("/sitemap.xml")[1]
        sitemap = sitemap.decode() if isinstance(sitemap, bytes) else sitemap
        self.assertIn("https://shop.example.test/en/page/about", sitemap)
        self.assertNotIn("/page/shipping", sitemap)
        for bad in ({**about, "id": "About"}, {**about, "id": "../x"}, {**about, "title": {}},
                    {**about, "body": {"en": "x" * 20001}}, {**about, "extra": 1}, {**about, "published": "yes"}):
            with self.subTest(bad=str(bad)[:50]):
                self.assertEqual(self.save(pages=[bad])[1], "field.pages")
        self.assertEqual(self.save(pages=[about, {**draft, "id": "about"}])[1], "field.pages")
        self.assertEqual(self.save(pages=[{**draft, "id": "p" + str(i)} for i in range(31)])[1], "field.pages")
        self.assertEqual(self.call(Client(self.server), "merchant.save", {"pages": []})[0], 403)


if __name__ == "__main__":
    unittest.main(verbosity=2)
