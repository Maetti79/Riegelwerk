"""Verify invoice arithmetic, language and accounting independently of external services."""
import json
import sqlite3
import subprocess
import tempfile
import unittest
import uuid
from pathlib import Path

from test_actions import CREDS, order
from test_storefront import Client, Server


class CommerceReports(unittest.TestCase):
    def test_invoices_use_the_billing_address_and_localized_tender_breakdown(self):
        names = {
            "de": ("Rechnung", "Enthaltene Umsatzsteuer", "Mit Wertgutschein bezahlt"),
            "en": ("Invoice", "VAT included", "Paid by gift voucher"),
            "fr": ("Facture", "TVA incluse", "Payé par bon d’achat"),
            "it": ("Fattura", "IVA inclusa", "Pagato con buono acquisto"),
            "es": ("Factura", "IVA incluido", "Pagado con vale"),
        }
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "invoice.rgl").write_text(
                'class Report\n  method invoice(input)\n'
                '    return pdf.invoice("document.pdf", input)\n  end\nend\n'
            )
            manifest = root / "app.json"
            manifest.write_text(json.dumps({"sources":["invoice.rgl"],"actions":{"invoice":"Report.invoice"},"routes":{}}))
            server = Server(root, manifest=manifest)
            try:
                client = Client(server)
                shipping = {"name":"Customer S","street":"Shipping Street 10","postal":"10000","city":"Berlin","country":"DE"}
                data = {
                    **shipping, "number":"RGL-101", "date":"2026-01-05", "order":"RGL-test",
                    "billing":{**shipping,"street":"Billing Street 21"}, "shippingAddress":shipping,
                    "items":[{"name":"Lamp","qty":2,"price":5000}], "currency":"USD",
                    "subtotal":10000,"shipping":1900,"gross":11900,"tax":1900,"taxRateBps":1900,
                    "taxMode":"inclusive_vat","discount":2900,"total":9000,
                }
                for lang, labels in names.items():
                    with self.subTest(lang=lang):
                        status, _, _ = client.request("/api/v1/actions/invoice", {**data,"lang":lang})
                        self.assertEqual(status, 200)
                        out = subprocess.check_output(["pdftotext","-layout",server.data / "files/document.pdf","-"]).decode()
                        for label in (*labels,"Billing Street 21","Shipping Street 10","Demo GmbH"):
                            self.assertIn(label, out)
                        separator = "." if lang == "en" else ","
                        for whole in (100,19,119,29,90):
                            self.assertIn(f"{whole}{separator}00 USD",out)
                        self.assertNotIn("EUR",out)
                for invalid in ({"currency":"XYZ"}, {"discount":11901}, {"total":9001}, {"gross":10000}):
                    self.assertEqual(client.request("/api/v1/actions/invoice",{**data,**invalid})[0],400)
                for mode in ("unset","small_business"):
                    exempt = {**data,"lang":"en","taxMode":mode,"taxRateBps":0,"tax":0,"discount":11900,"total":0}
                    self.assertEqual(client.request("/api/v1/actions/invoice",exempt)[0],200)
                    text = subprocess.check_output(["pdftotext","-layout",server.data / "files/document.pdf","-"]).decode()
                    self.assertEqual("small-business scheme" in text,mode == "small_business")
                    self.assertIn("0.00 USD",text)
            finally:
                server.close()

    def test_reports_separate_currencies_and_exclude_unsettled_revenue(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            config = root / "config.json"
            settings = {"appSecret":"d"*64,"publicOrigin":"https://shop.example.test","stripe":{
                "mode":"test","secretKey":"sk_test_offline_only","webhookSecret":"whsec_offline_fixture_only"}}
            config.write_text(json.dumps(settings))
            config.chmod(0o600)
            server = Server(root,extra_env={"RGL_CONFIG":str(config)})
            try:
                customer, merchant = Client(server), Client(server)
                def call(client, action, payload):
                    status, reply, _ = client.request("/api/v1/actions/"+action,payload)
                    self.assertEqual(status,200,(action,reply))
                    return reply["value"]
                call(customer,"account.register",CREDS)
                call(merchant,"account.register",{**CREDS,"email":"owner@example.test"})
                server.grant("owner@example.test")
                voucher = call(merchant,"voucher.issue",{"currency":"USD","value":500,"key":str(uuid.uuid4())})
                placed = []
                for currency, code in (("EUR",""),("USD",voucher["code"]),("USD","")):
                    call(customer,"basket.set",{"id":"ripple","qty":2})
                    args = {"currency":currency, "voucher":code}
                    quote = call(customer,"checkout.quote",args)
                    receipt = call(customer,"order.place",{**order(),**args})
                    placed.append((receipt["id"],quote))
                # The separate Stripe suite exercises webhook authenticity. Here only the persisted
                # settlements vary while the currency and prices remain in the encrypted snapshots.
                with sqlite3.connect(server.data / "rgl.sqlite") as db:
                    db.executemany("UPDATE stripe_payments SET state='paid' WHERE purchase=?",
                                   [(oid,) for oid,_ in placed[:2]])
                eur = call(merchant,"admin.dashboard",{"currency":"EUR"})
                usd = call(merchant,"admin.dashboard",{"currency":"USD"})
                total_eur = placed[0][1]["total"]
                gross_usd = placed[1][1]["total"] + placed[1][1]["discount"]
                self.assertEqual(eur["kpis"]["revenue"],total_eur)
                self.assertEqual(usd["kpis"]["revenue"],gross_usd)
                self.assertEqual(usd["kpis"]["average"],gross_usd)
                self.assertEqual(usd["orders"]["count"],2)
                self.assertEqual(sum(row["revenue"] for row in usd["trend"]),gross_usd)
                settled = call(merchant,"admin.order",{"id":placed[1][0]})
                self.assertEqual((settled["currency"],settled["gross"],settled["discount"]),("USD",gross_usd,500))
                self.assertEqual(settled["total"],gross_usd-500)
                self.assertTrue(settled["invoiceAvailable"])
                self.assertFalse(call(merchant,"admin.order",{"id":placed[2][0]})["invoiceAvailable"])
                buyer = call(merchant,"admin.customer",{"id":settled["customerId"]})
                self.assertEqual(buyer["revenueByCurrency"],{"EUR":total_eur,"USD":gross_usd})
                # Reuse the same database in live reporting mode. These read-only queries
                # cannot initiate a payment. Previous test-mode receipts are still historical.
                server.close()
                settings["stripe"].update(mode="live",secretKey="sk_live_offline_fixture_only")
                config.write_text(json.dumps(settings))
                server = Server(root,tls=True,extra_env={"RGL_CONFIG":str(config)})
                live_merchant = Client(server)
                for cookie in merchant.jar:
                    live_merchant.jar.set_cookie(cookie)
                for currency in ("EUR","USD"):
                    report = call(live_merchant,"admin.dashboard",{"currency":currency})
                    self.assertTrue(report["liveOnly"])
                    self.assertEqual(report["kpis"]["revenue"],0)
                    self.assertEqual(report["orders"]["count"],0)
            finally:
                server.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
