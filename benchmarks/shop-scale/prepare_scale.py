"""Generate new, local QA datasets. Reads a built WebAssembler checkout, writes only the new output directory."""
import concurrent.futures
import os
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

def main(repo,dest):
    repo=repo.resolve()
    dest=dest.resolve()
    dest.mkdir(mode=0o700,parents=False,exist_ok=False)
    tools=dest/'tools'
    tools.mkdir(mode=0o700)
    public=Path(__file__).resolve().parent
    os.umask(0o077)
    for filename in ['hashes.cpp','seed.cpp']:
        shutil.copy2(public/filename,tools/filename)
        subprocess.run([sys.executable,str(public/'build_helper.py'),str(repo),str(tools/filename)],check=True)
    datasets={'small':(6,2),'catalog_control':(6,2000),'fixture':(250,2000)}
    secret=secrets.token_urlsafe(32)
    for name in datasets:
        path=dest/name
        path.mkdir(mode=0o700)
        (path/'fixture.secret').write_text(secret)
    hashes=dest/'fixture'/'verifiers'
    def create_verifiers():
        subprocess.run([str(tools/'hashes'),str(dest/'fixture'/'fixture.secret'),str(hashes)],check=True)
    with concurrent.futures.ThreadPoolExecutor(1) as pool:
        future=pool.submit(create_verifiers)
        for name,(products,buyers) in datasets.items():
            subprocess.run([str(tools/'seed'),str(repo/'shop'/'app.json'),str(dest/name),str(products),str(buyers)],check=True)
        future.result()
    for name in datasets:
        subprocess.run([sys.executable,str(public/'bind_hashes.py'),str(hashes),str(dest/name)],check=True)
    print("Fixture prepared in",dest)
if __name__=='__main__':
    if len(sys.argv)!=3:raise SystemExit('Usage: python3 prepare_scale.py REPO NEW_OUTPUT_DIRECTORY')
    main(Path(sys.argv[1]),Path(sys.argv[2]))
