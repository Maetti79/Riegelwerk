"""Public crawler endpoints and metadata of the native HTTP storefront."""
import json
from html.parser import HTMLParser
from pathlib import Path
import sqlite3
import tempfile
import unittest
import xml.etree.ElementTree as ET
from test_storefront import Client, Server


class PageHead(HTMLParser):
    def __init__(self, content):
        super().__init__()
        self.values = {}
        self.links = {}
        self.graph = []
        self.in_graph = False
        self.graph_json = ""
        self.feed(content.decode())

    def handle_starttag(self, name, pairs):
        attrs = dict(pairs)
        if name == "meta":
            self.values[attrs.get("name") or attrs.get("property")] = attrs.get("content")
        elif name == "link" and attrs.get("rel") in ("canonical","alternate"):
            self.links[attrs.get("hreflang","canonical")] = attrs["href"]
        elif name == "script" and attrs.get("type") == "application/ld+json":
            self.in_graph = True
            self.graph_json = ""

    def handle_data(self, text):
        if self.in_graph:
            self.graph_json += text

    def handle_endtag(self, name):
        if name == "script" and self.in_graph:
            self.graph.extend(json.loads(self.graph_json)["@graph"])
            self.in_graph = False


class SeoTests(unittest.TestCase):
    def site(self, index, offers):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        server = Server(Path(temp.name), extra_env={"RGL_SEO_ORIGIN":"https://shop.example.test",
                                                    "RGL_SEO_INDEX":index, "RGL_SEO_OFFERS":offers})
        self.addCleanup(server.close)
        return server, Client(server)

    def test_public_product_canonical_locale_and_fresh_price(self):
        server, client = self.site("true","true")
        path = "/en/object/arc"
        status, body, _ = client.request(path + "?view=cards")
        self.assertEqual(status, 200)
        page = PageHead(body)
        self.assertEqual(page.values["robots"], "index,follow")
        self.assertEqual(page.links, {"canonical":"https://shop.example.test/en/object/arc",
                         "de":"https://shop.example.test/de/objekt/arc", "en":"https://shop.example.test/en/object/arc",
                         "x-default":"https://shop.example.test/de/objekt/arc"})
        product = next(x for x in page.graph if x["@type"] == "Product")
        self.assertEqual(product["offers"]["price"], "169.00")
        self.assertEqual(product["image"], "https://shop.example.test/img/arc.webp")
        self.assertTrue(any(x["@type"] == "BreadcrumbList" for x in page.graph))
        self.assertIn("€169.00".encode(), body)
        with sqlite3.connect(server.data / "rgl.sqlite") as db:
            db.execute("UPDATE records SET data=json_set(data,'$.price',?) WHERE collection='products' AND id=?", (305,"arc"))
        again = PageHead(client.request(path)[1])
        self.assertEqual(next(x for x in again.graph if x["@type"] == "Product")["offers"]["price"], "3.05")
        self.assertEqual(again.values["product:price:amount"], "3.05")
        for path, status in [("/en/search?q=arc",200),("/en/cart",200),("/en/admin",403),("/en/object/unknown",404)]:
            code, body, _ = client.request(path)
            self.assertEqual(code, status)
            hidden = PageHead(body)
            self.assertIn("noindex", hidden.values["robots"])
            self.assertFalse(hidden.graph)
            self.assertFalse(hidden.links)

    def test_sitemap_tracks_250_active_products_and_the_private_switch(self):
        server, client = self.site("true","false")
        with sqlite3.connect(server.data / "rgl.sqlite") as db:
            seed = [json.loads(row[0]) for row in db.execute("SELECT data FROM records WHERE collection='products'")]
            for index in range(len(seed),251):
                p = {**seed[index % len(seed)], "id":"catalog-"+str(index), "active":index<250}
                db.execute("INSERT INTO records(collection,id,data) VALUES('products',?,?)", (p["id"],json.dumps(p)))
        code, raw, _ = client.request("/sitemap.xml")
        self.assertEqual(code, 200)
        root = ET.fromstring(raw)
        ns = {"s":"http://www.sitemaps.org/schemas/sitemap/0.9","x":"http://www.w3.org/1999/xhtml"}
        urls = {e.text for e in root.findall("s:url/s:loc", ns)}
        self.assertEqual(len(urls),518)
        self.assertIn("https://shop.example.test/en/object/catalog-249",urls)
        self.assertFalse(any("catalog-250" in u or u.endswith("/admin") for u in urls))
        self.assertEqual({e.attrib["hreflang"] for e in root.find("s:url",ns).findall("x:link",ns)},{"de","en","x-default"})
        self.assertIn(b"Sitemap: https://shop.example.test/sitemap.xml",client.request("/robots.txt")[1])
        _, preview = self.site("false","false")
        self.assertEqual(preview.request("/sitemap.xml")[0],404)
        self.assertNotIn(b"Sitemap:",preview.request("/robots.txt")[1])
        page = PageHead(preview.request("/de/objekt/arc")[1])
        self.assertIn("noindex",page.values["robots"])
        self.assertNotIn("offers",next(x for x in page.graph if x["@type"]=="Product"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
