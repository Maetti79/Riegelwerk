"""Administrative views use server authorization and actual historical prices."""
import tempfile
import unittest
from pathlib import Path
from test_actions import order
from test_storefront import Server, Client


class Management(unittest.TestCase):
    def setUp(self):
        fixture = tempfile.TemporaryDirectory()
        self.addCleanup(fixture.cleanup)
        server = Server(Path(fixture.name), tls=True)
        self.addCleanup(server.close)
        self.visitor = Client(server)
        self.merchant = Client(server)
        self.buyer = Client(server)
        for client, name in [(self.merchant,"Merchant"),(self.buyer,"Käuferin")]:
            client.request("/de")
            self.assertEqual(client.request("/api/auth/signup",{
                "name":name, "email":("merchant" if client is self.merchant else "buyer")+"@example.test",
                "password":"Test-only sign-in phrase"
            })[0],200)
        server.grant("merchant@example.test")

    def read(self, client, name, args):
        status, response, headers = client.request("/api/v1/actions/admin."+name,args)
        self.assertIn("no-store",headers["Cache-Control"])
        return status,response.get("value",response)

    def test_orders_customers_filters_and_permissions(self):
        for op,args in [("dashboard",{}),("customers",{}),("customer",{"id":"123"}),
                        ("order",{"id":"x"}),("products",{})]:
            for client in (self.visitor,self.buyer):
                self.assertEqual(self.read(client,op,args)[0],403)
        self.buyer.action("cart",{"id":"ripple","qty":2})
        form = order()
        form.update(name="Shipping Name",email="delivery@example.test",street="Street 99")
        oid = self.buyer.action("checkout",form)[1]["id"]
        products = self.read(self.merchant,"products",{"q":"ripple"})[1]
        self.assertEqual(products["count"],1)
        self.assertEqual(self.merchant.action("product",{**products["rows"][0],"price":1975})[0],200)
        for search in ("SHIPPING NAME","BUYER@example.test",oid,"KÄUFERIN"):
            status,model=self.read(self.merchant,"dashboard",{"q":search})
            self.assertEqual(status,200)
            self.assertEqual(model["kpis"],{"orders":1,"buyers":1,"revenue":6800,"average":6800})
        uid = model["orders"]["rows"][0]["customerId"]
        self.assertNotIn("street",model["orders"]["rows"][0])
        self.assertEqual(self.read(self.merchant,"customers",{"q":"KÄUFERIN"})[1]["rows"][0]["id"],uid)
        detail = self.read(self.merchant,"order",{"id":oid})[1]
        self.assertEqual((detail["customerId"],detail["street"],detail["items"][0]["price"]),(uid,"Street 99",3400))
        self.assertEqual(self.read(self.merchant,"customer",{"id":uid})[1]["recent"][0]["id"],oid)
        self.assertEqual(self.merchant.action("orderStatus",{"id":oid,"status":"prepared"})[0],200)
        self.assertEqual(self.read(self.merchant,"dashboard",{"status":"new"})[1]["kpis"]["orders"],0)
        self.assertEqual(self.read(self.merchant,"dashboard",{"status":"prepared","customerId":uid,"page":2})[1]["orders"]["rows"],[])
        for filt in ({"from":"2026-02-31"},{"from":"2026-04-02","to":"2026-04-01"},{"page":0},{"status":"other"}):
            self.assertEqual(self.read(self.merchant,"dashboard",filt)[0],400)
        for op in ("customer","order"):
            self.assertEqual(self.read(self.merchant,op,{"id":"unknown"})[0],404)


if __name__=="__main__":
    unittest.main(verbosity=2)
