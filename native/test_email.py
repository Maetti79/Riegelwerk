"""Transactional email, account recovery and the order workflow against a local SMTP fixture."""
import base64
import email
import email.header
import json
import re
import socketserver
import sqlite3
import ssl
import subprocess
import tempfile
import threading
import time
import unittest
import uuid
from pathlib import Path

from test_actions import CREDS, order
from test_storefront import BIN, Client, Server


def decoded(value):
    return str(email.header.make_header(email.header.decode_header(value)))


def text(message):
    for part in message.walk():
        if part.get_content_type() == "text/plain":
            return part.get_payload(decode=True).decode()
    return ""


class Mailbox:
    """A TLS SMTP server on loopback that keeps every message it receives."""

    def __init__(self, folder):
        self.messages = []
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
                        "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
                        "-keyout", folder / "tls.key", "-out", folder / "ca.pem"], capture_output=True, check=True)
        tls.load_cert_chain(folder / "ca.pem", folder / "tls.key")
        inbox = self.messages

        class SMTP(socketserver.StreamRequestHandler):
            def handle(self):
                self.wfile.write(b"220 localhost test\r\n")
                for line in self.rfile:
                    command = line.split(None, 1)[0].upper()
                    if command == b"EHLO": self.wfile.write(b"250 localhost\r\n")
                    elif command == b"DATA":
                        self.wfile.write(b"354 send message\r\n")
                        body = b""
                        for fragment in self.rfile:
                            if fragment == b".\r\n": break
                            body += fragment
                        inbox.append(email.message_from_bytes(body))
                        self.wfile.write(b"250 received\r\n")
                    elif command == b"QUIT":
                        self.wfile.write(b"221 bye\r\n")
                        return
                    else: self.wfile.write(b"250 OK\r\n")

        self.server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), SMTP)
        self.server.daemon_threads = True
        self.server.socket = tls.wrap_socket(self.server.socket, server_side=True)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.settings = {"url": "smtps://localhost:" + str(self.server.server_address[1]),
                         "from": "studio@example.test", "caFile": str(folder / "ca.pem")}

    def wait(self, count, seconds=10):
        end = time.time() + seconds
        while len(self.messages) < count and time.time() < end:
            time.sleep(.05)
        if len(self.messages) < count:
            raise AssertionError(f"expected {count} messages, got {[decoded(m['Subject']) for m in self.messages]}")
        return self.messages[count - 1]

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class Email(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.mail = Mailbox(self.path)
        self.addCleanup(self.mail.close)
        config = self.path / "settings.json"
        subprocess.run([BIN, "config", "init", config], check=True)
        settings = json.loads(config.read_text())
        settings.update(smtp=self.mail.settings, publicOrigin="https://shop.example.test")
        config.write_text(json.dumps(settings))
        self.server = Server(self.path, extra_env={"RGL_CONFIG": str(config)})
        self.addCleanup(self.server.close)
        self.admin = Client(self.server)
        self.ok(self.admin, "account.register", {**CREDS, "email": "owner@example.test", "lang": "en"})
        self.server.grant("owner@example.test")
        self.mail.wait(1)  # the owner's own welcome message
        self.seen = 1

    def call(self, client, name, args=None):
        status, body, _ = client.request("/api/v1/actions/" + name, {} if args is None else args)
        return status, body["value"] if status == 200 else body["error"]

    def ok(self, client, name, args=None):
        status, value = self.call(client, name, args)
        self.assertEqual(status, 200, (name, value))
        return value

    def next_mail(self):
        self.seen += 1
        return self.mail.wait(self.seen)

    def customer(self, address="ada@example.test", lang="de"):
        client = Client(self.server)
        self.ok(client, "account.register", {**CREDS, "email": address, "lang": lang})
        welcome = self.next_mail()
        link = re.search(r"https://shop\.example\.test/(\w+)/([\w-]+)#([a-f0-9]{64})", text(welcome))
        self.assertIsNotNone(link, text(welcome))
        return client, welcome, link

    def test_confirmation_link_unlocks_order_mails(self):
        client, welcome, link = self.customer()
        self.assertEqual(decoded(welcome["Subject"]), "Bitte bestätige deine E-Mail-Adresse")
        self.assertIn("=?UTF-8?B?", welcome["Subject"])  # non-ASCII subjects are RFC 2047 encoded
        self.assertEqual(link.group(1, 2), ("de", "e-mail-bestaetigen"))
        self.assertIn("Hallo New Customer", text(welcome))
        self.assertFalse(self.ok(client, "shop.state")["identity"]["verified"])
        # Orders of an unconfirmed mailbox send nothing.
        self.ok(client, "basket.set", {"id": "ripple", "qty": 1})
        quiet = self.ok(client, "order.place", {**order(), "lang": "de"})["id"]
        self.assertEqual(self.call(Client(self.server), "account.verify", {"token": "f" * 64}), (400, "tokenInvalid"))
        self.assertEqual(self.call(Client(self.server), "account.verify", {"token": "../x"}), (400, "tokenInvalid"))
        self.assertEqual(self.ok(Client(self.server), "account.verify", {"token": link.group(3)}), {"verified": True})
        self.assertEqual(self.call(client, "account.verify", {"token": link.group(3)}), (400, "tokenInvalid"))
        self.assertTrue(self.ok(client, "shop.state")["identity"]["verified"])
        self.ok(client, "basket.set", {"id": "ripple", "qty": 2})
        placed = self.ok(client, "order.place", {**order(), "lang": "de"})["id"]
        confirmation = self.next_mail()
        self.assertEqual(decoded(confirmation["Subject"]), "Bestellbestätigung " + placed)
        self.assertIn("2 × Ripple", text(confirmation))
        self.assertIn("68,00", text(confirmation))
        self.assertIn("https://shop.example.test/de/bestellung/" + placed, text(confirmation))
        self.assertTrue(any(p.get_content_type() == "application/pdf" for p in confirmation.walk()))
        self.assertEqual(confirmation["Auto-Submitted"], "auto-generated")
        self.assertNotIn(quiet, "".join(decoded(m["Subject"]) for m in self.mail.messages))
        outbox = self.ok(self.admin, "mail.outbox")
        self.assertEqual({m["type"] for m in outbox}, {"account.verify", "order.confirmation"})
        self.assertTrue(all(m["state"] == "sent" for m in outbox))
        self.assertEqual(self.call(client, "mail.outbox"), (403, "adminOnly"))
        # Delivered links are not kept, and nothing is stored in clear text.
        database = (self.server.data / "rgl.sqlite").read_bytes()
        for secret in (link.group(3).encode(), b"ada@example.test", "Bestellbestätigung".encode()):
            self.assertNotIn(secret, database)

    def test_password_reset_signs_out_everywhere(self):
        client, _, link = self.customer("grace@example.test", "en")
        other = Client(self.server)
        self.ok(other, "account.login", {"email": "grace@example.test", "password": CREDS["password"]})
        guest = Client(self.server)
        self.assertEqual(self.ok(guest, "password.reset.request", {"email": "nobody@example.test"}), {"sent": True})
        self.assertEqual(self.ok(guest, "password.reset.request", {"email": "GRACE@example.test", "lang": "en"}), {"sent": True})
        reset = self.next_mail()
        self.assertEqual(decoded(reset["Subject"]), "Set a new password for Riegelwerk")
        token = re.search(r"/en/reset-password#([a-f0-9]{64})", text(reset)).group(1)
        self.assertIn("60 minutes", text(reset))
        self.assertEqual(self.call(guest, "password.reset.complete", {"token": token, "password": "short"}),
                         (400, "field.password"))
        self.assertEqual(self.call(guest, "password.reset.complete", {"token": "a" * 64, "password": "x" * 16}),
                         (400, "tokenInvalid"))
        fresh = "a-brand-new-passphrase"
        self.assertEqual(self.ok(guest, "password.reset.complete", {"token": token, "password": fresh}), {"reset": True})
        self.assertEqual(self.call(guest, "password.reset.complete", {"token": token, "password": fresh}),
                         (400, "tokenInvalid"))
        for session in (client, other):
            self.assertFalse(self.ok(session, "shop.state")["identity"]["signed"])
        self.assertEqual(self.call(Client(self.server), "account.login",
                                   {"email": "grace@example.test", "password": CREDS["password"]})[0], 401)
        back = Client(self.server)
        self.ok(back, "account.login", {"email": "grace@example.test", "password": fresh})
        self.assertTrue(self.ok(back, "shop.state")["identity"]["verified"])  # the link proved the mailbox
        # Three requests per address in five minutes; the answer stays the same for unknown addresses.
        for _ in range(2):
            self.ok(guest, "password.reset.request", {"email": "grace@example.test"})
        self.assertEqual(self.call(guest, "password.reset.request", {"email": "grace@example.test"}), (429, "busy"))
        time.sleep(.5)
        self.assertEqual(len(self.mail.messages), self.seen + 2)  # two more reset messages, no more

    def test_templates_and_order_workflow(self):
        client, _, link = self.customer()
        self.ok(client, "account.verify", {"token": link.group(3)})
        self.assertEqual(self.call(self.admin, "mail.template.save",
                                   {"type": "order.shipped", "lang": "de", "subject": "Unterwegs: {{order}}",
                                    "body": "Hallo {{name}}, {{secret}}"}), (400, "field.body"))
        self.assertEqual(self.call(self.admin, "mail.template.save",
                                   {"type": "order.shipped", "lang": "de", "subject": "A\r\nBcc: x@example.test",
                                    "body": "x"}), (400, "field.subject"))
        self.ok(self.admin, "mail.template.save", {"type": "order.shipped", "lang": "de", "subject": "Unterwegs: {{order}}",
                                                   "body": "Hallo {{name}},\nSendung {{tracking}} mit {{carrier}}."})
        preview = self.ok(self.admin, "mail.preview", {"type": "order.shipped", "lang": "de"})
        self.assertEqual(preview["subject"], "Unterwegs: RGL-1A2B3C4D")
        draft = self.ok(self.admin, "mail.preview", {"type": "order.shipped", "lang": "de", "subject": "Neu {{order}}", "body": "B"})
        self.assertEqual(draft["subject"], "Neu RGL-1A2B3C4D")
        templates = self.ok(self.admin, "mail.templates")
        shipped = next(t for t in templates["types"] if t["type"] == "order.shipped")
        self.assertIn("tracking", shipped["placeholders"])
        self.assertEqual(shipped["custom"]["de"]["subject"], "Unterwegs: {{order}}")

        self.ok(self.admin, "invoice.template.save", {"lang": "de", "title": "Rechnungskopie", "footer": "IBAN DE00 1234\nDanke!"})
        pdf = base64.b64decode(self.ok(self.admin, "invoice.preview", {"lang": "de", "intro": "Vorschau-Einleitung"})["pdf"])
        self.assertIn("Vorschau-Einleitung", subprocess.run(["pdftotext", "-", "-"], input=pdf, capture_output=True,
                                                             check=True).stdout.decode())

        self.ok(client, "basket.set", {"id": "ripple", "qty": 2})
        placed = self.ok(client, "order.place", {**order(), "lang": "de"})["id"]
        confirmation = self.next_mail()
        attachment = next(p for p in confirmation.walk() if p.get_content_type() == "application/pdf").get_payload(decode=True)
        invoice = subprocess.run(["pdftotext", "-", "-"], input=attachment, capture_output=True, check=True).stdout.decode()
        self.assertIn("Rechnungskopie", invoice)
        self.assertIn("IBAN DE00 1234", invoice)

        self.ok(self.admin, "order.ship", {"id": placed, "carrier": "DHL", "tracking": "00340434161234567890"})
        shipped_mail = self.next_mail()
        self.assertEqual(decoded(shipped_mail["Subject"]), "Unterwegs: " + placed)
        self.assertIn("Sendung 00340434161234567890 mit DHL.", text(shipped_mail))
        self.assertEqual(self.call(self.admin, "order.cancel", {"id": placed}), (409, "orderState"))
        self.assertEqual(self.call(self.admin, "order.ship", {"id": placed, "tracking": "x;rm -rf"}), (400, "field.tracking"))
        self.ok(self.admin, "order.return", {"id": placed, "restock": True})
        self.assertIn("Rücksendung", decoded(self.next_mail()["Subject"]))
        self.assertEqual(self.call(self.admin, "order.status", {"id": placed, "status": "complete"}), (409, "orderState"))
        self.assertEqual(self.call(self.admin, "order.refund", {"id": placed, "amount": 6801}), (400, "field.amount"))
        self.assertEqual(self.ok(self.admin, "order.refund", {"id": placed, "amount": 1000, "reason": "Kratzer"})["state"], "demo")
        refund = self.next_mail()
        self.assertIn("10,00", text(refund))
        self.ok(self.admin, "order.refund", {"id": placed, "amount": 5800})
        self.next_mail()
        self.assertEqual(self.call(self.admin, "order.refund", {"id": placed, "amount": 1}), (409, "nothingToRefund"))
        self.assertEqual(self.call(client, "order.refund", {"id": placed, "amount": 1}), (403, "adminOnly"))
        detail = self.ok(self.admin, "admin.order", {"id": placed})
        self.assertEqual(detail["refunded"], 6800)
        self.assertEqual(detail["status"], "returned")
        self.assertEqual([h["name"] for h in detail["history"]],
                         ["order.shipped", "order.returned", "refund.requested", "refund.requested"])
        receipt = client.request("/api/page/de/bestellung/" + placed)[1]["state"]["orders"]
        mine = next(o for o in receipt if o["id"] == placed)
        self.assertEqual((mine["refunded"], mine["shipment"]["tracking"]), (6800, "00340434161234567890"))
        dashboard = self.ok(self.admin, "admin.dashboard", {"status": "returned"})
        self.assertEqual(dashboard["kpis"]["revenue"], 0)  # fully refunded

        # Canceling an unshipped order returns the voucher and stock, and refunds the rest.
        self.ok(client, "basket.set", {"id": "ripple", "qty": 1})
        second = self.ok(client, "order.place", {**order(), "lang": "de"})["id"]
        self.next_mail()
        canceled = self.ok(self.admin, "order.cancel", {"id": second, "reason": "Nicht lieferbar"})
        self.assertEqual((canceled["status"], canceled["refund"]["amount"]), ("canceled", 3400))
        cancel_mail = self.next_mail()
        self.assertIn("storniert", decoded(cancel_mail["Subject"]))
        self.assertIn("Nicht lieferbar", text(cancel_mail))
        self.assertIn("Erstattung", decoded(self.next_mail()["Subject"]))
        self.assertEqual(self.call(self.admin, "order.cancel", {"id": second}), (409, "orderState"))
        self.assertEqual(client.request("/api/invoices/" + second + ".pdf")[0], 409)

    def test_contact_message_reaches_the_merchant(self):
        settings = self.ok(self.admin, "merchant.settings")["settings"]
        update = {k: settings[k] for k in ("company", "email", "address", "vatId", "currency", "selling", "taxMode",
                                           "countries", "shippingCents", "categories", "legal", "revision",
                                           "currencies", "taxClasses", "downloads", "content")}
        update.update(company="Atelier Nord", email="inbox@example.test")
        self.ok(self.admin, "merchant.save", update)
        self.ok(Client(self.server), "contact.send", {"name": "Lin", "email": "lin@example.test",
                                                      "message": "Ist die Arc dimmbar?", "lang": "de"})
        note = self.next_mail()
        self.assertIn("inbox@example.test", note["To"])
        self.assertIn("Riegelwerk", decoded(note["From"]))  # the shop name, not the legal company name
        self.assertIn("Ist die Arc dimmbar?", text(note))


class HeldWithoutSmtp(unittest.TestCase):
    def test_messages_are_held_and_cannot_be_retried_without_smtp(self):
        with tempfile.TemporaryDirectory() as folder:
            server = Server(Path(folder))
            try:
                admin = Client(server)
                admin.request("/api/v1/actions/account.register", {**CREDS, "email": "owner@example.test"})
                server.grant("owner@example.test")
                status, body, _ = admin.request("/api/v1/actions/mail.outbox", {})
                self.assertEqual([m["state"] for m in body["value"]], ["held"])
                self.assertFalse(admin.request("/api/v1/actions/mail.templates", {})[1]["value"]["smtp"])
                self.assertEqual(admin.request("/api/v1/actions/mail.retry", {"id": body["value"][0]["id"]})[0], 503)
            finally:
                server.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
