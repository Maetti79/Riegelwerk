"""Verify the synthetic fixture counts, ownership and absence of raw fixture contact markers."""
import json
import sqlite3
import sys
from pathlib import Path
src=Path(sys.argv[1]); db_path=src/'state'/'rgl.sqlite'
expected=json.loads((src/'expected.json').read_text())
with sqlite3.connect(f"file:{db_path}?mode=ro",uri=True) as db:
    products=db.execute("""select count(*) from records where collection='products' and json_extract(data,'$.active')=1""").fetchone()[0]
    accounts,hashes,lookups,admins=db.execute("""select count(*),count(distinct password_hash),count(distinct email_index),sum(admin) from customer_accounts where password_hash like '$argon2id$v=19$m=65536,t=3,p=4$%' and json_type(contact,'$.kem') is not null""").fetchone()
    orders,owners,period,first,last=db.execute("""select count(*),count(distinct owner),count(distinct substr(created,1,10)),min(created),max(created) from purchases where json_type(detail,'$.kem') is not null""").fetchone()
    bad=db.execute("""select count(*) from purchases p left join customer_accounts a on p.owner='u:'||a.id where a.id is null""").fetchone()[0]
    invoices=db.execute('select count(*) from invoice_numbers n join purchases p on p.id=n.purchase').fetchone()[0]
    statuses=dict(db.execute('select status,count(*) from purchases group by status'))
    ok=db.execute('pragma integrity_check').fetchall()==[('ok',)]
raw=db_path.read_bytes()
assert not any(s in raw for s in (b'buyer0001@shop.example.test',b'buyer2000@shop.example.test',b'Beispielweg '))
assert products==expected['products'] and accounts==hashes==lookups==orders==owners==invoices==expected['buyers']
assert admins==1 and not bad and ok
assert statuses=={k:v['orders'] for k,v in expected['status'].items()}
print(json.dumps(dict(products=products,buyers=accounts,individually_salted_hashes=hashes,encrypted_orders=orders,
    distinct_owners=owners,invoice_numbers=invoices,status=statuses,days=period,first_utc=first,last_utc=last,
    total_cents=sum(v['cents'] for v in expected['status'].values()),sqlite_integrity_ok=ok,source_db_bytes=db_path.stat().st_size),indent=2))
