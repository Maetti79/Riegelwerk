"""Extra 10,000 mixed HTTPS reads, 32 clients, same local fixture and binary."""
import json
import sys
import tempfile
from pathlib import Path
from scale_fixture import load_native,snapshot
Server,Client=load_native(sys.argv[1])
from bench_http import run
root=Path(sys.argv[2])
with tempfile.TemporaryDirectory() as work:
    server=Server(snapshot(root,work),tls=True)
    try: print(json.dumps(run(server,10000,32)))
    finally: server.close()
