"""Public catalog pagination, search, product detail and session-scoped basket from a 250-product fixture."""
import json
import re
import sqlite3
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlencode
from scale_fixture import load_native,signed,snapshot
from measure_scale import STATE

def run(repo,fixture):
    Server,Client=load_native(repo)
    with sqlite3.connect(f"file:{fixture/'state'/'rgl.sqlite'}?mode=ro",uri=True) as db:
        products=[json.loads(r[0]) for r in db.execute("select data from records where collection='products'")];allids={p['id'] for p in products}
    with tempfile.TemporaryDirectory() as work:
        server=Server(snapshot(fixture,work),tls=True)
        try:
            a=Client(server);b=Client(server)
            def get(user,path):
                code,body,h=user.request(path)
                assert code==200 and 'no-store' in h.get('Cache-Control',''),(path,code)
                return json.loads(STATE.search(body)[1])['state']
            assert len(get(a,'/de')['products'])==6
            assert not get(a,'/de/hilfe')['products']
            seen=[]; prices=[]
            for n in range(1,12):
                state=get(a,'/de/kollektion?'+urlencode({'page':n,'sort':'high'}))
                meta=state['listing'];assert meta['total']==250 and meta['page']==n and meta['pages']==11 and meta['pageSize']==24
                assert len(state['products'])==(24 if n<11 else 10)
                seen.extend(p['id'] for p in state['products']); prices.extend(p['price'] for p in state['products'])
            assert len(set(seen))==len(seen)==250 and set(seen)==allids and prices==sorted(prices,reverse=True)
            selected=max(products,key=lambda p:p['rank'])
            for path,search_path in [('/de/objekt/','/de/suche?'),('/en/object/','/en/search?')]:
                model=get(a,search_path+urlencode({'q':'Edition 250'}));assert [x['id'] for x in model['products']]==[selected['id']]
                detail=get(a,path+selected['id'])
                assert next(x for x in detail['products'] if x['id']==selected['id'])['price']==selected['price']
            code,val=a.action('cart',{'id':selected['id'],'qty':2})
            assert code==200 and val=={selected['id']:2}
            state=get(a,'/de/warenkorb');assert {x['id'] for x in state['products']}=={selected['id']}
            assert get(b,'/de/warenkorb')['cart']=={}
            return dict(unique_ids=250,catalog_pages=11,page_size=24,final_page_count=10,home_features=6,info_products=0,bilingual_last_product_found=True,isolated_basket_verified=True)
        finally:server.close()
if __name__=='__main__':print(json.dumps(run(Path(sys.argv[1]),Path(sys.argv[2]))))
