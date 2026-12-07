"""Use only with local, self-generated scale fixtures. Never prints fixture credentials."""
import os
import shutil
import sqlite3
import sys
from pathlib import Path
from fixture_auth import login_data

def load_native(root):
    sys.path.insert(0,str(Path(root).resolve()/"native"))
    from test_storefront import Server,Client
    return Server,Client

def snapshot(source,target):
    source, target=Path(source),Path(target)
    target.mkdir(mode=0o700,parents=True,exist_ok=True)
    (target/'state').mkdir(mode=0o700)
    shutil.copytree(source/'keys',target/'keys')
    shutil.copy2(source/'fixture.secret',target/'fixture.secret')
    for cert in ['cert.pem','server.key']:
        if (source/cert).is_file(): shutil.copy2(source/cert,target/cert)
    with sqlite3.connect(f"file:{source/'state'/'rgl.sqlite'}?mode=ro",uri=True) as src, sqlite3.connect(target/'state'/'rgl.sqlite') as dst:
        src.backup(dst)
    return target

def signed(server,Client,number=1,keys=None):
    buyer=Client(server)
    assert buyer.request('/de')[0]==200
    status, _, _=buyer.request('/api/auth/login',login_data(number,keys or server.root))
    assert status==200, f"Disposable account login returned {status}"
    return buyer
