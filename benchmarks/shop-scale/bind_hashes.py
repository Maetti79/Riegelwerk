"""Install individually generated password verifiers in ordinal order in a local test fixture."""
import os
import sqlite3
import sys
from pathlib import Path
src=Path(sys.argv[1]); db=Path(sys.argv[2])/'state'/'rgl.sqlite'
verifiers=src.read_text().splitlines()
with sqlite3.connect(db) as con:
    count=con.execute('select count(*) from customer_accounts').fetchone()[0]
    rows=list(con.execute('select rowid from customer_accounts order by rowid'))
    if len(verifiers)<count or len(set(verifiers[:count]))!=count or not all(v.startswith('$argon2id$v=19$m=65536,t=3,p=4$') for v in verifiers[:count]):
        raise SystemExit('Fixture verifiers are incomplete')
    con.executemany('update customer_accounts set password_hash=? where rowid=?',[(v,r[0]) for v,r in zip(verifiers,rows)])
    con.commit()
    assert con.execute("select count(distinct password_hash) from customer_accounts where password_hash like '$argon2id%'").fetchone()[0]==count
print("Provisioned",count,"unique native Argon2id verifiers")
