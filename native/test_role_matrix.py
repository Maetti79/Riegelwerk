"""Exercise every declared shop action with a guest, a customer and an administrator."""
import base64
from collections import Counter
import json
from pathlib import Path
import socket
import subprocess
import tempfile
import unittest
import uuid

from test_actions import order
from test_storefront import BIN, ROOT, Client, Server


# An independent policy: editing the manifest must not silently change the test oracle.
ACCESS = {
    "guest": """products.list basket.get basket.add basket.set shop.state account.register account.login
                account.logout events.list passkey.options passkey.verify account.complete element.list
                element.inspect commerce.currency checkout.quote contact.send account.verify password.reset.request
                password.reset.complete""".split(),
    "customer": """profile.save order.place order.pay payment.status invoice.get invoice.email
                   recording.start recording.append recording.finish recording.list recording.delete
                   passkey.enroll profile.addresses demo.voucher downloads.list account.verify.resend account.confirm""".split(),
    "admin": """admin.overview product.save design.save order.status catalog.export media.upload
                admin.dashboard admin.customers admin.order admin.customer admin.products merchant.settings
                merchant.save voucher.issue voucher.disable file.start file.append file.finish file.list contact.list contact.update
                mail.templates mail.template.save mail.preview mail.outbox mail.retry invoice.template.save
                invoice.preview order.ship order.return order.refund order.cancel apikey.list apikey.create
                apikey.revoke""".split(),
    "owner-or-admin": ["task.get"],
}
POLICY = {name: access for access, names in ACCESS.items() for name in names}
PASSWORD = "private-test-account-passphrase"


def key():
    return str(uuid.uuid4())


def credentials(label):
    return {"name": "Matrix " + label, "email": label + "@example.test", "password": PASSWORD}


def rpc(client, method, params, headers=None):
    status, response, _ = client.request("/mcp", {
        "jsonrpc": "2.0", "id": 1, "method": method, "params": params,
    }, headers={"Accept": "application/json, text/event-stream", **(headers or {})})
    if status != 200 or "result" not in response:
        raise AssertionError((method, status, response))
    return response["result"]


def invoke(transport, client, name, args):
    if transport == "mcp":
        args = args.copy()
        headers = {}
        if name in ("account.register", "account.login", "passkey.enroll"):
            pair = args.pop("email") + ":" + args.pop("password")
            headers["Authorization"] = "Basic " + base64.b64encode(pair.encode()).decode()
        result = rpc(client, "tools/call", {"name": name, "arguments": args}, headers)
        body = result["structuredContent"]
        if result["isError"]:
            return body["status"], body["error"]
        return 200, body["value"]
    if transport == "storefront":
        return client.action(name, args)
    status, body, _ = client.request("/api/v1/actions/" + name, args)
    return status, body["value"] if status == 200 else body["error"]


def expected(role, name):
    if POLICY[name] == "admin" and role != "admin":
        return 403, "adminOnly"
    if POLICY[name] == "customer" and role == "guest":
        return 401, "login"
    if name == "task.get" and role == "guest":
        return 403, "adminOnly"
    if name in ("account.register", "account.login", "account.complete") and role != "guest":
        return 400, "form"  # These operations start from a signed-out session.
    if name in ("passkey.options", "passkey.verify"):
        return 400, "passkeyFailed"
    if name in ("account.verify", "password.reset.complete"):
        return 400, "tokenInvalid"  # No message was sent for this synthetic token.
    if name == "mail.retry":
        return 404, "missing"  # Nothing has failed yet.  # The caller has no matching authenticator ceremony.
    if name == "account.complete":
        return 401, "passkeyPending"
    return 200, None


