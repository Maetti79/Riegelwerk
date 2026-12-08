"""Raw HTTP/1.1 probes against the native server: request smuggling, path tricks and malformed input.

Each probe sends bytes a proxy or attacker could send and checks that the server
either answers exactly one well-formed response or closes the connection, and
never serves a file outside its public folders.
"""
import re
import socket
import tempfile
import time
import unittest
from pathlib import Path

from test_storefront import Client, Server


def exchange(port, raw, wait=1.5):
    with socket.create_connection(("127.0.0.1", port), timeout=wait) as s:
        s.sendall(raw)
        data = b""
        end = time.time() + wait
        try:
            while time.time() < end:
                chunk = s.recv(65536)
                if not chunk:
                    break
                data += chunk
        except (socket.timeout, ConnectionResetError):
            pass
    return data


def statuses(data):
    # A status line directly follows the previous body, which need not end in CRLF.
    return [int(code) for code in re.findall(rb"HTTP/1\.[01] (\d{3}) ", data)]


class Hardening(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.server = Server(Path(cls.tmp.name))

    @classmethod
    def tearDownClass(cls):
        cls.server.close()
        cls.tmp.cleanup()

    def send(self, raw):
        return exchange(self.server.port, raw)

    def test_conflicting_lengths_never_smuggle_a_second_request(self):
        smuggled = b"GET /api/v1/actions HTTP/1.1\r\nHost: x\r\n\r\n"
        # Control: two honest pipelined requests get two answers, so the probe can see a second one.
        honest = b"GET /api/v1/actions HTTP/1.1\r\nHost: localhost\r\n\r\n" + smuggled.replace(b"x", b"localhost")
        self.assertEqual(statuses(self.send(honest)), [200, 200])
        probes = [
            # CL.TE and TE.CL
            b"POST /api/v1/actions/shop.state HTTP/1.1\r\nHost: localhost\r\nContent-Length: 4\r\n"
            b"Transfer-Encoding: chunked\r\n\r\n0\r\n\r\n" + smuggled,
            b"POST /api/v1/actions/shop.state HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n"
            b"Content-Length: 50\r\n\r\n0\r\n\r\n" + smuggled,
            # duplicate and malformed lengths
            b"POST /api/v1/actions/shop.state HTTP/1.1\r\nHost: localhost\r\nContent-Length: 2\r\n"
            b"Content-Length: 40\r\n\r\n{}" + smuggled,
            b"POST /api/v1/actions/shop.state HTTP/1.1\r\nHost: localhost\r\nContent-Length: +2\r\n\r\n{}" + smuggled,
            # obfuscated transfer codings
            b"POST /api/v1/actions/shop.state HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: xchunked\r\n\r\n0\r\n\r\n" + smuggled,
            b"POST /api/v1/actions/shop.state HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked, identity\r\n\r\n0\r\n\r\n" + smuggled,
            b"POST /api/v1/actions/shop.state HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding:\x0bchunked\r\n\r\n0\r\n\r\n" + smuggled,
            # obsolete line folding and bare LF
            b"POST /api/v1/actions/shop.state HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: identity\r\n chunked\r\n\r\n0\r\n\r\n" + smuggled,
            b"GET / HTTP/1.1\nHost: localhost\n\n" + smuggled,
            # chunk size overflow and extension abuse
            b"POST /api/v1/actions/shop.state HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n"
            b"ffffffffffffffffff\r\n{}\r\n0\r\n\r\n" + smuggled,
            b"POST /api/v1/actions/shop.state HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n"
            b"2;" + b"a" * 20000 + b"\r\n{}\r\n0\r\n\r\n" + smuggled,
        ]
        for raw in probes:
            with self.subTest(raw=raw[:90]):
                answers = statuses(self.send(raw))
                # At most one answer, and the smuggled listing (200 on /api/v1/actions) never shows up second.
                self.assertLessEqual(len(answers), 1, answers)

    def test_paths_cannot_leave_public_folders(self):
        for target in [b"/../settings.json", b"/%2e%2e/%2e%2e/etc/passwd", b"/img/..%2f..%2fshop/app.json",
                       b"/img/%2e%2e%2f%2e%2e%2fshop%2fapp.json", b"/media/..%5c..%5cetc%5cpasswd",
                       b"/img/ripple.webp%00.html", b"/.git/config", b"//etc/passwd", b"/img/./../../native/http.cpp",
                       b"/assets/..;/shop/app.json", b"/img/%c0%ae%c0%ae/%c0%ae%c0%ae/etc/passwd"]:
            with self.subTest(target=target):
                data = self.send(b"GET " + target + b" HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
                self.assertNotIn(b"root:x:0:0", data)
                self.assertNotIn(b"appSecret", data)
                self.assertNotIn(b"#include", data)
                self.assertNotIn(b"[core]", data)
                answers = statuses(data)
                self.assertTrue(not answers or answers[0] in (301, 302, 308, 400, 403, 404), (target, answers))

    def test_malformed_requests_are_rejected_and_the_server_stays_up(self):
        for raw in [b"\x16\x03\x01\x02\x00" + b"\x00" * 300,                       # TLS hello on plain port
                    b"GET " + b"/a" * 20000 + b" HTTP/1.1\r\nHost: x\r\n\r\n",     # oversized target
                    b"GET / HTTP/1.1\r\nHost: x\r\n" + b"X: " + b"y" * 70000 + b"\r\n\r\n",
                    b"GET / HTTP/9.9\r\nHost: x\r\n\r\n", b"G\x00T / HTTP/1.1\r\n\r\n",
                    b"GET / HTTP/1.1\r\nHost: x\r\nHost: y\r\n\r\n",
                    b"POST /api/v1/actions/basket.add HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n"
                    b"Content-Length: 12\r\n\r\n" + b"[" * 12,
                    b"POST /api/v1/actions/basket.add HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n"
                    b"Content-Length: 200001\r\n\r\n" + b"[" * 200001,
                    b"POST /mcp HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 3000001\r\n\r\n"]:
            with self.subTest(raw=raw[:60]):
                answers = statuses(self.send(raw))
                self.assertTrue(all(code >= 400 for code in answers), answers)
        # Still serving normal traffic.
        self.assertEqual(Client(self.server).request("/api/v1/actions/shop.state", {})[0], 200)

    def test_json_bodies_are_data_not_code(self):
        # React2Shell-style payloads: prototype keys and serialized references are plain strings here.
        payloads = [{"__proto__": {"admin": True}, "id": "ripple", "qty": 1},
                    {"constructor": {"prototype": {"admin": True}}, "id": "ripple", "qty": 1},
                    {"then": "$1:__proto__:then", "id": "$@0", "qty": 1},
                    {"id": "ripple\"); system(\"id", "qty": 1}]
        client = Client(self.server)
        for body in payloads:
            with self.subTest(body=body):
                status, _, _ = client.request("/api/v1/actions/basket.set", body)
                self.assertIn(status, (200, 400, 404))
        identity = client.request("/api/v1/actions/shop.state", {})[1]["value"]["identity"]
        self.assertFalse(identity["admin"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
