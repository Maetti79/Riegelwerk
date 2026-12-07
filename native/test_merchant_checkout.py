"""Regression cases for value vouchers, currency settlement and profile isolation."""
import concurrent.futures
import json
import sqlite3
import unittest
import uuid
import test_stripe as stripe_fixture
from test_actions import CREDS, order
from test_storefront import Client

class MerchantCheckout(unittest.TestCase):
    action = stripe_fixture.Payments.action
    hook = stripe_fixture.Payments.hook

    def setUp(self):
        stripe_fixture.Payments.setUp(self)
        self.admin=Client(self.server)
        email="operator@example.test"
        self.ok(self.admin,"account.register",{**CREDS,"email":email})
        self.server.grant(email)

    def ok(self, client, name, args):
        status, response, _ = self.action(client,name,args)
        self.assertEqual(status,200,(name,response))
        return response["value"]

    def voucher(self, amount, iso="USD"):
        args={"currency":iso,"value":amount,"key":str(uuid.uuid4())}
        result=self.ok(self.admin,"voucher.issue",args)
        self.assertEqual(result,self.ok(self.admin,"voucher.issue",args))
        return result

    def basket(self, client, qty=1):
        self.ok(client,"basket.set",{"id":"ripple","qty":qty})

    def test_partial_full_and_released_payments(self):
        usd=self.voucher(500)
        self.basket(self.user)
        price=self.ok(self.user,"checkout.quote",{"currency":"USD","voucher":usd["code"]})
        self.assertEqual((price["gross"],price["total"],price["discount"]),(3900,3400,500))
        purchase={**order(),"currency":"USD","voucher":usd["code"],"expectedTotal":3399}
        self.assertEqual(self.action(self.user,"order.place",purchase)[0],409)
        purchase["expectedTotal"]=3400
        number=self.ok(self.user,"order.place",purchase)["id"]
        self.assertEqual(number,self.ok(self.user,"order.place",purchase)["id"])
        self.assertTrue(self.ok(self.user,"order.pay",{"id":number})["url"].startswith("https://checkout.stripe.com/"))
        stored=next(iter(self.mock.sessions.values()))[1]
        self.assertEqual((stored["currency"],stored["amount_total"]),("usd",3400))
        expired={**stored,"status":"expired"}
        self.assertEqual(self.hook(expired,"checkout.session.expired"),200)
        self.assertEqual(self.hook(expired,"checkout.session.expired"),200)
        self.assertEqual(self.ok(self.user,"payment.status",{"id":number})["status"],"canceled")
        self.assertEqual(self.ok(self.user,"order.pay",{"id":number})["status"],"canceled")
        self.assertEqual(self.ok(self.admin,"merchant.settings",{})["vouchers"][0]["remaining"],500)
        self.basket(self.user)
        larger=self.voucher(5000)
        full=self.ok(self.user,"order.place",{**order(),"currency":"USD","voucher":larger["code"],"expectedTotal":0})
        self.assertFalse(full["paymentRequired"])
        self.assertEqual(self.ok(self.user,"payment.status",{"id":full["id"]})["status"],"paid")
        self.assertEqual(self.ok(self.admin,"merchant.settings",{})["vouchers"][0]["remaining"],1100)
        self.assertEqual(len(self.mock.sessions),1)
        with sqlite3.connect(self.path/"state"/"rgl.sqlite") as db:
            extracted=" ".join(str(x) for x in db.iterdump())
            self.assertNotIn(larger["code"],extracted)

    def test_two_customers_cannot_draw_the_same_balance(self):
        other=Client(self.server)
        self.ok(other,"account.register",{**CREDS,"email":"other@example.test"})
        voucher=self.voucher(3900)
        for c in (self.user,other): self.basket(c)
        def place(c):
            return self.action(c,"order.place",{**order(),"currency":"USD","voucher":voucher["code"],"expectedTotal":0})[0]
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(place,[self.user,other])),[200,409])
        self.assertEqual(self.ok(self.admin,"merchant.settings",{})["vouchers"][0]["remaining"],0)

    def test_address_privacy_roles_and_currency(self):
        guest=Client(self.server)
        self.assertEqual(self.action(guest,"merchant.settings",{})[0],403)
        self.assertEqual(self.action(self.user,"merchant.settings",{})[0],403)
        self.ok(guest,"commerce.currency",{"currency":"USD"})
        self.basket(guest)
        self.ok(guest,"account.register",{**CREDS,"email":"profile@example.test"})
        self.assertEqual(self.ok(guest,"shop.state",{})["currency"],"USD")
        addr={k:order()[k] for k in ("name","street","city","postal","country")}
        billing={**addr,"street":"Private billing 874"}
        self.ok(guest,"profile.addresses",{"billing":billing,"shipping":addr})
        self.ok(guest,"profile.save",{"name":"Changed Name"})
        self.assertEqual(self.ok(guest,"shop.state",{})["profile"]["billing"],billing)
        self.assertNotIn("billing",self.ok(self.user,"shop.state",{})["profile"])
        with sqlite3.connect(self.path/"state"/"rgl.sqlite") as db:
            self.assertNotIn("Private billing 874"," ".join(db.iterdump()))
        gift=self.voucher(1000,"EUR")
        self.assertEqual(self.action(guest,"checkout.quote",{"currency":"USD","voucher":gift["code"]})[0],409)
        self.assertEqual(self.action(Client(self.server),"checkout.quote",{"voucher":gift["code"]})[0],401)
        details=self.ok(self.admin,"merchant.settings",{})
        self.assertFalse(details["settings"]["checkoutEnabled"])
        self.assertNotIn("whsec_",json.dumps(details))
        self.assertNotIn("sk_test_",json.dumps(details))

if __name__=="__main__":
    unittest.main(verbosity=2)