class RoleMatrix(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        # Confirmed users can enqueue their own invoice; the reserved loopback port has no
        # listener. No SMTP delivery or payment service is needed for this authorization test.
        endpoint = socket.socket()
        self.addCleanup(endpoint.close)
        endpoint.bind(("127.0.0.1", 0))
        smtp = {"url": "smtps://127.0.0.1:" + str(endpoint.getsockname()[1]),
                "from": "shop@example.test"}
        config = self.path / "settings.json"
        config.write_text(json.dumps({"appSecret": "ac" * 32, "smtp": smtp}))
        config.chmod(0o600)
        self.server = Server(self.path, tls=True, passkeys=True, extra_env={"RGL_CONFIG": str(config)})
        self.addCleanup(self.server.close)
        self.clients = {role: Client(self.server) for role in ("guest", "customer", "admin")}
        for role in ("customer", "admin"):
            self.ok(role, "account.register", credentials(role))
            subprocess.run([BIN, "confirm-mailbox", self.server.manifest, "--data", self.server.data,
                            credentials(role)["email"]], check=True, env=self.server.env, capture_output=True)
        self.server.grant(credentials("admin")["email"])
        for role in self.clients:
            identity = self.ok(role, "shop.state")["identity"]
            self.assertEqual((identity["signed"], identity["admin"]), (role != "guest", role == "admin"))
        self.merchant = self.ok("admin", "merchant.settings")["settings"]
        self.product = self.ok("admin", "admin.products", {"q": "ripple"})["rows"][0]
        self.customer_id = self.ok("admin", "admin.customers", {"q": "customer@example.test"})["rows"][0]["id"]
        self.design = json.loads((ROOT / "shop/design.json").read_text())
        self.video = base64.b64encode((ROOT / "public/demo/studio.webm").read_bytes()).decode()
        self.image = base64.b64encode((ROOT / "public/img/ripple.webp").read_bytes()).decode()
        self.voucher = self.ok("admin", "voucher.issue", {"value": 50000, "currency": "EUR", "key": key()})
        self.receipts, self.tasks, self.recordings = {}, {}, {}
        for role in ("customer", "admin"):
            self.ok(role, "basket.set", {"id": "ripple", "qty": 1})
            self.receipts[role] = self.ok(role, "order.place", {**order(), "voucher": self.voucher["code"],
                                                              "currency": "EUR", "expectedTotal": 0})["id"]
            self.tasks[role] = self.ok(role, "invoice.email", {"id": self.receipts[role]})
            self.recordings[role] = self.ok(role, "recording.start", {"kind": "video"})["id"]
        self.digital = self.ok("admin", "file.start", {"name": "matrix.bin", "size": 4})["id"]
        self.ok("guest", "contact.send", {"name": "Matrix", "email": "m@example.test", "message": "A question about orders."})
        self.inquiry = self.ok("admin", "contact.list")[0]["id"]
        # Demo orders with a price for the order workflow.
        self.flow = {}
        for step in ("ship", "refund", "cancel"):
            self.ok("admin", "basket.set", {"id": "ripple", "qty": 1})
            self.flow[step] = self.ok("admin", "order.place", {**order(), "currency": "EUR", "key": key()})["id"]
        self.api_key = self.ok("admin", "apikey.create", {"name": "Matrix", "scopes": ["shop:read"]})["id"]

    def ok(self, role, name, args=None, transport="api"):
        status, value = invoke(transport, self.clients[role], name, args or {})
        self.assertEqual(status, 200, (role, name, value))
        return value

    def arguments(self, role):
        owner = "customer" if role == "guest" else role
        receipt = {"id": self.receipts[owner]}
        recording = {"id": self.recordings[owner]}
        address = {k: v for k, v in order().items() if k in ("name", "street", "postal", "city", "country")}
        address["street"] = role + " test street 8"
        ticket = {"ticket": "0" * 48}
        return {
            "products.list": {}, "basket.get": {}, "basket.add": {"id": "ripple", "qty": 1, "key": key()},
            "basket.set": {"id": "ripple", "qty": 1}, "shop.state": {}, "events.list": {"after": 0},
            "account.register": credentials("new-" + role), "account.login": credentials(owner),
            "account.complete": ticket, "account.logout": {},
            "profile.save": {"name": "Matrix " + role}, "profile.addresses": {"billing": address, "shipping": address},
            "element.list": {"lang": "de"}, "element.inspect": {"id": "product.add", "lang": "de", "part": "text"},
            "commerce.currency": {"currency": "EUR"}, "checkout.quote": {"currency": "EUR"},
            "demo.voucher": {"currency": "EUR"}, "order.place": {**order(), "currency": "EUR"},
            "order.pay": receipt, "payment.status": receipt, "invoice.get": receipt, "invoice.email": receipt,
            "task.get": {"id": self.tasks[owner]}, "recording.list": {}, "recording.start": {"kind": "video"},
            "recording.append": {**recording, "seq": 0, "data": self.video},
            "recording.finish": {**recording, "count": 1}, "recording.delete": recording,
            "passkey.enroll": {"email": credentials(owner)["email"], "password": PASSWORD},
            "passkey.options": ticket, "passkey.verify": ticket,
            "admin.overview": {}, "admin.dashboard": {}, "admin.customers": {"q": "customer@example.test"},
            "admin.order": {"id": self.receipts["customer"]}, "admin.customer": {"id": self.customer_id},
            "admin.products": {"q": "ripple"}, "product.save": {**self.product, "rank": 12},
            "design.save": {**self.design, "space": 18}, "order.status": {**receipt, "status": "prepared"},
            "catalog.export": {"key": key()}, "media.upload": {"data": self.image},
            "merchant.settings": {}, "merchant.save": {**self.merchant, "company": "Matrix Store"},
            "voucher.issue": {"currency": "EUR", "value": 1000, "key": key()},
            "voucher.disable": {"id": self.voucher["id"]},
            "file.start": {"name": "matrix.bin", "size": 4},
            "file.append": {"id": self.digital, "seq": 0, "data": base64.b64encode(b"data").decode()},
            "file.finish": {"id": self.digital}, "file.list": {}, "downloads.list": {},
            "contact.send": {"name": "Matrix " + role, "email": "m@example.test", "message": "Question from the matrix."},
            "contact.list": {}, "contact.update": {"id": self.inquiry, "state": "done"},
            "account.verify": {"token": "0" * 64}, "account.verify.resend": {"lang": "de"},
            "password.reset.request": {"email": "nobody@example.test", "lang": "de"},
            "password.reset.complete": {"token": "0" * 64, "password": PASSWORD},
            "mail.templates": {}, "mail.outbox": {}, "mail.retry": {"id": "0" * 24},
            "mail.template.save": {"type": "order.shipped", "lang": "de", "subject": "Versand {{order}}", "body": "Hallo {{name}}"},
            "mail.preview": {"type": "order.shipped", "lang": "de"},
            "invoice.template.save": {"lang": "de", "title": "Rechnung", "footer": "Danke!"},
            "invoice.preview": {"lang": "de"},
            "order.ship": {"id": self.flow["ship"], "carrier": "DHL", "tracking": "00340434161234567890"},
            "order.return": {"id": self.flow["ship"], "restock": True},
            "order.refund": {"id": self.flow["refund"], "amount": 100},
            "order.cancel": {"id": self.flow["cancel"], "reason": "Matrix"},
            "account.confirm": {"password": PASSWORD},
            "apikey.list": {}, "apikey.create": {"name": "Matrix " + role, "scopes": ["orders:write"], "days": 7},
            "apikey.revoke": {"id": self.api_key},
        }

    def matrix(self, transport):
        manifest = json.loads((ROOT / "shop/operations.json").read_text())
        self.assertEqual({n: a["access"] for n, a in manifest.items()}, POLICY)
        client = self.clients["guest"]
        advertised = client.request("/api/v1/actions")[1]["actions"]
        self.assertEqual({a["name"]: a["access"] for a in advertised}, POLICY)
        self.assertCountEqual([t["name"] for t in rpc(client, "tools/list", {})["tools"]], POLICY)
        counts = Counter()
        for role, client in self.clients.items():
            args = self.arguments(role)
            self.assertEqual(args.keys(), POLICY.keys())
            # Logout is last so the same real session covers the rest of this role's actions.
            for name in [n for n in args if n != "account.logout"] + ["account.logout"]:
                with self.subTest(transport=transport, role=role, action=name):
                    actor = client
                    if role == "guest" and name in ("account.register", "account.login"):
                        actor = Client(self.server)  # The successful transition should not sign in the other guest calls.
                    status, value = invoke(transport, actor, name, args[name])
                    want_status, want_error = expected(role, name)
                    self.assertEqual((status, value if status != 200 else None), (want_status, want_error))
                    if status != 200:
                        counts["access denied" if want_error in ("login", "adminOnly") else "ceremony/session required"] += 1
                        continue
                    counts["success"] += 1
                    if name in ("account.register", "account.login", "account.logout"):
                        identity = invoke(transport, actor, "shop.state", {})[1]["identity"]
                        self.assertEqual(identity["signed"], name != "account.logout")
                    elif name in ("order.pay", "payment.status"):
                        self.assertEqual(value["status"], "paid")
                    elif name == "passkey.enroll":
                        self.assertTrue(value["ticket"])
                    elif name == "recording.finish":
                        status, data, _ = actor.request(value["url"])
                        self.assertEqual(status, 200)
                        self.assertIn(b"ftyp", data[:16])
                    elif name == "invoice.get":
                        status, data, _ = actor.request(value["url"])
                        self.assertEqual(status, 200)
                        self.assertTrue(data.startswith(b"%PDF-"))
                    elif name == "demo.voucher":
                        self.assertEqual(value["currency"], "EUR")
                        self.assertEqual(self.ok(role, name, args[name], transport)["id"], value["id"])
        self.assertEqual(sum(counts.values()), len(POLICY) * len(self.clients))
        print(f"{transport}: {sum(counts.values())} role/action cases {dict(counts)}")

    def test_api(self):
        self.matrix("api")

    def test_storefront_action_endpoint(self):
        self.matrix("storefront")

    def test_mcp(self):
        self.matrix("mcp")

    def test_private_resources(self):
        outsider = Client(self.server)
        self.assertEqual(invoke("api", outsider, "account.register", credentials("other"))[0], 200)
        personal = self.ok("customer", "demo.voucher", {"currency": "EUR"})
        self.ok("customer", "basket.set", {"id": "ripple", "qty": 1})
        check = {"currency": "EUR", "voucher": personal["code"]}
        self.assertEqual(invoke("api", outsider, "basket.set", {"id": "ripple", "qty": 1})[0], 200)
        self.assertEqual(invoke("api", outsider, "checkout.quote", check), (409, "voucherInvalid"))
        self.assertEqual(invoke("api", outsider, "basket.set", {"id": "ripple", "qty": 0})[0], 200)
        purchase = {**order(), **check, "expectedTotal": 0}
        receipt = self.ok("customer", "order.place", purchase)
        self.assertEqual(self.ok("customer", "order.place", purchase)["id"], receipt["id"])
        self.assertEqual(self.ok("customer", "demo.voucher", {"currency": "EUR"})["remaining"], 6600)
        self.assertEqual(self.ok("customer", "demo.voucher", {"currency": "USD"})["remaining"], 10000)
        number = self.receipts["customer"]
        recording = self.recordings["customer"]
        invoice = self.ok("customer", "invoice.get", {"id": number})["url"]
        self.ok("customer", "profile.addresses", self.arguments("customer")["profile.addresses"])
        self.ok("customer", "basket.set", {"id": "arc", "qty": 2})
        for transport in ("api", "storefront", "mcp"):
            for name, args, denial in (
                ("payment.status", {"id": number}, (404, "missing")),
                ("order.pay", {"id": number}, (404, "missing")),
                ("invoice.get", {"id": number}, (404, "missing")),
                ("invoice.email", {"id": number}, (404, "missing")),
                ("task.get", {"id": self.tasks["customer"]}, (403, "adminOnly")),
                ("recording.append", {"id": recording, "seq": 0, "data": self.video}, (404, "missing")),
                ("recording.finish", {"id": recording, "count": 1}, (404, "missing")),
                ("recording.delete", {"id": recording}, (404, "missing")),
            ):
                with self.subTest(transport=transport, foreign=name):
                    self.assertEqual(invoke(transport, outsider, name, args), denial)
            with self.subTest(transport=transport):
                state = invoke(transport, outsider, "shop.state", {})[1]
                self.assertEqual((state["orders"], state["cart"]), ([], {}))
                self.assertNotIn("billing", state["profile"])
                self.assertEqual(invoke(transport, outsider, "recording.list", {}), (200, []))
                self.assertEqual(self.ok("admin", "invoice.get", {"id": number}, transport)["url"], invoice)
                self.ok("admin", "task.get", {"id": self.tasks["customer"]}, transport)
        self.assertEqual(outsider.request(invoice)[0], 404)
        self.assertEqual(self.clients["guest"].request(invoice)[0], 401)
        self.assertEqual(self.ok("customer", "basket.get"), {"arc": 2})
        self.assertEqual(self.ok("customer", "recording.list")[0]["id"], recording)


if __name__ == "__main__":
    unittest.main(verbosity=2)
