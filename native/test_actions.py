"""Exercise the same operations through REST, MCP, WebSocket and stdio."""
import base64
import http.client
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import unittest
import uuid
from test_storefront import BIN, ROOT, SHOP, Client, Server
from tests import Peer

CREDS={"name":"New Customer","email":"new@example.test","password":"unique-private-passphrase!"}
def order():
    return dict(name="New Customer", email="shipping@example.test", street="Street 42", postal="10115",
                city="Berlin", country="DE", terms=True, key=str(uuid.uuid4()))

class ActionTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.path=Path(tmp.name)
        self.addCleanup(tmp.cleanup)
        self.server=Server(self.path)
        self.addCleanup(self.server.close)
        self.client=Client(self.server)
        self.basic="Basic "+base64.b64encode((CREDS["email"]+":"+CREDS["password"]).encode()).decode()

    def api(self,name,args=None):
        return self.client.request("/api/v1/actions/"+name,{} if args is None else args)

    def mcp(self,method,params,cookie="",basic=False,ident=1):
        conn=http.client.HTTPConnection("127.0.0.1",self.server.port)
        headers={"Accept":"application/json, text/event-stream","Content-Type":"application/json"}
        if cookie:headers["Cookie"]=cookie
        if basic:headers["Authorization"]=self.basic
        msg={"jsonrpc":"2.0","method":method,"params":params}
        if ident is not None:msg["id"]=ident
        try:
            conn.request("POST","/mcp",json.dumps(msg),headers)
            res=conn.getresponse();data=res.read();return res.status,json.loads(data) if data else None,res.getheader("Set-Cookie","").split(";")[0]
        finally:conn.close()

    def test_element_context_for_native_actions(self):
        status, reply, headers = self.api("element.list",{"lang":"en"})
        self.assertEqual(status,200)
        self.assertNotIn("Set-Cookie",headers)
        listed = reply["value"]
        admin = Client(self.server)
        self.assertEqual(admin.request("/api/auth/signup",{**CREDS,"email":"inspector@example.test"})[0],200)
        self.server.grant("inspector@example.test")
        translations = json.loads((ROOT/"shop/messages.json").read_text())
        for entry in listed:
            element = entry["id"]
            for lang in ("de","en","fr","it","es"):
                args = {"id":element, "lang":lang, "part":"text"}
                field = self.api("element.inspect",args)[1]["value"]
                self.assertEqual(field,{"id":element, "path":"shop/messages.json","key":field["key"],
                                        "lang":lang, "value":translations[field["key"]][lang]})
                result = self.mcp("tools/call",{"name":"element.inspect","arguments":args})[1]["result"]
                self.assertEqual(result["structuredContent"]["value"],field)
            self.assertEqual(self.api("element.inspect",{"id":element,"lang":"en","part":"logic"})[0],403)
            code = admin.request("/api/v1/actions/element.inspect",{"id":element,"lang":"en","part":"logic"})[1]["value"]
            lines = (ROOT/code["path"]).read_text().splitlines()
            self.assertEqual(code["source"],"\n".join(lines[code["startLine"]-1:code["endLine"]]))
            self.assertEqual(code["source"].splitlines()[-1].strip(),"end")
            if element == "product.add":
                self.assertEqual(code["method"],"Store.add")
        self.assertIn("product.add",[e["id"] for e in listed])
        self.assertEqual(admin.request("/api/v1/actions/element.inspect",{"id":"other","lang":"en","part":"logic"})[0],404)
        guest = self.mcp("tools/call",{"name":"element.inspect","arguments":{"id":"product.add","lang":"en","part":"logic"}})[1]["result"]
        self.assertTrue(guest["isError"])
        self.assertEqual(guest["structuredContent"]["error"],"adminOnly")

    def test_operators_can_publish_element_source(self):
        cfg=self.path/"public-source.json";subprocess.run([BIN,"config","init",cfg],check=True)
        settings=json.loads(cfg.read_text());settings["inspector"]={"publicSource":True};cfg.write_text(json.dumps(settings))
        (self.path/"public").mkdir()
        server=Server(self.path/"public",extra_env={"RGL_CONFIG":str(cfg)})
        self.addCleanup(server.close)
        status,reply,_=Client(server).request("/api/v1/actions/element.inspect",{"id":"product.add","lang":"en","part":"logic"})
        self.assertEqual(status,200)
        self.assertEqual(reply["value"]["method"],"Store.add")
        self.assertEqual(self.api("element.inspect",{"id":"product.add","lang":"nl","part":"text"})[0],400)

    def test_only_failed_passwords_count_against_an_account(self):
        owner=Client(self.server)
        self.assertEqual(owner.request("/api/auth/signup",CREDS)[0],200)
        # Successful sign-ins never lock the owner out.
        for _ in range(25):
            self.assertEqual(Client(self.server).request("/api/auth/login",CREDS)[0],200)
        guesser=Client(self.server)
        wrong={**CREDS,"password":"wrong-password-guess"}
        for _ in range(10):
            self.assertEqual(guesser.request("/api/auth/login",wrong)[0],401)
        self.assertEqual(guesser.request("/api/auth/login",wrong)[0],429)
        self.assertEqual(guesser.request("/api/auth/login",CREDS)[0],429)
        # Other accounts stay available from the same source.
        other={**CREDS,"email":"other@example.test"}
        self.assertEqual(Client(self.server).request("/api/auth/signup",other)[0],200)
        self.assertEqual(Client(self.server).request("/api/auth/login",other)[0],200)

    def test_json_budget_for_cli_values(self):
        # A small boundary fixture exercises the shared decoder used at ingress.
        with tempfile.TemporaryDirectory() as directory:
            source=Path(directory)/"bounds.rgl"
            source.write_text("class Bounds\n  method read(value)\n    return true\n  end\nend\n")
            for depth, success in ((48,True),(49,False)):
                value=None
                for _ in range(depth): value=[value]
                result=subprocess.run([BIN,"run",source,"Bounds.read",json.dumps(value)],capture_output=True)
                self.assertEqual(result.returncode == 0,success)

    def test_public_read_and_guest_data_lifecycle(self):
        self.assertEqual(self.api("products.list")[0],200)
        with sqlite3.connect(self.server.data/"rgl.sqlite") as db:
            self.assertEqual(db.execute("SELECT count(*) FROM customer_sessions").fetchone()[0],0)
            self.assertEqual(self.api("basket.add",{"id":"arc","qty":1,"key":str(uuid.uuid4())})[0],200)
            db.execute("UPDATE customer_sessions SET expires=0 WHERE owner GLOB 'g:*'")
            db.commit()
            self.server.close()
            self.server=Server(self.path)
            self.addCleanup(self.server.close)
            for table in ("customer_sessions","basket","basket_requests","shop_events"):
                self.assertEqual(db.execute("SELECT count(*) FROM "+table).fetchone()[0],0,table)

    def test_api_guest_register_login_and_events(self):
        listing=self.client.request("/api/v1/actions")[1]["actions"]
        self.assertEqual(next(x for x in listing if x["name"]=="order.place")["access"],"customer")
        self.assertTrue(self.api("products.list")[1]["value"])
        add={"id":"ripple","qty":2,"key":str(uuid.uuid4())}
        self.assertEqual(self.api("basket.add",add)[1]["value"],{"ripple":2})
        self.assertEqual(self.api("basket.add",add)[1]["value"],{"ripple":2})
        status,body,_=self.api("order.place",order())
        self.assertEqual(status,401);self.assertEqual(body["next"],["account.login","account.register"])
        self.assertEqual(self.api("account.register",CREDS)[0],200)
        self.assertEqual(self.api("basket.get")[1]["value"],{"ripple":2})
        form=order();receipt=self.api("order.place",form)[1]["value"]
        self.assertEqual(self.api("order.place",form)[1]["value"],receipt)
        events=self.api("events.list")[1]["value"]
        self.assertEqual([e["name"] for e in events["events"]],["basket.updated","account.registered","order.placed"])
        self.assertEqual(self.api("events.list",{"after":events["cursor"]})[1]["value"]["events"],[])
        self.assertEqual(self.api("account.logout")[0],200)
        self.assertEqual(self.api("events.list")[1]["value"]["events"],[])
        self.assertEqual(self.api("account.login",{"email":CREDS["email"],"password":CREDS["password"]})[0],200)
        self.assertTrue(self.api("shop.state")[1]["value"]["orders"])

    def test_mcp_signup_checkout_and_api_interop(self):
        p={"clientInfo":{"name":"native-test","version":"1"},"capabilities":{},"protocolVersion":"2025-11-25"}
        self.assertEqual(self.mcp("initialize",p)[1]["result"]["protocolVersion"],p["protocolVersion"])
        self.assertEqual(self.mcp("notifications/initialized",{},ident=None)[0],202)
        tools=self.mcp("tools/list",{})[1]["result"]["tools"]
        self.assertEqual(next(t for t in tools if t["name"]=="account.register")["inputSchema"]["required"],["name"])
        def call(name,args,cookie="",basic=False):
            _,rpc,new=self.mcp("tools/call",{"name":name,"arguments":args},cookie,basic)
            return rpc["result"],new
        _,guest=call("products.list",{})
        self.assertTrue(guest)
        self.assertFalse(call("basket.add",{"id":"arc","qty":1,"key":str(uuid.uuid4())},guest)[0]["isError"])
        denied=call("order.place",order(),guest)[0]["structuredContent"]
        self.assertEqual(denied["status"],401)
        self.assertEqual(call("admin.overview",{},guest)[0]["structuredContent"]["status"],403)
        ok,signed=call("account.register",{"name":CREDS["name"]},guest,True)
        self.assertFalse(ok["isError"]);self.assertNotEqual(signed,guest)
        self.assertEqual(call("basket.get",{},signed)[0]["structuredContent"]["value"],{"arc":1})
        conn=http.client.HTTPConnection("127.0.0.1",self.server.port)
        conn.request("POST","/api/v1/actions/order.place",json.dumps(order()),{"Content-Type":"application/json","Cookie":signed})
        res=conn.getresponse();self.assertEqual(res.status,200);self.assertIn("id",json.load(res)["value"]);conn.close()
        self.assertFalse(call("account.logout",{},signed)[0]["isError"])
        self.assertFalse(call("account.login",{},basic=True)[0]["isError"])

    def test_stdio_client_and_websocket_gate(self):
        env={**os.environ,"RGL_MCP_EMAIL":CREDS["email"],"RGL_MCP_PASSWORD":CREDS["password"]}
        def tool(i,name,args):return {"jsonrpc":"2.0","id":i,"method":"tools/call","params":{"name":name,"arguments":args}}
        msgs=[{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"capabilities":{},"clientInfo":{"name":"stdio","version":"1"},"protocolVersion":"2025-11-25"}},
              tool(1,"basket.add",{"id":"ripple","qty":1,"key":str(uuid.uuid4())}),tool(2,"account.register",{"name":"Local client"}),tool(3,"basket.get",{}),
              tool(4,"account.logout",{}),tool(5,"account.login",{}),tool(6,"order.place",order())]
        res=subprocess.run([BIN,"mcp",self.server.origin],input="".join(json.dumps(m)+"\n" for m in msgs),capture_output=True,env=env,text=True,timeout=15,check=True)
        replies=[json.loads(line)["result"] for line in res.stdout.splitlines()]
        self.assertEqual(len(replies),len(msgs));self.assertTrue(all(not r.get("isError") for r in replies))
        self.assertEqual(replies[3]["structuredContent"]["value"],{"ripple":1})
        self.assertNotIn(CREDS["password"],res.stdout+res.stderr)
        self.client.request("/de");cookie="rgl_session="+next(iter(self.client.jar)).value
        peer=Peer(self.server.port,cookie=cookie)
        try:
            peer.send({"type":"action","seq":5,"name":"order.place","input":order()})
            err=peer.read();self.assertEqual(err["status"],401);self.assertIn("reference",err)
        finally:peer.close()

    def test_only_declared_files_and_private_log(self):
        version=json.loads((ROOT/"shop/assets.json").read_text())["version"]
        status,html,headers=self.client.request("/de")
        self.assertIn(f"/v/{version}/ui/app.js?v={version}".encode(),html)
        self.assertIn("no-store",headers["Cache-Control"])
        for path in ["/ui/app.js","/ui/components.js","/framework/client.js"]:
            code,source,asset_headers=self.client.request(f"/v/{version}"+path)
            self.assertEqual(code,200);self.assertIn("immutable",asset_headers["Cache-Control"])
        self.assertEqual(self.client.request(f"/v/{version}/shop/app.json")[0],404)
        self.assertEqual(self.client.request("/ui/app.js")[0],200)
        self.assertEqual(self.client.request("/img/arc.webp")[0],200)
        for path in ["/ui/notes.txt","/ui/operations.json","/uploads/rgl.sqlite","/error.log","/framework/parser.mjs","/shop/app.json","/img/"]:
            self.assertEqual(self.client.request(path)[0],404,path)
        code,err,_=self.api("account.login",{"email":CREDS["email"],"password":CREDS["password"]})
        self.assertEqual(code,401)
        log=self.server.data/"error.log"
        self.assertEqual(log.stat().st_mode & 0o777,0o600)
        lines=[json.loads(l) for l in log.read_text().splitlines()]
        self.assertIn(err["reference"],[r["reference"] for r in lines])
        self.assertNotIn(CREDS["password"],log.read_text());self.assertNotIn(CREDS["email"],log.read_text())
        self.assertEqual(set(lines[-1]),{"time","channel","reference","status","code"})

if __name__=="__main__":
    unittest.main(verbosity=2)
