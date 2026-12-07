"""Start the release archive on its own with an empty program search path."""
import json
import os
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp)
    with tarfile.open(sys.argv[1]) as pack:
        assert not any("node_modules" in n or n.endswith((".pem",".key",".sqlite")) for n in pack.getnames())
        pack.extractall(root,filter="data")
    exe=root/"build/wa"
    env={**os.environ,"PATH":str(root/"empty"),"WA_KEY_DIR":str(root/"keys")}
    subprocess.run([exe,"keys","init",root/"keys"],check=True,env=env,capture_output=True)
    child=subprocess.Popen([exe,"serve",root/"shop/app.json","--port","0","--data",root/"data"],env=env,stdout=subprocess.PIPE,text=True,cwd=root)
    try:
        origin="http://127.0.0.1:"+child.stdout.readline().strip().rsplit(":",1)[1]
        assert b"WebAssembler" in urllib.request.urlopen(origin+"/en").read()
        for path in ["/en/components","/ui/project-mark.svg","/ui/webassembler.css","/ui/webassembler.js","/ui/components.js","/ui/qr.js","/ui/demo/studio.webm"]:
            assert urllib.request.urlopen(origin+path).status==200
        request=urllib.request.Request(origin+"/api/v1/actions/account.register",data=json.dumps({"name":"Package Test","email":"package@example.test","password":"release-test-only"}).encode(),headers={"Content-Type":"application/json"})
        assert json.load(urllib.request.urlopen(request))["value"]["signed"]
    finally:
        child.terminate();child.wait(timeout=5)
print("Packaged native storefront registered a customer without Node or npm.")
