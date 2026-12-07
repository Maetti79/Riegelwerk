"""Checks the TLS 1.3 key exchange policy of the native listener with openssl s_client."""
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
BIN = ROOT / "build/rgl"
SHOP = ROOT / "shop/app.json"


class Listener:
    def __init__(self, root, option=None, env=None):
        keys = root / "keys"
        if not keys.exists():
            subprocess.run([BIN, "keys", "init", keys], check=True, capture_output=True)
        cert, key = root / "cert.pem", root / "server.key"
        if not cert.exists():
            subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
                            "-nodes", "-days", "1", "-subj", "/CN=localhost", "-keyout", key, "-out", cert],
                           check=True, capture_output=True)
        args = [BIN, "serve", SHOP, "--data", root / "state", "--port", "0", "--tls-cert", cert, "--tls-key", key]
        if option:
            args += ["--tls-key-exchange", option]
        self.process = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                        env={**os.environ, "RGL_KEY_DIR": str(keys), **(env or {})})
        line = self.process.stdout.readline()
        if not line.startswith("Listening on "):
            raise AssertionError(self.process.stderr.read())
        self.port = int(line.strip().rsplit(":", 1)[1])
        self.banner = self.process.stderr.readline().strip()

    def handshake(self, groups):
        """Returns the negotiated group, or None when the server refuses the handshake."""
        out = subprocess.run(["openssl", "s_client", "-connect", f"127.0.0.1:{self.port}", "-tls1_3", "-groups", groups],
                             input="", capture_output=True, text=True, timeout=10).stdout
        if not re.search(r"Cipher is TLS_", out):
            return None
        named = re.search(r"Negotiated TLS1\.3 group: (\S+)", out)
        if named and named.group(1) != "<NULL>":
            return named.group(1)
        temp = re.search(r"(?:Peer|Server) Temp Key: (?:ECDH, )?([A-Za-z0-9]+)", out)
        return temp.group(1) if temp else None

    def close(self):
        self.process.terminate()
        self.process.communicate(timeout=6)


class KeyExchangePolicy(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = Path(self.dir.name)

    def tearDown(self):
        self.dir.cleanup()

    def listen(self, option=None, env=None):
        server = Listener(self.root, option, env)
        self.addCleanup(server.close)
        return server

    def test_required_is_the_default_and_refuses_classical_clients(self):
        server = self.listen()
        self.assertEqual(server.banner, "TLS 1.3 key exchange: X25519MLKEM768 required")
        self.assertEqual(server.handshake("X25519MLKEM768"), "X25519MLKEM768")
        self.assertEqual(server.handshake("X25519:X25519MLKEM768"), "X25519MLKEM768")
        self.assertIsNone(server.handshake("X25519"))
        self.assertIsNone(server.handshake("secp256r1"))

    def test_preferred_upgrades_capable_clients_and_admits_classical_ones(self):
        server = self.listen("preferred")
        self.assertIn("preferred", server.banner)
        # A client that offers X25519 first is asked for an ML-KEM key share.
        self.assertEqual(server.handshake("X25519:X25519MLKEM768"), "X25519MLKEM768")
        self.assertEqual(server.handshake("X25519MLKEM768:X25519"), "X25519MLKEM768")
        self.assertEqual(server.handshake("X25519"), "X25519")
        self.assertIn(server.handshake("secp256r1"), ("secp256r1", "prime256v1"))

    def test_environment_selects_the_policy_and_invalid_values_stop_startup(self):
        server = self.listen(env={"RGL_TLS_KEY_EXCHANGE": "preferred"})
        self.assertEqual(server.handshake("X25519"), "X25519")
        server.close()
        with self.assertRaises(AssertionError):
            Listener(self.root, "classical")


if __name__ == "__main__":
    unittest.main()
