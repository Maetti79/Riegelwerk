"""Public crawler endpoints and metadata of the native HTTP storefront."""
import http.client
import json
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
import sqlite3
import tempfile
import unittest
import xml.etree.ElementTree as ET
from test_storefront import Client, Server
from tests import Peer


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
                         "fr":"https://shop.example.test/fr/objet/arc", "it":"https://shop.example.test/it/oggetto/arc",
                         "es":"https://shop.example.test/es/objeto/arc", "x-default":"https://shop.example.test/de/objekt/arc"})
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
        for path, status in [("/en/search?q=arc",200),("/en/cart",200),("/en/login",200),("/en/object/unknown",404)]:
            code, body, _ = client.request(path)
            self.assertEqual(code, status)
            hidden = PageHead(body)
            self.assertIn("noindex", hidden.values["robots"])
            self.assertFalse(hidden.graph)
            self.assertFalse(hidden.links)

    def test_locale_preferences_and_private_navigation(self):
        server, guest = self.site("true","false")
        def redirect(path, headers={}):
            c = http.client.HTTPConnection("127.0.0.1", server.port, timeout=6)
            try:
                c.request("GET",path,headers=headers)
                response = c.getresponse()
                return response.status,response.getheader("Location")
            finally:
                c.close()
        self.assertEqual(redirect("/",{"Accept-Language":"en;q=0.2,fr-CA;q=0.9","Cookie":"rgl_lang=it"}),(302,"/fr"))
        self.assertEqual(redirect("/",{"Accept-Language":"en","Cookie":"rgl_preferences=v1.allow; rgl_lang=es"}),(302,"/es"))
        order_id="RGL-0123456789abcdef"
        self.assertEqual(redirect(f"/api/payments/return/{order_id}?result=success&lang=it",{"Accept-Language":"en"}),(303,f"/it/ordine/{order_id}?payment=return"))
        self.assertEqual(redirect("/it/impostazioni-negozio?next=https://elsewhere.test/"),(303,"/it/accesso?next=/it/impostazioni-negozio"))
        self.assertEqual(guest.request("/api/page/it/impostazioni-negozio")[:2],(401,{"status":401,"error":"login"}))
        self.assertEqual(guest.request("/api/auth/signup",{"name":"Cliente","email":"cliente@example.test","password":"Native-password-731"})[0],200)
        self.assertEqual(guest.request("/api/page/it/impostazioni-negozio")[:2],(403,{"status":403,"error":"adminOnly"}))
        self.assertEqual(guest.request("/it/impostazioni-negozio")[0],403)
        self.assertEqual(guest.request("/it/indirizzi")[0],200)

    def test_merchant_category_historical_translations_and_usd_price(self):
        server, client = self.site("true","true")
        with sqlite3.connect(server.data/"rgl.sqlite") as db:
            seller = json.loads(db.execute("SELECT data FROM records WHERE collection='settings' AND id='merchant'").fetchone()[0])
            seller["categories"].append({"id":"studio","labels":{"en":"Studio","fr":"Atelier"}})
            seller["legal"]["terms"]["fr"]="Conditions Atelier <édition>"
            seller["legal"]["terms"]["it"]="Condizioni riservate alla pagina italiana"
            db.execute("UPDATE records SET data=? WHERE collection='settings' AND id='merchant'",(json.dumps(seller),))
            p = json.loads(db.execute("SELECT data FROM records WHERE collection='products' AND id='arc'").fetchone()[0])
            p.update({"category":"studio","usdPrice":12505})
            for key in ["kind","description","material"]:
                p[key] = {"de":p[key]["de"],"en":p[key]["en"]}
            db.execute("UPDATE records SET data=? WHERE collection='products' AND id='arc'",(json.dumps(p),))
            db.execute("UPDATE records SET data=json_remove(data,'$.usdPrice') WHERE collection='products' AND id='ripple'")
        code, raw, _ = client.request("/fr/objet/arc?currency=USD")
        self.assertEqual(code,200)
        page = PageHead(raw)
        self.assertEqual(page.values["og:locale"],"fr_FR")
        self.assertEqual(page.values["product:price:currency"],"USD")
        self.assertEqual(page.links["canonical"],"https://shop.example.test/fr/objet/arc?currency=USD")
        item = next(x for x in page.graph if x["@type"]=="Product")
        self.assertEqual((item["category"],item["description"],item["offers"]["price"]),("Atelier",p["description"]["en"],"125.05"))
        self.assertIn("125,05 $US".encode(),raw)
        state=client.request("/api/page/fr/collection?currency=USD&q=Atelier")[1]["state"]
        self.assertEqual([x["id"] for x in state["products"]],["arc"])
        self.assertEqual(state["products"][0]["kind"]["fr"],p["kind"]["en"])
        cookie="rgl_session="+next(iter(client.jar)).value
        peer=Peer(server.port,cookie=cookie,path="/socket")
        try:
            for lang,value in [("de","125,05 $"),("en","US$125.05"),("fr","125,05 $US"),("it","125,05 USD"),("es","125,05 US$")]:
                peer.send({"type":"watch","field":{"model":"product","target":"product.price","field":"price","id":"arc","currency":"USD","lang":lang}})
                self.assertEqual(peer.read()["commands"][0]["value"],value)
        finally:
            peer.close()
        no_price=PageHead(client.request("/es/objeto/ripple?currency=USD")[1])
        self.assertFalse(any("offers" in x for x in no_price.graph))
        self.assertNotIn("product:price:amount",no_price.values)
        self.assertIn(b"/fr/categorie/studio",client.request("/sitemap.xml")[1])
        self.assertIn(b'href="/fr/objet/arc"',client.request("/fr/categorie/studio")[1])
        self.assertIn(b'href="/fr/objet/arc?currency=USD"',client.request("/fr/categorie/studio?currency=USD")[1])
        shop=Path(__file__).resolve().parents[1]/"shop"
        paths={r["name"]:r["paths"]["fr"] for r in json.loads((shop/"routes.json").read_text())}
        terms_path=paths["terms"]
        terms=client.request("/fr/"+terms_path)[1]
        self.assertIn("Conditions Atelier &lt;édition&gt;".encode(),terms)
        self.assertNotIn(b"Condizioni riservate",terms)
        messages=json.loads((shop/"messages.json").read_text())
        label="<strong>"+messages["demoPolicyLabel"]["fr"]+"</strong>"
        self.assertNotIn(label,unescape(terms.decode()))
        imprint=unescape(client.request("/fr/"+paths["imprint"])[1].decode())
        self.assertIn("<p>Demo GmbH</p>",imprint)
        self.assertIn(label,imprint)
        self.assertIn(messages["demoImprintPolicy"]["fr"].splitlines()[0],imprint)
        home=client.request("/fr")[1]
        self.assertIn(('<a href="/fr/'+terms_path+'">').encode(),home)
        self.assertNotIn(b'id="riegelwerk"',home)
        self.assertNotIn(b'href="#riegelwerk"',home)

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
        self.assertEqual(len(urls),5 * (250 + 5 + 4))
        self.assertIn("https://shop.example.test/en/object/catalog-249",urls)
        self.assertFalse(any("catalog-250" in u or u.endswith("/admin") for u in urls))
        self.assertEqual({e.attrib["hreflang"] for e in root.find("s:url",ns).findall("x:link",ns)},{"de","en","fr","it","es","x-default"})
        self.assertIn(b"Sitemap: https://shop.example.test/sitemap.xml",client.request("/robots.txt")[1])
        _, preview = self.site("false","false")
        self.assertEqual(preview.request("/sitemap.xml")[0],404)
        self.assertNotIn(b"Sitemap:",preview.request("/robots.txt")[1])
        page = PageHead(preview.request("/de/objekt/arc")[1])
        self.assertIn("noindex",page.values["robots"])
        self.assertNotIn("offers",next(x for x in page.graph if x["@type"]=="Product"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
