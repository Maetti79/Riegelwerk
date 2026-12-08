"""Black-box tests against the native Storefront process and its on-disk database."""
import concurrent.futures
import contextlib
import http.cookiejar
import http.client
import json
import os
from pathlib import Path
import socket
import sqlite3
import ssl
import subprocess
import tempfile
import time
import unittest
import urllib.error
import urllib.request
import uuid
import zipfile
import io
from tests import Peer

ROOT=Path(__file__).resolve().parents[1]
BIN=ROOT/"build/rgl"
SHOP=ROOT/"shop/app.json"


class Server:
    def __init__(self, path, tls=False, manifest=SHOP, extra_env=None, passkeys=False):
        self.root=path
        self.keys=path/"keys"
        self.data=path/"state"
        self.manifest=manifest
        self.env={**os.environ,"RGL_KEY_DIR":str(self.keys),"PATH":str(path/"empty-path")}
        self.env.update(extra_env or {})
        port=0
        if passkeys:
            with socket.socket() as probe:
                probe.bind(("127.0.0.1",0));port=probe.getsockname()[1]
            self.env["RGL_PUBLIC_ORIGIN"]="https://localhost:"+str(port)
        self.tls=tls
        if not self.keys.exists():
            subprocess.run([BIN,"keys","init",self.keys],check=True,capture_output=True)
        args=[BIN,"serve",manifest,"--data",self.data,"--port",str(port)]
        if tls:
            self.cert=path/"cert.pem"
            if not self.cert.exists():
                subprocess.run(["openssl","req","-x509","-newkey","ec","-pkeyopt","ec_paramgen_curve:prime256v1",
                                "-nodes","-days","1","-subj","/CN=localhost","-addext","subjectAltName=DNS:localhost,IP:127.0.0.1",
                                "-keyout",path/"server.key","-out",self.cert],capture_output=True,check=True)
            args+=["--tls-cert",self.cert,"--tls-key",path/"server.key"]
        self.process=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=self.env,text=True)
        line=self.process.stdout.readline()
        if not line.startswith("Listening on "):
            raise AssertionError(self.process.stderr.read())
        self.port=int(line.strip().rsplit(":",1)[1])
        self.origin=("https" if tls else "http")+("://localhost:" if passkeys else "://127.0.0.1:")+str(self.port)

    def close(self):
        if self.process.poll() is None:
            self.process.terminate()
        self.process.communicate(timeout=6)
        # In CI, show the server's private error log so a failure can be diagnosed.
        log = self.data / "error.log"
        if os.environ.get("RGL_TEST_LOGS") and log.exists() and log.stat().st_size:
            print("--- server error.log", self.root, flush=True)
            print(log.read_text(errors="replace")[-4000:], flush=True)

    def grant(self,email):
        subprocess.run([BIN,"grant-admin",self.manifest,"--data",self.data,email],env=self.env,check=True,capture_output=True)


class Client:
    def __init__(self,server):
        self.server=server;self.jar=http.cookiejar.CookieJar()
        ctx=ssl.create_default_context(cafile=str(server.cert)) if server.tls else ssl.create_default_context()
        self.op=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar),urllib.request.HTTPSHandler(context=ctx))

    def request(self,path,body=None,*,headers=None,method=None):
        data=None if body is None else json.dumps(body).encode()
        request=urllib.request.Request(self.server.origin+path,data=data,headers={"Content-Type":"application/json", **(headers or {})},method=method)
        try:
            response=self.op.open(request,timeout=8)
        except urllib.error.HTTPError as error:
            response=error
        with response:
            raw=response.read()
            return response.status,json.loads(raw) if response.headers.get_content_type()=="application/json" else raw,response.headers

    def action(self,name,value=None):
        status,body,_=self.request("/api/action",{"name":name,"input":value})
        if status!=200:
            return status,body.get("error")
        return status,body["result"]["value"]


class StorefrontTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.path=Path(temp.name);self.addCleanup(temp.cleanup)

    def start(self,tls=False):
        server=Server(self.path,tls);self.addCleanup(server.close);return server

    def test_upgrade_uses_existing_store_and_customer_session(self):
        old = self.start()
        customer = Client(old)
        self.assertEqual(customer.request("/api/auth/signup", {
            "name": "Returning Customer", "email": "return@example.test",
            "password": "existing-password-731",
        })[0], 200)
        self.assertEqual(customer.action("cart", {"id": "ripple", "qty": 2})[0], 200)
        token = next(iter(customer.jar)).value
        old.close()

        current = old.data / "rgl.sqlite"
        legacy = old.data / "wa.sqlite"
        with sqlite3.connect(current) as db:
            design = {**json.loads((ROOT / "shop/design.json").read_text()),
                      "brand": "WebAssembler", "logo": "/uploads/existing.svg"}
            db.execute("INSERT OR REPLACE INTO records VALUES('settings','design',?)",
                       (json.dumps(design),))
            db.commit()
            db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        db.close()
        current.rename(legacy)
        resumed = self.start()
        visitor = Client(resumed)
        status, response, _ = visitor.request("/api/action", {"name": "state", "input": {}},
                                              headers={"Cookie": "wa_session=" + token})
        state = response["result"]["value"]
        self.assertEqual(status, 200)
        self.assertTrue(state["identity"]["signed"])
        self.assertEqual(state["cart"], {"ripple": 2})
        self.assertEqual(state["design"]["brand"], json.loads((ROOT / "shop/design.json").read_text())["brand"])
        self.assertEqual(state["design"]["logo"], "/uploads/existing.svg")
        self.assertFalse(current.exists())

    def test_public_product_images_are_normalized(self):
        import base64
        import shutil
        convert = shutil.which("magick") or shutil.which("convert")
        self.assertTrue(convert)
        cfg = self.path / "product-images.json"
        cfg.write_text(json.dumps({"appSecret":"ab"*32,"imageNormalization":{"format":"webp","maxEdge":32,"quality":82}}))
        cfg.chmod(0o600)
        server = Server(self.path, extra_env={"RGL_CONFIG":str(cfg)})
        self.addCleanup(server.close)
        client = Client(server)
        email = "images@example.test"
        self.assertEqual(client.request("/api/auth/signup",{"name":"Shop Editor","email":email,"password":"media-example-731!"})[0],200)
        server.grant(email)
        def upload(image):
            return client.request("/api/v1/actions/media.upload",{"data":base64.b64encode(image).decode()})
        for fmt in ("png","jpeg","webp"):
            image = subprocess.check_output([convert,"-size","64x32","xc:#cc2433","-set","comment","Private camera annotation",fmt+":-"])
            if fmt == "png": self.assertIn(b"Private camera annotation",image)
            status, result, _ = upload(image)
            self.assertEqual(status,200,result)
            self.assertRegex(result["value"],r"^/media/[a-f0-9]{32}\.webp$")
            status, stored, _ = client.request(result["value"])
            self.assertEqual(status,200)
            self.assertEqual(stored[8:12],b"WEBP")
            self.assertNotIn(b"Private camera annotation",stored)
            info = subprocess.check_output([convert,"webp:-","-format","%wx%h","info:"],input=stored)
            self.assertEqual(info,b"32x16")
            rgba = subprocess.check_output([convert,"webp:-","-depth","8","rgba:-"],input=stored)
            self.assertLess(abs(rgba[0]-204),12)
        with sqlite3.connect(server.data/"rgl.sqlite") as db:
            count = db.execute("SELECT COUNT(*) FROM published_media").fetchone()
            self.assertEqual(upload(image[:16])[0],422)
            self.assertEqual(count,db.execute("SELECT COUNT(*) FROM published_media").fetchone())
        self.assertEqual(len(list((server.data/"files"/"uploads").iterdir())),3)

    def test_native_order_account_admin_persistence_and_ciphertext(self):
        server=self.start();buyer=Client(server);visitor=Client(server)
        for path in ["/de","/en","/en/collection","/de/kategorien","/en/category/light","/en/search?q=arc","/en/object/ripple","/en/cart","/en/checkout","/en/register","/en/login","/en/faq","/en/imprint","/en/terms","/en/privacy"]:
            self.assertEqual(buyer.request(path)[0],200,path)
        self.assertEqual(visitor.action("admin")[0],403)
        self.assertEqual(buyer.action("cart",{"id":"ripple","qty":2})[0],200)
        guest_cookie=next(iter(buyer.jar)).value
        credentials={"email":"owner-ci@example.test","password":"Native-password-731","name":"Secret Profile Alpha"}
        self.assertEqual(buyer.request("/api/auth/signup",credentials)[0],200)
        original_hash=next(iter(buyer.jar)).value
        self.assertNotEqual(original_hash,guest_cookie)
        self.assertEqual(buyer.action("state")[1]["cart"],{"ripple":2})
        form={"name":"Secret Buyer Bravo","email":"receipt-ci@example.test","street":"Secret Shipping Street 41","postal":"41836","city":"Teststadt","country":"DE","terms":True,"key":str(uuid.uuid4()),"total":1}
        def checkout(_):
            conn=http.client.HTTPConnection("127.0.0.1",server.port)
            try:
                conn.request("POST","/api/action",json.dumps({"name":"checkout","input":form}),{"Content-Type":"application/json","Cookie":"rgl_session="+original_hash})
                response=conn.getresponse();return response.status,json.load(response)
            finally:conn.close()
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            result=list(pool.map(checkout,range(4)))
        self.assertEqual([x[0] for x in result],[200]*4)
        ids={x[1]["result"]["value"]["id"] for x in result};self.assertEqual(len(ids),1);receipt=ids.pop()
        state=buyer.action("state")[1];self.assertEqual(state["orders"][0]["total"],6800);self.assertEqual(state["cart"],{})
        self.assertEqual(visitor.request("/en/order/"+receipt)[0],404)
        self.assertEqual(buyer.request("/en/order/"+receipt)[0],200)
        server.grant(credentials["email"])
        self.assertEqual(buyer.request("/de/gestaltung")[0],200)
        new_design={**state["design"],"brand":"Edition Studio","radius":12}
        self.assertEqual(buyer.action("design",new_design),(200,True))
        self.assertEqual(buyer.action("orderStatus",{"id":receipt,"status":"prepared"}),(200,True))
        p=state["products"][0];self.assertEqual(buyer.action("product",{**p,"price":3200}),(200,True))
        # Public UI files are reusable across sessions. Prices and the saved design are current per request.
        status, page, hdrs = visitor.request("/de")
        self.assertEqual(status, 200)
        self.assertIn("no-store", hdrs["Cache-Control"])
        live_state = json.loads(page.split(b'id="initial-state">',1)[1].split(b"</script>",1)[0])["state"]
        self.assertEqual(live_state["design"]["brand"], "Edition Studio")
        self.assertEqual(next(row["price"] for row in live_state["products"] if row["id"] == p["id"]), 3200)
        self.assertEqual(live_state["orders"], [])
        job=buyer.action("exportCatalog",{"key":"catalog-test"})[1]
        for _ in range(50):
            if buyer.action("jobStatus",{"id":job})[1]["state"]=="done":break
            time.sleep(.1)
        status,z,_=buyer.request("/api/exports/"+job);self.assertEqual(status,200)
        with zipfile.ZipFile(io.BytesIO(z)) as archive:
            self.assertTrue(any("products.json" in name for name in archive.namelist()))
        self.assertEqual(visitor.request("/api/exports/"+job)[0],403)
        files=list(server.data.glob("rgl.sqlite*"))
        for file in files:
            raw=file.read_bytes()
            for field in [credentials["email"],credentials["password"],credentials["name"],form["name"],form["street"],form["email"],original_hash]:
                self.assertNotIn(field.encode(),raw,file.name)
        with sqlite3.connect(server.data/"rgl.sqlite") as db:
            phc,contact=db.execute("select password_hash,contact from customer_accounts").fetchone()
            self.assertTrue(phc.startswith("$argon2id$v=19$m=65536,t=3,p=4$"))
            self.assertIn("kem",json.loads(contact));self.assertNotIn("Secret",contact)
        self.assertEqual(buyer.request("/api/auth/logout",{})[0],200)
        self.assertFalse(buyer.action("state")[1]["identity"]["signed"])
        self.assertEqual(buyer.request("/api/auth/login",{**credentials,"password":"wrong-password"})[0],401)
        server.close()
        subprocess.run([BIN,"keys","rotate",server.keys],check=True,capture_output=True)
        server=self.start();buyer=Client(server);buyer.request("/de")
        self.assertEqual(buyer.request("/api/auth/login",credentials)[0],200)
        state=buyer.action("state")[1];self.assertEqual(state["design"]["radius"],12)
        self.assertEqual(state["orders"][0]["status"],"prepared");self.assertEqual(state["orders"][0]["street"],form["street"])
        self.assertTrue(state["identity"]["admin"])

    def test_shared_slots_and_media_ranges(self):
        with tempfile.TemporaryDirectory() as directory:
            server = Server(Path(directory))
            self.addCleanup(server.close)
            c = Client(server)
            c.request("/de")
            uri = "/ui/demo/studio.webm"
            full = c.request(uri)[1]
            ws = Peer(server.port, cookie="rgl_session=" + next(iter(c.jar)).value, path="/socket")
            self.addCleanup(ws.close)
            with contextlib.ExitStack() as held:
                # A browser can preconnect while a live view is subscribed.
                sockets = [held.enter_context(socket.create_connection(("127.0.0.1", server.port), timeout=3))
                           for _ in range(4)]
                self.assertEqual(c.request(uri)[0], 429)
                for sock in sockets:
                    sock.sendall(f"GET {uri} HTTP/1.1\r\nHost: localhost\r\nRange: bytes=0-7\r\n\r\n".encode())
                for sock in sockets:
                    res = http.client.HTTPResponse(sock)
                    res.begin()
                    self.assertEqual((res.status, res.read()), (206, full[:8]))
            for spec, expected in [("1-6",full[1:7]), ("-5",full[-5:]),
                                   (f"{len(full)-3}-",full[-3:]), ("0-999999999999999999999999",full)]:
                status, body, headers = c.request(uri,headers={"Range":"bytes="+spec})
                self.assertEqual((status,body), (206,expected))
                self.assertEqual(headers["Accept-Ranges"], "bytes")
            status, body, h = c.request(uri,headers={"Range":f"bytes={len(full)}-"})
            self.assertEqual((status,body,h["Content-Range"]), (416,b"",f"bytes */{len(full)}"))
            for headers in [{"Range":"bytes=0-1,4-5"},{"Range":"bytes=1-2","If-Range":'"old"'}]:
                self.assertEqual(c.request(uri,headers=headers)[:2], (200,full))
            status, body, h = c.request(uri,method="HEAD",headers={"Range":"bytes=0-1"})
            self.assertEqual((status,body,int(h["Content-Length"])), (200,b"",len(full)))

    def test_scoped_pages_catalog_search_and_private_receipts(self):
        server=self.start()
        buyer,guest=Client(server),Client(server)
        with sqlite3.connect(server.data/"rgl.sqlite") as db:
            template=json.loads(db.execute("SELECT data FROM records WHERE collection='products' AND id='arc'").fetchone()[0])
            for i in range(36):
                product={**template,"id":f"test-{i:02}","name":f"Übungslicht {i:02}","price":1500+i,"rank":10+i}
                db.execute("INSERT INTO records VALUES('products',?,?)",(product["id"],json.dumps(product)))

        def page(client,url,status=200):
            code,body,headers=client.request("/api/page"+url)
            self.assertEqual(code,status,url)
            self.assertIn("no-store",headers["Cache-Control"])
            return body["state"]
        home=page(guest,"/de")
        self.assertEqual((len(home["products"]),home["listing"]["total"]),(6,42))
        self.assertEqual(page(guest,"/de/hilfe")["products"],[])
        products=page(guest,"/de/kollektion?sort=high&page=2")
        self.assertEqual((len(products["products"]),products["listing"]["pages"]),(18,2))
        costs=[p["price"] for p in products["products"]]
        self.assertEqual(costs,sorted(costs,reverse=True))
        found=page(guest,"/de/suche?q=%C3%BCBUNGSlicht%2035")
        self.assertEqual([p["id"] for p in found["products"]],["test-35"])
        self.assertEqual(len(page(guest,"/en/object/test-35")["products"]),4)
        self.assertEqual(page(guest,"/en/categories")["categoryStats"]["light"]["count"],37)
        self.assertEqual(page(guest,"/en/category/missing",404)["products"],[])
        self.assertEqual(len(guest.action("state")[1]["products"]),42)
        self.assertEqual(buyer.request("/de")[0],200)
        credentials={"email":"projected@example.test","password":"Native-password-731","name":"Projected buyer"}
        self.assertEqual(buyer.request("/api/auth/signup",credentials)[0],200)
        self.assertEqual(buyer.action("cart",{"id":"test-35","qty":2})[0],200)
        self.assertEqual([p["id"] for p in page(buyer,"/en/cart")["products"]],["test-35"])
        form={"name":"Test","email":"receipt@example.test","street":"Test Street","postal":"41836","city":"Teststadt","country":"DE","terms":True,"key":str(uuid.uuid4())}
        receipt=buyer.action("checkout",form)[1]["id"]
        public=page(buyer,"/de")
        self.assertEqual((public["profile"],public["identity"]["email"],public["orders"]),(None,"",[]))
        account=page(buyer,"/de/konto")
        self.assertEqual(account["products"],[])
        order=account["orders"][0]
        self.assertEqual(set(order),{"id","status","total","gross","currency","created"})
        self.assertEqual((order["currency"],order["gross"]),("EUR",order["total"]))
        self.assertEqual(page(buyer,"/en/order/"+receipt)["orders"][0]["total"],3070)
        self.assertEqual(page(guest,"/en/order/"+receipt,404)["orders"],[])

    def test_asset_negotiation_validators_and_ranges(self):
        import gzip
        client = Client(self.start(True))
        version = json.loads((ROOT / "shop/assets.json").read_text())["version"]
        path = f"/v/{version}/ui/framework.css"
        status, original, headers = client.request(path)
        self.assertEqual(status, 200)
        self.assertIn("immutable", headers["Cache-Control"])
        self.assertEqual(headers["Vary"], "Accept-Encoding")
        identity = headers["ETag"]
        status, packed, h = client.request(path, headers={"Accept-Encoding": "br;q=0, GZip"})
        self.assertEqual((status, h["Content-Encoding"], gzip.decompress(packed)), (200, "gzip", original))
        self.assertLess(len(packed), len(original))
        self.assertNotEqual(h["ETag"], identity)
        br = client.request(path, headers={"Accept-Encoding": "gzip;q=0.1, br"})[2]
        self.assertEqual(br["Content-Encoding"], "br")
        self.assertNotIn(br["ETag"], [h["ETag"], identity])
        stale = client.request(path, headers={"Accept-Encoding": "gzip", "If-None-Match": identity})
        self.assertEqual(stale[0], 200)
        status, body, same = client.request(path, headers={
            "Accept-Encoding":"gzip", "If-None-Match":'"old,tag", W/' + h["ETag"], "Range":"bytes=0-5"})
        self.assertEqual((status, body, same["ETag"]), (304, b"", h["ETag"]))
        self.assertIsNone(same.get("Content-Length"))
        partial = client.request(path, headers={"Range":"bytes=0-15","If-Range":identity})
        self.assertEqual(partial[:2], (206, original[:16]))
        self.assertEqual(client.request(path, headers={"Range":"bytes=0-15","If-Range":'W/'+identity})[:2], (200,original))
        head = client.request(path, method="HEAD", headers={"Accept-Encoding":"gzip"})
        self.assertEqual((head[1],int(head[2]["Content-Length"])), (b"", len(packed)))
        self.assertEqual(client.request(path, headers={"Accept-Encoding":"*;q=0"})[0], 406)
        self.assertIn("no-cache", client.request("/ui/framework.css")[2]["Cache-Control"])

    def test_shared_bootstrap_and_session_isolation_on_one_tls_socket(self):
        import hashlib
        import re
        server = self.start(True)
        buyer, other = Client(server), Client(server)
        for visitor in [buyer, other]:
            self.assertEqual(visitor.request("/de")[0],200)
        self.assertEqual(buyer.action("cart",{"id":"arc","qty":3})[0],200)
        cookie = "rgl_session=" + next(iter(buyer.jar)).value
        other_cookie = "rgl_session=" + next(iter(other.jar)).value
        ctx = ssl.create_default_context(cafile=str(server.cert))
        with contextlib.closing(http.client.HTTPSConnection("localhost",server.port,context=ctx)) as conn:
            def get(path, token):
                conn.request("GET",path,headers={"Cookie":token,"Accept-Encoding":"gzip, br"})
                res = conn.getresponse()
                return res, res.read()
            res, html = get("/de/warenkorb",cookie)
            sock = conn.sock
            self.assertIsNotNone(sock)
            self.assertEqual(res.status,200)
            self.assertIn("no-store",res.getheader("Cache-Control"))
            self.assertIsNone(res.getheader("Content-Encoding"))
            extract = lambda data: json.loads(re.search(br'id="initial-state">([^<]+)</script>',data)[1])
            buyer_context = extract(html)
            self.assertEqual(buyer_context["state"]["cart"],{"arc":3})
            res, html = get("/de/warenkorb",other_cookie)
            self.assertIs(conn.sock,sock)
            visitor_context = extract(html)
            self.assertEqual(visitor_context["state"]["cart"],{})
            self.assertEqual(visitor_context["uiContext"],buyer_context["uiContext"])
            self.assertNotIn("messages",visitor_context)
            conn.request("GET",visitor_context["uiContext"],headers={"Cookie":cookie})
            res = conn.getresponse()
            bootstrap = res.read()
            self.assertIn(hashlib.sha256(bootstrap).hexdigest(),visitor_context["uiContext"])
            self.assertIn("immutable",res.getheader("Cache-Control"))
            self.assertIsNone(res.getheader("Set-Cookie"))
            self.assertEqual(set(json.loads(bootstrap)),{"messages","views","routes","baseDesign","actionNames"})
            self.assertIs(conn.sock,sock)
            conn.request("GET","/ui/app.js",headers={"Connection":"close"})
            last = conn.getresponse()
            self.assertEqual(last.status,200)
            last.read()
            self.assertTrue(last.will_close)

    def test_public_context_url_changes_when_translation_changes(self):
        import re
        import shutil
        shop = self.path / "shop"
        shutil.copytree(ROOT / "shop",shop)
        def context_url():
            server = Server(self.path,manifest=shop / "app.json")
            try:
                status, html, _ = Client(server).request("/de")
                self.assertEqual(status,200)
                return re.search(br'"uiContext":"([^"]+)"',html)[1].decode()
            finally:
                server.close()
        first = context_url()
        translations = shop / "messages.json"
        messages = json.loads(translations.read_text())
        messages["add"]["de"] = "Zum Testwarenkorb"
        translations.write_text(json.dumps(messages))
        self.assertNotEqual(first,context_url())

    def test_idle_connections_leave_workers_for_another_client(self):
        server = self.start()
        with contextlib.ExitStack() as held:
            # Exceeds the worker pool while staying within each direct IP's limit.
            for index in range(40):
                sock = socket.create_connection(("127.0.0.1", server.port), timeout=3,
                    source_address=(f"127.0.0.{2 + index // 4}",0))
                held.enter_context(sock)
            with contextlib.closing(http.client.HTTPConnection("127.0.0.1", server.port, timeout=3)) as client:
                client.request("GET","/ui/app.js")
                reply = client.getresponse()
                self.assertEqual(reply.status,200)
                self.assertTrue(reply.read())

    def test_salts_key_binding_and_authenticated_decryption(self):
        server=self.start()
        for i in [1,2]:
            c=Client(server);c.request("/de");self.assertEqual(c.request("/api/auth/signup",{"email":f"person{i}@example.test","password":"same-password-value","name":"Private Name "+str(i)})[0],200)
        with sqlite3.connect(server.data/"rgl.sqlite") as db:
            rows=db.execute("select id,contact,password_hash from customer_accounts order by id").fetchall()
            self.assertNotEqual(rows[0][2],rows[1][2])
            self.assertNotEqual(json.loads(rows[0][1])["kem"],json.loads(rows[1][1])["kem"])
            for i in (0,1):db.execute("update customer_accounts set contact=? where id=?",(rows[1-i][1],rows[i][0]))
        self.assertEqual(c.action("state")[0],500)
        server.close()
        subprocess.run([BIN,"keys","init",self.path/"wrong"],check=True,capture_output=True)
        wrong=subprocess.run([BIN,"serve",SHOP,"--data",server.data],env={**server.env,"RGL_KEY_DIR":str(self.path/"wrong")},capture_output=True,timeout=5)
        self.assertNotEqual(wrong.returncode,0)
        missing=subprocess.run([BIN,"serve",SHOP,"--data",server.data],env={k:v for k,v in server.env.items() if k!="RGL_KEY_DIR"},capture_output=True,timeout=5)
        self.assertNotEqual(missing.returncode,0)

    def test_https_hybrid_wss_and_no_downgrade(self):
        server=self.start(True);c=Client(server)
        status,_,headers=c.request("/de")
        self.assertEqual(status,200);self.assertIn("; Secure",headers["Set-Cookie"]);self.assertIn("HttpOnly",headers["Set-Cookie"])
        cookie="rgl_session="+next(iter(c.jar)).value
        ctx=ssl.create_default_context(cafile=str(server.cert))
        with socket.create_connection(("127.0.0.1",server.port)) as raw:
            with ctx.wrap_socket(raw,server_hostname="localhost") as tls:
                self.assertEqual(tls.version(),"TLSv1.3")
                peer=Peer(server.port,connection=tls,cookie=cookie)
                peer.send({"type":"action","seq":7,"name":"state"})
                self.assertEqual(peer.read()["result"]["value"]["identity"]["signed"],False)
                peer.close()
        for opts,success in [(["-tls1_3","-groups","X25519MLKEM768"],True),(["-tls1_3","-groups","X25519"],False),(["-tls1_2"],False)]:
            proc=subprocess.run(["openssl","s_client","-brief","-connect",f"127.0.0.1:{server.port}","-CAfile",str(server.cert),"-verify_return_error","-verify_hostname","localhost",*opts],input=b"",capture_output=True,timeout=6)
            self.assertEqual(proc.returncode==0,success,proc.stderr)
            if success:self.assertIn(b"X25519MLKEM768",proc.stderr)
        only_cert=subprocess.run([BIN,"serve",SHOP,"--tls-cert",server.cert],env=server.env,capture_output=True,timeout=3)
        self.assertNotEqual(only_cert.returncode,0)


if __name__=="__main__":
    unittest.main(verbosity=2)
