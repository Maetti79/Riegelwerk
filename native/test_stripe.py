"""Run native checkout end to end using a loopback-only Stripe fixture and synthetic secrets."""
import hashlib
import hmac
import http.client
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
from urllib.parse import parse_qsl
import uuid

import test_storefront as storefront
from test_actions import CREDS, order

MOCK_KEY = "sk_test_offlineFixtureOnly"
SIGNING_KEY = "whsec_offlineFixtureKeyOnly"


class CheckoutAPI(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send_json(self, status, value):
        data = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.headers.get("Authorization") != "Bearer " + MOCK_KEY:
            return self.send_json(400, {})
        data = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        if self.path == "/v1/refunds":
            fields = dict(parse_qsl(data))
            retry = self.headers["Idempotency-Key"]
            self.server.refunds.append((retry, fields))
            if self.server.fail_once:
                self.server.fail_once = False
                return self.send_json(503, {})
            return self.send_json(200, {"id": "re_" + retry[-12:], "object": "refund", "status": "succeeded",
                                        "amount": int(fields["amount"]), "payment_intent": fields["payment_intent"]})
        for _, session in self.server.sessions.values():
            if self.path == "/v1/checkout/sessions/" + session["id"] + "/expire":
                if session["status"] != "open":
                    return self.send_json(400, {})
                session["status"] = "expired"
                return self.send_json(200, session)
        if self.path != "/v1/checkout/sessions":
            return self.send_json(400, {})
        fields = dict(parse_qsl(data))
        retry = self.headers["Idempotency-Key"]
        self.server.requests.append((retry, fields))
        if retry in self.server.sessions:
            original, session = self.server.sessions[retry]
            if original != data:
                return self.send_json(409, {})
        else:
            sid = "cs_test_" + uuid.uuid4().hex
            session = {
                "id": sid, "object": "checkout.session", "mode": fields["mode"],
                "livemode": False, "amount_total": int(fields["line_items[0][price_data][unit_amount]"]),
                "currency": fields["line_items[0][price_data][currency]"],
                "client_reference_id": fields["client_reference_id"],
                "metadata": {"rgl_attempt": fields["metadata[rgl_attempt]"]},
                "status": "open", "payment_status": "unpaid", "url": "https://checkout.stripe.com/c/pay/" + sid,
            }
            self.server.sessions[retry] = (data, session)
        if self.server.fail_once:
            self.server.fail_once = False
            return self.send_json(503, {})
        return self.send_json(200, session)

    def do_GET(self):
        for _, session in self.server.sessions.values():
            if self.path == "/v1/checkout/sessions/" + session["id"] and self.headers.get("Authorization") == "Bearer " + MOCK_KEY:
                return self.send_json(200, session)
        self.send_json(404, {})


class Payments(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.mock = HTTPServer(("127.0.0.1", 0), CheckoutAPI)
        self.mock.requests = []
        self.mock.refunds = []
        self.mock.sessions = {}
        self.mock.fail_once = False
        runner = threading.Thread(target=self.mock.serve_forever, daemon=True)
        runner.start()
        self.addCleanup(self.mock.server_close)
        self.addCleanup(self.mock.shutdown)
        previous_bin = storefront.BIN
        self.addCleanup(setattr, storefront, "BIN", previous_bin)
        storefront.BIN = storefront.ROOT / "build/rgl-stripe-test"
        config = self.path / "settings.json"
        config.write_text(json.dumps({
            "appSecret": "a" * 64, "publicOrigin": "https://shop.example.test",
            "stripe": {"mode": "test", "secretKey": MOCK_KEY, "webhookSecret": SIGNING_KEY},
        }))
        config.chmod(0o600)
        self.env = {"RGL_CONFIG": str(config), "RGL_STRIPE_FIXTURE_PORT": str(self.mock.server_port), "NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"}
        self.server = storefront.Server(self.path, extra_env=self.env)
        self.addCleanup(lambda: self.server.close())
        self.user = storefront.Client(self.server)
        self.assertEqual(self.action(self.user, "account.register", CREDS)[0], 200)

    def action(self, client, name, args):
        return client.request("/api/v1/actions/" + name, args)

    def place(self):
        self.assertEqual(self.action(self.user, "basket.add", {"id": "ripple","qty": 2,"key": str(uuid.uuid4())})[0], 200)
        fields = order()
        status, reply, _ = self.action(self.user, "order.place", fields)
        self.assertEqual(status, 200, reply)
        again = self.action(self.user, "order.place", fields)[1]["value"]
        self.assertEqual(again, reply["value"])
        self.assertTrue(again["paymentRequired"])
        return again["id"]

    def hook(self, session, event="checkout.session.completed", key=SIGNING_KEY, age=0):
        raw = json.dumps({"id": "evt_fixture", "object": "event", "livemode": False, "type": event, "data": {"object": session}}).encode()
        stamp = str(int(time.time()) - age)
        digest = hmac.new(key.encode(), stamp.encode() + b"." + raw, hashlib.sha256).hexdigest()
        conn = http.client.HTTPConnection("127.0.0.1", self.server.port, timeout=5)
        try:
            conn.request("POST", "/api/webhooks/stripe", raw, {"Content-Type":"application/json","Stripe-Signature": f"t={stamp},v1={'0'*64},v1={digest}"})
            response = conn.getresponse()
            response.read()
            return response.status
        finally:
            conn.close()

    def test_customer_checkout_settles_only_from_signed_matching_event(self):
        oid = self.place()
        guest = storefront.Client(self.server)
        self.assertEqual(self.action(guest,"order.pay",{"id":oid})[0],401)
        self.assertEqual(self.action(guest,"account.register",{**CREDS,"email":"other@example.test"})[0],200)
        self.assertEqual(self.action(guest,"order.pay",{"id":oid})[0],404)
        self.assertEqual(self.action(guest,"payment.status",{"id":oid})[0],404)
        self.mock.fail_once = True
        self.assertEqual(self.action(self.user,"order.pay",{"id":oid})[0],502)
        # Simulate an interrupted response and restart. The callback and session belong to the same order.
        cookies = self.user.jar
        self.server.close()
        self.server = storefront.Server(self.path, extra_env=self.env)
        self.user = storefront.Client(self.server)
        for cookie in cookies:
            self.user.jar.set_cookie(cookie)
        status, reply, _ = self.action(self.user,"order.pay",{"id":oid,"amount":1})
        self.assertEqual(status,200,reply)
        self.assertEqual(len(self.mock.sessions),1)
        self.assertEqual(self.mock.requests[0],self.mock.requests[1])
        fields = self.mock.requests[0][1]
        self.assertEqual(fields["line_items[0][price_data][unit_amount]"],"6800")
        self.assertEqual(fields["line_items[0][price_data][currency]"],"eur")
        self.assertEqual(fields["adaptive_pricing[enabled]"],"false")
        self.assertEqual(fields["success_url"],"https://shop.example.test/api/payments/return/"+oid+"?result=success")
        self.assertFalse(any("email" in key or "address" in key for key in fields))
        self.assertTrue(reply["value"]["url"].startswith("https://checkout.stripe.com/"))
        self.assertEqual(self.action(self.user,"order.pay",{"id":oid})[1],reply)
        self.assertEqual(self.action(self.user,"invoice.get",{"id":oid})[0],409)
        session = next(iter(self.mock.sessions.values()))[1]
        settled = {**session,"status":"complete","payment_status":"paid"}
        self.assertEqual(self.hook(settled,key="fixture-with-different-secret"),400)
        self.assertEqual(self.hook(settled,age=600),400)
        self.assertEqual(self.hook({**settled,"amount_total":1}),400)
        self.assertEqual(self.hook({**settled,"currency":"usd"}),400)
        self.assertEqual(self.hook({**settled,"id":"cs_test_different"}),400)
        self.assertEqual(self.hook({**settled,"payment_status":"unpaid"}),200)
        self.assertEqual(self.action(self.user,"payment.status",{"id":oid})[1]["value"]["status"],"pending")
        self.assertEqual(self.hook(settled),200)
        self.assertEqual(self.hook(settled),200)
        self.assertEqual(self.hook({**settled,"status":"expired"},"checkout.session.expired"),200)
        self.assertEqual(self.action(self.user,"payment.status",{"id":oid})[1]["value"]["status"],"paid")
        self.assertEqual(self.action(self.user,"order.pay",{"id":oid})[1]["value"],{"id":oid,"status":"paid"})
        self.assertEqual(self.action(self.user,"invoice.get",{"id":oid})[0],200)
        events = self.action(self.user,"events.list",{})[1]["value"]["events"]
        self.assertEqual(sum(e["name"]=="payment.paid" for e in events),1)
        receipt = self.user.request("/api/page/en/order/"+oid)[1]
        self.assertEqual(receipt["state"]["orders"][0]["paymentStatus"],"paid")

    def test_webhook_before_provider_response_is_recovered(self):
        oid = self.place()
        self.mock.fail_once = True
        self.assertEqual(self.action(self.user, "order.pay", {"id": oid})[0], 502)
        session = next(iter(self.mock.sessions.values()))[1]
        paid = {**session, "status": "complete", "payment_status": "paid"}
        # A browser can visit the return URL at any time.
        self.assertEqual(self.user.request("/api/payments/return/" + oid + "?result=success")[0], 200)
        self.assertEqual(self.action(self.user, "payment.status", {"id": oid})[1]["value"]["status"], "pending")
        self.assertEqual(self.hook(paid), 200)
        self.assertEqual(self.action(self.user, "order.pay", {"id": oid})[1]["value"], {"id": oid, "status": "paid"})
        self.assertEqual(len(self.mock.requests), 1)
        self.assertEqual(self.hook(paid), 200)
        events = self.action(self.user, "events.list", {})[1]["value"]["events"]
        self.assertEqual(sum(event["name"] == "payment.paid" for event in events), 1)

    def test_expired_session_retry_and_mcp(self):
        oid = self.place()
        headers={"Accept":"application/json, text/event-stream"}
        def tool(name):
            response=self.user.request("/mcp",{"jsonrpc":"2.0","id":9,"method":"tools/call",
                "params":{"name":name,"arguments":{"id":oid}}}, headers=headers)[1]
            return response["result"]["structuredContent"]["value"]
        self.assertEqual(tool("payment.status")["status"],"pending")
        first = tool("order.pay")
        session=next(iter(self.mock.sessions.values()))[1]
        self.assertEqual(self.hook({**session,"status":"expired"},"checkout.session.expired"),200)
        second = tool("order.pay")
        self.assertNotEqual(first["url"],second["url"])
        self.assertEqual(len(self.mock.sessions),2)
        self.assertEqual(self.hook({**session,"status":"expired"},"checkout.session.expired"),200)
        self.assertEqual(tool("payment.status")["status"],"pending")
        page=self.user.request("/api/page/de/kasse")[1]
        self.assertEqual(page["state"]["stripeMode"],"test")

    def admin(self):
        owner = storefront.Client(self.server)
        self.assertEqual(self.action(owner, "account.register", {**CREDS, "email": "owner@example.test"})[0], 200)
        self.server.grant("owner@example.test")
        return owner

    def test_cancel_refunds_the_card_payment_once(self):
        owner = self.admin()
        oid = self.place()
        self.assertEqual(self.action(self.user, "order.pay", {"id": oid})[0], 200)
        session = next(iter(self.mock.sessions.values()))[1]
        self.assertEqual(self.hook({**session, "status": "complete", "payment_status": "paid",
                                    "payment_intent": "pi_test_fixture123"}), 200)
        self.assertEqual(self.action(owner, "order.refund", {"id": oid, "amount": 6801})[0], 400)
        # A lost answer leaves the refund pending; the retry repeats it with the same key.
        self.mock.fail_once = True
        self.assertEqual(self.action(owner, "order.refund", {"id": oid, "amount": 1800})[0], 502)
        status, value, _ = self.action(owner, "order.refund", {"id": oid, "amount": 1800})
        self.assertEqual((status, value["value"]["amount"]), (200, 1800))
        self.assertEqual(len(self.mock.refunds), 2)
        self.assertEqual(self.mock.refunds[0], self.mock.refunds[1])
        self.assertEqual(self.mock.refunds[0][1]["payment_intent"], "pi_test_fixture123")
        status, value, _ = self.action(owner, "order.cancel", {"id": oid, "reason": "Out of stock"})
        self.assertEqual(status, 200, value)
        self.assertEqual(value["value"]["refund"]["amount"], 5000)
        self.assertEqual([int(f["amount"]) for _, f in self.mock.refunds], [1800, 1800, 5000])
        self.assertNotEqual(self.mock.refunds[1][0], self.mock.refunds[2][0])
        detail = self.action(owner, "admin.order", {"id": oid})[1]["value"]
        self.assertEqual((detail["status"], detail["refunded"]), ("canceled", 6800))
        self.assertEqual(self.action(owner, "order.refund", {"id": oid, "amount": 1})[1]["error"], "nothingToRefund")

    def test_cancel_ends_an_open_checkout(self):
        owner = self.admin()
        oid = self.place()
        self.assertEqual(self.action(self.user, "order.pay", {"id": oid})[0], 200)
        session = next(iter(self.mock.sessions.values()))[1]
        status, value, _ = self.action(owner, "order.cancel", {"id": oid})
        self.assertEqual((status, value["value"]), (200, {"status": "canceled"}))
        self.assertEqual(session["status"], "expired")
        self.assertEqual(self.mock.refunds, [])
        # A late payment event no longer settles the canceled order.
        self.assertEqual(self.hook({**session, "status": "complete", "payment_status": "paid"}), 200)
        self.assertEqual(self.action(self.user, "payment.status", {"id": oid})[1]["value"]["status"], "canceled")

    def test_cancel_waits_for_a_completed_checkout(self):
        owner = self.admin()
        oid = self.place()
        self.assertEqual(self.action(self.user, "order.pay", {"id": oid})[0], 200)
        session = next(iter(self.mock.sessions.values()))[1]
        session["status"] = "complete"  # paid at Stripe, the event has not arrived yet
        self.assertEqual(self.action(owner, "order.cancel", {"id": oid})[1]["error"], "paymentPending")
        self.assertEqual(self.action(self.user, "payment.status", {"id": oid})[1]["value"]["status"], "pending")


if __name__ == "__main__":
    unittest.main(verbosity=2)
