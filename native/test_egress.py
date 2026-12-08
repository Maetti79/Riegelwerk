"""Remote service calls tunnel through the egress proxy; loopback services stay direct."""
import http.server
import json
import socket
import socketserver
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from test_storefront import BIN, Client, Server

ALLOWED = "service.test"


class Backend(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"host": self.headers["Host"], "path": self.path}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


def proxy_for(seen):
    class Proxy(socketserver.StreamRequestHandler):
        def handle(self):
            line = self.rfile.readline().decode()
            while self.rfile.readline() not in (b"\r\n", b""):
                pass
            method, target, _ = line.split(" ", 2)
            host = target.rsplit(":", 1)[0]
            seen.append((method, target))
            if method != "CONNECT" or host != ALLOWED:
                self.wfile.write(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
                return
            # An allowed tunnel opens; this test has no trusted TLS peer behind it.
            self.wfile.write(b"HTTP/1.1 200 Connection established\r\n\r\n")
    return Proxy


class EgressProxy(unittest.TestCase):
    def test_service_calls_tunnel_through_the_proxy_and_respect_its_allowlist(self):
        backend = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Backend)
        threading.Thread(target=backend.serve_forever, daemon=True).start()
        self.addCleanup(backend.shutdown)
        seen = []
        proxy = socketserver.ThreadingTCPServer(("127.0.0.1", 0), proxy_for(seen))
        proxy.daemon_threads = True
        threading.Thread(target=proxy.serve_forever, daemon=True).start()
        self.addCleanup(proxy.shutdown)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "calls.rgl").write_text(
                'class Calls\n  method allowed(input)\n    return api.get("allowed", "items")\n  end\n'
                '  method denied(input)\n    return api.get("denied", "items")\n  end\n'
                '  method local(input)\n    return api.get("local", "items")\n  end\nend\n')
            manifest = root / "app.json"
            manifest.write_text(json.dumps({"sources": ["calls.rgl"], "routes": {},
                                            "actions": {"allowed": "Calls.allowed", "denied": "Calls.denied",
                                                        "local": "Calls.local"}}))
            cfg = root / "settings.json"
            subprocess.run([BIN, "config", "init", cfg], check=True)
            settings = json.loads(cfg.read_text())
            settings["services"] = {"allowed": {"base": "https://" + ALLOWED},
                                    "denied": {"base": "https://blocked.test"},
                                    "local": {"base": "http://127.0.0.1:%d/" % backend.server_address[1]}}
            cfg.write_text(json.dumps(settings))
            server = Server(root, manifest=manifest, extra_env={
                "RGL_CONFIG": str(cfg), "RGL_EGRESS_PROXY": "http://127.0.0.1:%d" % proxy.server_address[1]})
            self.addCleanup(server.close)
            client = Client(server)
            self.assertNotEqual(client.request("/api/v1/actions/allowed", {})[0], 200)
            self.assertNotEqual(client.request("/api/v1/actions/denied", {})[0], 200)
            self.assertEqual(seen, [("CONNECT", ALLOWED + ":443"), ("CONNECT", "blocked.test:443")])
            status, reply, _ = client.request("/api/v1/actions/local", {})
            self.assertEqual(status, 200, reply)
            self.assertEqual(reply["value"]["path"], "/items")
            self.assertEqual(len(seen), 2)

    def test_invalid_proxy_setting_stops_startup(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(AssertionError):
                Server(Path(directory), extra_env={"RGL_EGRESS_PROXY": "socks5://user:pw@proxy:1080"}).close()


if __name__ == "__main__":
    unittest.main()
