"""Operator API keys over HTTP and MCP, and password confirmation for sensitive back-office actions."""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from test_actions import CREDS, order
from test_storefront import Client, Server

OWNER = {**CREDS, "email": "owner@example.test"}


class Manifest(unittest.TestCase):
    def test_every_admin_action_declares_a_scope(self):
        import json
        from test_storefront import ROOT
        operations = json.loads((ROOT / "shop/operations.json").read_text())
        scopes = {"shop:read", "catalog:write", "orders:write", "payments:write", "settings:write"}
        for name, op in operations.items():
            with self.subTest(action=name):
                if op["access"] == "admin" and not name.startswith("apikey."):
                    self.assertIn(op.get("scope"), scopes)
                else:
                    self.assertNotIn("scope", op)


class Bearer(Client):
    """A client that authenticates with an Authorization header and keeps no cookies."""

    def __init__(self, server, token):
        super().__init__(server)
        self.token = token

    def request(self, path, body=None, headers=None, method=None):
        self.jar.clear()
        return super().request(path, body, headers={**(headers or {}), "Authorization": "Bearer " + self.token},
                               method=method)


class ApiKeys(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.server = Server(Path(tmp.name))
        self.addCleanup(self.server.close)
        self.admin = Client(self.server)
        self.ok(self.admin, "account.register", OWNER)
        self.server.grant(OWNER["email"])
        self.db = self.server.data / "rgl.sqlite"

    def call(self, client, name, args=None):
        status, body, _ = client.request("/api/v1/actions/" + name, {} if args is None else args)
        return status, body["value"] if status == 200 else body["error"]

    def ok(self, client, name, args=None):
        status, value = self.call(client, name, args)
        self.assertEqual(status, 200, (name, value))
        return value

    def sql(self, statement, *args):
        with sqlite3.connect(self.db) as db:
            return db.execute(statement, args).fetchall()

    def key(self, *scopes, days=30):
        return self.ok(self.admin, "apikey.create", {"name": "Agent", "scopes": list(scopes), "days": days})

    def mcp(self, client, name, args):
        status, body, _ = client.request("/mcp", {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                                                  "params": {"name": name, "arguments": args}},
                                         headers={"Accept": "application/json, text/event-stream"})
        result = body["result"]["structuredContent"]
        return (result["status"], result["error"]) if body["result"]["isError"] else (200, result["value"])

    def test_scopes_limit_what_a_key_can_do(self):
        read = self.key("shop:read")
        self.assertRegex(read["token"], r"^rgl_[0-9a-f]{12}_[0-9a-f]{64}$")
        agent = Bearer(self.server, read["token"])
        self.assertEqual(self.call(agent, "admin.dashboard")[0], 200)
        self.assertEqual(self.call(agent, "products.list")[0], 200)
        product = self.ok(self.admin, "admin.products", {"q": "ripple"})["rows"][0]
        for name, args in [("product.save", {**product, "rank": 3}), ("order.status", {"id": "x", "status": "new"}),
                           ("merchant.save", {}), ("apikey.list", {}), ("apikey.create", {"name": "x", "scopes": ["shop:read"]}),
                           ("account.confirm", {"password": OWNER["password"]}), ("account.logout", {}),
                           ("password.reset.request", {"email": OWNER["email"]}), ("order.place", order())]:
            with self.subTest(action=name):
                self.assertEqual(self.call(agent, name, args), (403, "scope"))
        # The same rules apply over MCP; the catalog tells agents which scope each tool needs.
        self.assertEqual(self.mcp(agent, "admin.dashboard", {})[0], 200)
        self.assertEqual(self.mcp(agent, "product.save", {**product, "rank": 3}), (403, "scope"))
        catalog = {a["name"]: a for a in self.ok(Client(self.server), "shop.state") and
                   Client(self.server).request("/api/v1/actions")[1]["actions"]}
        self.assertEqual(catalog["order.refund"]["scope"], "payments:write")
        self.assertTrue(catalog["order.refund"]["stepUp"])
        writer = Bearer(self.server, self.key("catalog:write", "orders:write")["token"])
        self.assertEqual(self.call(writer, "product.save", {**product, "rank": 4})[0], 200)
        self.assertEqual(self.call(writer, "order.refund", {"id": "x", "amount": 1}), (403, "scope"))
        listed = {k["id"]: k for k in self.ok(self.admin, "apikey.list")}
        self.assertEqual(listed[read["id"]]["scopes"], ["shop:read"])
        self.assertGreaterEqual(listed[read["id"]]["calls"], 12)
        self.assertNotIn("token", listed[read["id"]])
        audit = self.sql("SELECT action,status FROM api_audit WHERE key=? ORDER BY seq", read["id"])
        self.assertIn(("product.save", 403), audit)
        self.assertIn(("admin.dashboard", 200), audit)
        # Only an HMAC of the secret is stored.
        self.assertNotIn(read["token"].split("_")[2].encode(), self.db.read_bytes())

    def test_revoked_expired_demoted_and_forged_keys_fail(self):
        first, second, third = self.key("shop:read"), self.key("shop:read"), self.key("shop:read")
        for token in (first["token"], second["token"], third["token"]):
            self.assertEqual(self.call(Bearer(self.server, token), "admin.dashboard")[0], 200)
        self.ok(self.admin, "apikey.revoke", {"id": first["id"]})
        self.assertEqual(self.call(Bearer(self.server, first["token"]), "admin.dashboard")[0], 401)
        self.sql("UPDATE api_keys SET expires=unixepoch()-1 WHERE id=?", second["id"])
        self.assertEqual(self.call(Bearer(self.server, second["token"]), "admin.dashboard")[0], 401)
        forged = third["token"][:-4] + ("0000" if not third["token"].endswith("0000") else "1111")
        for token in (forged, "rgl_" + "0" * 12 + "_" + "0" * 64, "rgl_short", third["token"] + "0"):
            with self.subTest(token=token[:20]):
                self.assertEqual(self.call(Bearer(self.server, token), "admin.dashboard")[0], 401)
        # A key is never accepted from a cookie.
        cookie = Client(self.server)
        status, _, _ = cookie.request("/api/v1/actions/admin.dashboard", {}, headers={"Cookie": "rgl_session=" + third["token"]})
        self.assertEqual(status, 403)
        self.sql("UPDATE customer_accounts SET admin=0")
        self.assertEqual(self.call(Bearer(self.server, third["token"]), "admin.dashboard")[0], 401)

    def test_limits(self):
        for _ in range(19):
            self.key("shop:read", days=1)
        agent = Bearer(self.server, self.key("shop:read")["token"])
        self.assertEqual(self.call(self.admin, "apikey.create", {"name": "21", "scopes": ["shop:read"]}), (409, "keyLimit"))
        self.assertEqual(self.call(self.admin, "apikey.create", {"name": "x", "scopes": ["root"]})[0], 400)
        self.assertEqual(self.call(self.admin, "apikey.create", {"name": "x", "scopes": ["shop:read"], "days": 366})[0], 400)
        statuses = [self.call(agent, "admin.overview")[0] for _ in range(301)]
        self.assertIn(429, statuses)
        self.assertEqual(statuses[0], 200)

    def test_sensitive_actions_need_a_recent_confirmation(self):
        self.ok(self.admin, "basket.set", {"id": "ripple", "qty": 1})
        placed = self.ok(self.admin, "order.place", order())["id"]
        # A fresh sign-in counts as confirmation for ten minutes.
        self.assertEqual(self.ok(self.admin, "order.refund", {"id": placed, "amount": 100})["state"], "demo")
        self.sql("UPDATE customer_sessions SET confirmed=unixepoch()-601")
        for name, args in [("order.refund", {"id": placed, "amount": 100}), ("order.cancel", {"id": placed}),
                           ("voucher.issue", {"currency": "EUR", "value": 500, "key": "k-1"}),
                           ("apikey.create", {"name": "x", "scopes": ["shop:read"]}), ("apikey.revoke", {"id": "0" * 12})]:
            with self.subTest(action=name):
                self.assertEqual(self.call(self.admin, name, args), (403, "stepUp"))
        self.assertEqual(self.call(self.admin, "admin.dashboard")[0], 200)  # reading needs no confirmation
        self.assertEqual(self.call(self.admin, "account.confirm", {"password": "wrong-passphrase"}), (401, "credentials"))
        self.assertEqual(self.ok(self.admin, "account.confirm", {"password": OWNER["password"]}), {"confirmed": True, "seconds": 600})
        self.assertEqual(self.ok(self.admin, "order.refund", {"id": placed, "amount": 100})["state"], "demo")
        # A key with the scope needs no password; that is what the scope grants.
        payments = Bearer(self.server, self.ok(self.admin, "apikey.create", {"name": "Payments", "scopes": ["payments:write"]})["token"])
        self.sql("UPDATE customer_sessions SET confirmed=0")
        self.assertEqual(self.call(payments, "order.refund", {"id": placed, "amount": 100})[0], 200)
        # Ten wrong passwords lock confirmation for five minutes.
        for _ in range(10):
            self.call(self.admin, "account.confirm", {"password": "wrong-passphrase"})
        self.assertEqual(self.call(self.admin, "account.confirm", {"password": OWNER["password"]}), (429, "busy"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
