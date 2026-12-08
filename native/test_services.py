import base64
import email
import email.header
import json
import os
import socket
import socketserver
import sqlite3
import ssl
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path
from test_actions import CREDS, order
from test_storefront import BIN, ROOT, Client, Server

class Services(unittest.TestCase):
    def test_pdf_smtp_and_private_settings(self):
        with tempfile.TemporaryDirectory() as directory:
            tmp=Path(directory); mail=[]
            tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            subprocess.run(["openssl","req","-x509","-newkey","ec","-pkeyopt","ec_paramgen_curve:prime256v1","-nodes","-days","1","-subj","/CN=localhost","-addext","subjectAltName=DNS:localhost,IP:127.0.0.1","-keyout",tmp/"tls.key","-out",tmp/"ca.pem"],capture_output=True,check=True)
            tls.load_cert_chain(tmp/"ca.pem",tmp/"tls.key")
            class SMTP(socketserver.StreamRequestHandler):
                def handle(self):
                    self.wfile.write(b"220 localhost test\r\n")
                    for line in self.rfile:
                        command=line.split(None,1)[0].upper()
                        if command==b"EHLO":self.wfile.write(b"250 localhost\r\n")
                        elif command==b"DATA":
                            self.wfile.write(b"354 send message\r\n");body=b""
                            for fragment in self.rfile:
                                if fragment==b".\r\n":break
                                body+=fragment
                            mail.append(email.message_from_bytes(body));self.wfile.write(b"250 received\r\n")
                        elif command==b"QUIT":self.wfile.write(b"221 bye\r\n");return
                        else:self.wfile.write(b"250 OK\r\n")
            with socketserver.TCPServer(("127.0.0.1",0),SMTP) as smtp:
                smtp.socket=tls.wrap_socket(smtp.socket,server_side=True);threading.Thread(target=smtp.serve_forever,daemon=True).start()
                cfg=tmp/"settings.json";subprocess.run([BIN,"config","init",cfg],check=True)
                d=json.loads(cfg.read_text());self.assertEqual(cfg.stat().st_mode&0o777,0o600)
                d.update(invoice={"issuer":"Studio Example","address":"Sample 3","taxId":""},smtp={"url":"smtps://localhost:"+str(smtp.server_address[1]),"from":"studio@example.test","caFile":str(tmp/"ca.pem"),"recipients":{"office":"office@example.test"}})
                cfg.write_text(json.dumps(d));server=Server(tmp,extra_env={"RGL_CONFIG":str(cfg)})
                try:
                    c=Client(server);api=lambda n,p:c.request("/api/v1/actions/"+n,p)
                    self.assertEqual(api("account.register",CREDS)[0],200);self.assertEqual(api("basket.set",{"id":"ripple","qty":2})[0],200)
                    id=api("order.place",order())[1]["value"]["id"];link=api("invoice.get",{"id":id})[1]["value"]["url"]
                    status,pdf,_=c.request(link);self.assertEqual(status,200);self.assertTrue(pdf.startswith(b"%PDF-"))
                    text=subprocess.run(["pdftotext","-","-"],input=pdf,capture_output=True,check=True).stdout.decode()
                    self.assertIn("Studio Example",text);self.assertIn("68,00 EUR",text)
                    self.assertEqual(Client(server).request(link)[0],401)
                    self.assertEqual(api("invoice.email",{"id":id})[0],403)
                    # Signing up sends the confirmation link from the outbox; nothing else goes out yet.
                    for _ in range(80):
                        if mail:break
                        time.sleep(.1)
                    self.assertEqual(len(mail),1);welcome=mail.pop()
                    self.assertIn("confirm",str(email.header.make_header(email.header.decode_header(welcome["Subject"]))))
                    self.assertIn("/en/verify-email#",welcome.get_payload(decode=True).decode() if not welcome.is_multipart() else
                                  next(p.get_payload(decode=True).decode() for p in welcome.walk() if p.get_content_type()=="text/plain"))
                    self.assertEqual(mail,[])
                    subprocess.run([BIN,"confirm-mailbox",server.manifest,"--data",server.data,CREDS["email"]],
                                   env=server.env,check=True)
                    status,job,_=api("invoice.email",{"id":id});self.assertEqual(status,200)
                    self.assertEqual(api("invoice.email",{"id":id})[1]["value"],job["value"])
                    self.assertEqual(api("task.get",{"id":job["value"]})[0],200)
                    self.assertEqual(Client(server).request("/api/v1/actions/task.get",{"id":job["value"]})[0],403)
                    for _ in range(80):
                        if mail:break
                        time.sleep(.1)
                    self.assertEqual(len(mail),1);self.assertIn(CREDS["email"],mail[0]["To"])
                    self.assertTrue(any(part.get_content_type()=="application/pdf" and part.get_payload(decode=True).startswith(b"%PDF-") for part in mail[0].walk()))
                    custom=tmp/"custom";custom.mkdir()
                    (custom/"documents.rgl").write_text('class Docs\n  method pdf(input)\n    return pdf.invoice("reports/test.pdf",input)\n  end\n  method send(input)\n    return mail.send(input.alias,"Native test","Test body")\n  end\nend\n')
                    manifest=custom/"app.json"
                    manifest.write_text(json.dumps({"sources":["documents.rgl"],"routes":{},"actions":{"pdf":"Docs.pdf","send":"Docs.send"}}))
                    second=Server(custom,manifest=manifest,extra_env={"RGL_CONFIG":str(cfg)})
                    try:
                        client=Client(second)
                        invoice=dict(number="INV-1",date="2026-01-01",name="Private Test",order="A-1",street="Test 1",postal="12345",city="Berlin",country="DE",items=[dict(name="Arc",qty=2,price=3400)])
                        self.assertEqual(client.request("/api/v1/actions/pdf",invoice)[0],200)
                        self.assertTrue((second.data/"files/reports/test.pdf").read_bytes().startswith(b"%PDF-"))
                        self.assertEqual(client.request("/api/v1/actions/send",{"alias":"missing"})[0],403)
                        self.assertEqual(client.request("/api/v1/actions/send",{"alias":"office"})[0],200)
                        self.assertEqual(len(mail),2);self.assertIn("office@example.test",mail[1]["To"])
                    finally:second.close()
                finally:server.close();smtp.shutdown()

    def test_private_audio_and_video_recordings(self):
        with tempfile.TemporaryDirectory() as directory:
            tmp=Path(directory);server=Server(tmp)
            try:
                c=Client(server);api=lambda n,p:c.request("/api/v1/actions/"+n,p)
                self.assertEqual(api("recording.start",{"kind":"audio"})[0],401)
                api("account.register",CREDS)
                # Expired drafts belong to the customer who created them.
                with sqlite3.connect(server.data/"rgl.sqlite") as db:
                    db.execute("INSERT INTO recordings(id,owner,kind,state,created) VALUES('fixture','u:other','audio','open',0)")
                audio=subprocess.run(["ffmpeg","-loglevel","error","-stream_loop","2","-i",ROOT/"public/demo/chime.ogg","-c:a","libopus","-f","webm","pipe:1"],capture_output=True,check=True).stdout
                for kind,raw in [("audio",audio),("video",(ROOT/"public/demo/studio.webm").read_bytes())]:
                    id=api("recording.start",{"kind":kind})[1]["value"]["id"]
                    for i in range(0,len(raw),8192):
                        chunk=dict(id=id,seq=i//8192,data=base64.b64encode(raw[i:i+8192]).decode())
                        self.assertEqual(api("recording.append",chunk)[0],200);self.assertEqual(api("recording.append",chunk)[0],200)
                    finish=api("recording.finish",dict(id=id,count=(len(raw)+8191)//8192))
                    self.assertEqual(finish[0],200,finish[1]);link=finish[1]["value"]["url"]
                    self.assertEqual(Client(server).request(link)[0],401);status,encoded,_=c.request(link);self.assertEqual(status,200)
                    probe = {"Range":"bytes=7-97"}
                    partial, segment, headers = c.request(link, headers=probe)
                    self.assertEqual((partial, segment, headers["Content-Range"]), (206, encoded[7:98], f"bytes 7-97/{len(encoded)}"))
                    if kind == "audio":
                        boundary = 48 * 1024
                        self.assertGreater(len(encoded), boundary + 10)
                        code, segment, _ = c.request(link, headers={"Range":f"bytes={boundary-7}-{boundary+9}"})
                        self.assertEqual((code,segment), (206,encoded[boundary-7:boundary+10]))
                    self.assertEqual(Client(server).request(link, headers=probe)[0],401)
                    self.assertEqual(c.request(link, method="HEAD")[1],b"")
                    p=tmp/("clip."+("mp4" if kind=="video" else "mp3"));p.write_bytes(encoded)
                    codecs=subprocess.run(["ffprobe","-v","error","-show_entries","stream=codec_name","-of","csv=p=0",p],capture_output=True,check=True).stdout
                    self.assertIn(b"h264" if kind=="video" else b"mp3",codecs)
                    self.assertEqual(api("recording.delete",{"id":id})[0],200);self.assertEqual(c.request(link)[0],404)
                with sqlite3.connect(server.data/"rgl.sqlite") as db:
                    self.assertEqual(db.execute("SELECT state FROM recordings WHERE id='fixture'").fetchone(),("open",))
            finally:server.close()

if __name__=="__main__":unittest.main(verbosity=2)
