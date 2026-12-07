"""Build the scale fixture helpers against a built native checkout."""
import os
import shlex
import subprocess
import sys
from pathlib import Path
src=Path(sys.argv[1]).resolve(); source=Path(sys.argv[2]).resolve()
objects=sorted(p for p in (src/'build/native').glob('*.o') if p.name!='main.o')
if not objects: raise SystemExit('Build the native release with make first.')
flags=shlex.split(os.environ.get('RGL_BENCH_CPPFLAGS',''))
links=shlex.split(os.environ.get('RGL_BENCH_LIBS','-lsqlite3 -larchive -lcurl -lxml2 -lssl -lcrypto -largon2 -lcairo -lfido2 -lz -lbrotlienc -pthread'))
subprocess.run([os.environ.get('CXX','c++'),'-O2','-std=c++20','-pthread','-I'+str(src/'native'),*flags,
 str(source),*map(str,objects),*links,'-o',str(source.with_suffix(''))],check=True)
