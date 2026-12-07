"""Black-box checks of the standalone executable. Run with make test."""
import base64
import contextlib
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
BIN = ROOT / "build/rgl"
EXAMPLE = ROOT / "examples/catalog"
TOKEN = "fixture-" + "0" * 40


@contextlib.contextmanager
def serving(manifest, directory):
    child = subprocess.Popen([BIN, "serve", manifest, "--port", "0", "--data", directory],
                             env={**os.environ, "RGL_ADMIN_TOKEN": TOKEN}, text=True,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        line = child.stdout.readline()
        if not line.startswith("Listening on "):
            raise AssertionError(child.stderr.read())
        yield int(line.strip().rsplit(":", 1)[1])
    finally:
        child.terminate()
        child.communicate(timeout=5)


def req(port, path, body=None, admin=False):
    headers = {"Authorization": "Bearer " + TOKEN} if admin else {}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    try:
        res = urllib.request.urlopen(urllib.request.Request(
            f"http://127.0.0.1:{port}{path}", data=data, headers=headers), timeout=5)
    except urllib.error.HTTPError as error:
        res = error
    with res:
        raw = res.read()
        return res.status, json.loads(raw) if "json" in res.headers.get_content_type() else raw


class Peer:
    def __init__(self, port, connection=None, cookie="", path="/live"):
        self.socket = connection or socket.create_connection(("127.0.0.1", port), timeout=4)
        self.stream = self.socket.makefile("rb")
        key = base64.b64encode(os.urandom(16)).decode()
        hello = (f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\n"
                 f"Cookie: {cookie}\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\n\r\n")
        self.socket.sendall(hello.encode())
        assert b" 101 " in self.stream.readline()
        while self.stream.readline() != b"\r\n":
            pass
        assert self.read()["type"] == "ready"

    def read(self):
        # Beast may split a message across frames, particularly over TLS.
        message = bytearray()
        while True:
            flags, length = self.stream.read(2)
            if length == 126:
                length = struct.unpack("!H", self.stream.read(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self.stream.read(8))[0]
            if length > 4 * 1024 * 1024:
                raise ValueError("Unexpectedly large WebSocket test frame")
            if flags & 0x0f not in (0, 1):
                raise ValueError("Expected a text or continuation frame")
            message.extend(self.stream.read(length))
            if flags & 0x80:
                return json.loads(message)

    def send(self, value):
        body = json.dumps(value, separators=(",", ":")).encode()
        assert len(body) <= 65535
        size = bytes([128 | len(body)]) if len(body)<126 else bytes([254])+struct.pack("!H",len(body))
        mask = os.urandom(4)
        self.socket.sendall(bytes([0x81]) + size + mask +
                            bytes(b ^ mask[i % 4] for i, b in enumerate(body)))

    def close(self):
        self.stream.close()
        self.socket.close()


class NativeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def test_existing_sources_and_diagnostics(self):
        for path in (ROOT / "shop").glob("*.rgl"):
            subprocess.run([BIN, "check", path], check=True, capture_output=True)
        args = '[[{"qty":2,"price":3400}]]'
        self.assertEqual(subprocess.check_output([BIN, "run", ROOT / "shop/shop.rgl", "CartPrice.total", args]), b"6800\n")
        bad = self.dir / "bad.rgl"
        bad.write_text("# test\nclass Test\n  method run()\n    return (3 + )\n  end\nend\n")
        proc = subprocess.run([BIN, "check", bad], capture_output=True)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn(b"bad.rgl:4:17:", proc.stderr)

    def test_objects_and_control_flow(self):
        src = self.dir / "rules.rgl"
        src.write_text("""interface Counter
method add(n)
end
class Count implements Counter
method init()
set self.value = 0
end
method add(n)
while n > 0
set self.value = self.value + 1
set n = n - 1
end
return self.value
end
end
class Main
method count()
let obj = new Count()
for each v in [2, 3]
obj.add(v)
end
switch obj.value
case 5
if true then
return obj.value
else
return -1
end
default
return 0
end
end
end
""")
        self.assertEqual(subprocess.check_output([BIN, "run", src, "Main.count"]), b"5\n")

    def test_unknown_access_policy_stops_startup(self):
        app = self.dir / "app.json"
        config = {"actions": {"change": "Example.change"},
                  "actionInfo": {"change": {"access": "administrator"}}}
        app.write_text(json.dumps(config))
        proc = subprocess.run([BIN, "serve", app, "--data", self.dir, "--port", "0"],
                              capture_output=True, timeout=5)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn(b"Unknown action access rule", proc.stderr)

    def test_public_manifest_requires_sandbox(self):
        proc = subprocess.run([BIN, "serve", EXAMPLE / "app.json", "--data", self.dir,
                               "--host", "0.0.0.0", "--port", "0"],
                              capture_output=True, timeout=5)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn(b"--sandbox", proc.stderr)

    def test_two_clients_http_and_restart(self):
        manifest = EXAMPLE / "app.json"
        with serving(manifest, self.dir) as port:
            status, html = req(port, "/de")
            self.assertEqual(status, 200)
            self.assertIn(b"<h2>Ripple</h2>", html)
            self.assertIn(b"The collection", req(port, "/en")[1])
            self.assertEqual(req(port, "/img/arc.webp")[1][8:12], b"WEBP")
            msg = {"name": "quote", "input": {"id": "ripple", "qty": 2}}
            self.assertEqual(req(port, "/api/action", msg), (200, {"result": 6800}))
            self.assertEqual(req(port, "/api/action", {"name":"quote","input":{"id":"ripple","qty":100}})[0], 400)
            change = {"name":"price","input":{"id":"ripple","price":4100}}
            self.assertEqual(req(port,"/api/action",change)[0],403)
            peers = [Peer(port), Peer(port)]
            try:
                self.assertEqual(req(port, "/api/action", change, True)[0],200)
                for peer in peers:
                    self.assertEqual(peer.read()["value"], {"product":"ripple"})
                peers[0].send({**msg, "type":"action", "seq":1})
                self.assertEqual(peers[0].read()["result"],8200)
            finally:
                for peer in peers:
                    peer.close()
        with serving(manifest,self.dir) as port:
            self.assertEqual(req(port, "/api/action", msg)[1]["result"],8200)

    def test_persistent_job_archives_catalog(self):
        with serving(EXAMPLE / "app.json",self.dir) as port:
            msg = {"name":"export","input":{"key":"once"}}
            self.assertEqual(req(port,"/api/action",msg)[0],403)
            job = req(port,"/api/action",msg,True)[1]["result"]
            self.assertEqual(req(port,"/api/action",msg,True)[1]["result"], job)
            for _ in range(50):
                result = req(port,"/api/action",{"name":"job","input":{"id":job}},True)[1]["result"]
                if result["state"] in ("done","failed"):
                    break
                time.sleep(.1)
            self.assertEqual(result["state"],"done",result)
            status, downloaded = req(port,"/exports/"+job,admin=True)
            self.assertEqual(status,200)
            self.assertEqual(downloaded,(self.dir/"files"/result["result"]["path"]).read_bytes())
            with zipfile.ZipFile(self.dir/"files"/result["result"]["path"]) as archive:
                products = json.loads(archive.read("exports/"+job+"/products.json"))
                self.assertTrue(any(p["id"]=="ripple" for p in products))

    def test_upload_and_private_download(self):
        with serving(EXAMPLE / "app.json",self.dir) as port:
            raw=(ROOT/"public/img/arc.webp").read_bytes()
            body=b'--form123\r\nContent-Disposition: form-data; name="file"; filename="arc.webp"\r\nContent-Type: image/webp\r\n\r\n'+raw+b'\r\n--form123--\r\n'
            request=urllib.request.Request(f"http://127.0.0.1:{port}/uploads",data=body,headers={"Content-Type":"multipart/form-data; boundary=form123","Authorization":"Bearer "+TOKEN})
            with urllib.request.urlopen(request) as response:
                stored=json.load(response)
            self.assertEqual((self.dir/"files"/stored).read_bytes(),raw)
            self.assertEqual(req(port,"/exports/demo")[0],403)
            self.assertEqual(req(port,"/exports/demo",admin=True)[0],404)

    def test_manifest_actions_share_http_websocket_and_mcp(self):
        with serving(EXAMPLE / "app.json",self.dir) as port:
            args={"id":"ripple","qty":2}
            status,result=req(port,"/api/v1/actions/quote",args)
            self.assertEqual((status,result["value"]),(200,6800))
            self.assertEqual(req(port,"/api/v1/actions/price",{})[0],403)
            self.assertTrue(any(d["name"]=="quote" for d in req(port,"/api/v1/actions")[1]["actions"]))
            msg={"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"quote","arguments":args}}
            request=urllib.request.Request(f"http://127.0.0.1:{port}/mcp",data=json.dumps(msg).encode(),headers={"Content-Type":"application/json","Accept":"application/json, text/event-stream"})
            with urllib.request.urlopen(request) as resp:self.assertEqual(json.load(resp)["result"]["structuredContent"]["value"],6800)
            peer=Peer(port)
            try:
                peer.send({"type":"action","seq":1,"name":"quote","input":args})
                self.assertEqual(peer.read()["result"],6800)
            finally:peer.close()

    def test_tools(self):
        class Provider(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass
            def do_GET(self):
                self.send_response(200); self.end_headers(); self.wfile.write(b'{"price":34}')
            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                self.send_response(200); self.end_headers()
                self.wfile.write(b'<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><Value>34</Value></s:Body></s:Envelope>')
        provider = ThreadingHTTPServer(("127.0.0.1",0), Provider)
        threading.Thread(target=provider.serve_forever,daemon=True).start()
        self.addCleanup(provider.server_close); self.addCleanup(provider.shutdown)
        (self.dir/"tools.rgl").write_text("""class Tools
method test(req)
let value = api.get("demo","price")
file.write("export/price.json", json.stringify(value))
api.download("demo","price","export/api.json")
shell.wget("demo","price","export/wget.json")
let archive = zip.create("items.zip", ["export/"])
let image = image.resize("original.webp","preview.png",24,24)
let xml = soap.call("demo","soap","urn:studio","Price",data.pair("sku","A&B"))
return [value.price, archive.entries, image.width, shell.run("words","one two"), json.parse(shell.curl("demo","price")).price, xml]
end
end
""")
        config = {"sources":["tools.rgl"],"routes":{"GET /":"Tools.test"},"services":{"demo":{
            "base":f"http://127.0.0.1:{provider.server_port}/","methods":["GET","POST"]}},
            "shellProfiles":{"words":{"program":"/usr/bin/wc","args":["-w"]}}}
        manifest = self.dir/"app.json";manifest.write_text(json.dumps(config))
        (self.dir/"files").mkdir(); (self.dir/"files/original.webp").write_bytes((ROOT/"public/img/arc.webp").read_bytes())
        with serving(manifest,self.dir) as port:
            status, out = req(port,"/")
            self.assertEqual(status,200,out)
            self.assertEqual(out[:3],[34,4,24]);self.assertEqual(out[3].strip(),"2");self.assertEqual(out[4],34)
            self.assertIn("<Value>34</Value>",out[5])
            self.assertEqual((self.dir/"files/preview.png").read_bytes()[:8],b"\x89PNG\r\n\x1a\n")

    def test_lsp(self):
        messages = [{"id":1,"method":"initialize","params":{}},
                    {"method":"textDocument/didOpen","params":{"textDocument":{"uri":"file:///bad.rgl","text":"class @\nend\n"}}},
                    {"id":2,"method":"shutdown"},{"method":"exit"}]
        frames=b""
        for m in messages:
            raw=json.dumps({**m,"jsonrpc":"2.0"}).encode()
            frames+=f"Content-Length: {len(raw)}\r\n\r\n".encode()+raw
        output=subprocess.check_output([BIN,"lsp"],input=frames)
        self.assertIn(b"publishDiagnostics",output);self.assertIn(b'"character":6',output)


if __name__ == "__main__":
    unittest.main(verbosity=2)
