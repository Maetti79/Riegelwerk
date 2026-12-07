"""Benchmark only self-generated, isolated local shops, validating routes and sessions."""
import argparse
import concurrent.futures
import contextlib
import gzip
import hashlib
import http.client
import json
import math
import os
import re
import sqlite3
import ssl
import statistics
import tempfile
import threading
import time
import uuid
from pathlib import Path
from scale_fixture import load_native, signed, snapshot

ROOT=Path(__file__).parent
PAGES={'home':'/de','product':'/de/objekt/arc','faq':'/de/hilfe','account':'/de/konto','admin':'/de/verwaltung'}
STATE=re.compile(rb'id="initial-state">([^<]+)</script>')

def cookie(visitor):
    return 'rgl_session='+next(iter(visitor.jar)).value

def pct(series,p):
    return sorted(series)[max(0,math.ceil(p*len(series))-1)]

def totals(database):
    with sqlite3.connect(database) as db:
        return dict(zip(('products','buyers','orders','customers_with_orders','invoice_numbers','salted_hashes'),db.execute(
            """select (select count(*) from records where collection='products' and json_extract(data,'$.active')=1),
            (select count(*) from customer_accounts),count(*),count(distinct owner),(select count(*) from invoice_numbers),
            (select count(distinct password_hash) from customer_accounts where password_hash like '$argon2id$v=19$m=65536,t=3,p=4$%') from purchases""").fetchone()))

def probe_pages(s,Client,counts):
    people={'guest':Client(s),'buyer':signed(s,Client,2),'admin':signed(s,Client,1)}
    assert people['guest'].request('/de')[0]==200
    ctx=ssl.create_default_context(cafile=str(s.cert))
    ctx.minimum_version=ssl.TLSVersion.TLSv1_3
    rows={}
    with contextlib.ExitStack() as cleanup:
        ports={name:cleanup.enter_context(contextlib.closing(http.client.HTTPSConnection('127.0.0.1',s.port,context=ctx,timeout=12))) for name in people}
        for step in range(13):
            for name,persona in [('home','guest'),('product','guest'),('faq','guest'),('account','buyer'),('admin','admin')]:
                c=ports[persona]; h={'Cookie':cookie(people[persona]),'Accept-Encoding':'br, gzip'}
                before=time.perf_counter_ns()
                c.request('GET',PAGES[name],headers=h)
                res=c.getresponse(); body=res.read()
                ms=(time.perf_counter_ns()-before)/1e6
                assert res.status==200 and 'no-store' in res.getheader('Cache-Control','')
                assert not res.getheader('Content-Encoding')
                value=json.loads(STATE.search(body)[1])
                assert value['route']['name']==name, (name,value['route']['name'])
                assert value['state']['identity']['signed']==(persona!='guest')
                if name=='account': assert len(value['state']['orders'])==1
                if persona=='guest': assert not value['state'].get('orders')
                count=len(value['state'].get('products',[]))
                if step:
                    row=rows.setdefault(name,dict(ms=[],body_bytes=len(body),embedded_products=count))
                    assert row['body_bytes']==len(body) and row['embedded_products']==count
                    row['ms'].append(ms)
    return {key:{'body_bytes':r['body_bytes'],'embedded_products':r['embedded_products'],'median_ms':round(statistics.median(r['ms']),3),'p95_ms':round(pct(r['ms'],.95),3)} for key,r in rows.items()}

def checkout(s,Client,counts):
    qa=[signed(s,Client,i) for i in [2,3,4,5]]
    answers=[]
    def visit(entry):
        i,buyer=entry; results=[]
        for n in range(25):
            assert buyer.action('cart',{'id':'ripple','qty':i+1})==(200,{'ripple':i+1})
            form={'name':f'Scale Check {i+1}','email':f'checkout{i+1}@shop.example.test','street':'Testweg 7','postal':'41836','city':'Teststadt','country':'DE','terms':True,'key':str(uuid.uuid4())}
            start=time.perf_counter_ns()
            code,data=buyer.action('checkout',form)
            t=(time.perf_counter_ns()-start)/1e6
            assert code==200
            assert buyer.action('checkout',form)==(code,data)
            results.append((data['id'],t))
        code,v=buyer.action('state')
        ids={row['id'] for row in v['orders']}
        assert code==200 and len(ids)==26 and {p[0] for p in results}<=ids and not v['cart']
        return results
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        for records in pool.map(visit,enumerate(qa)): answers.extend(records)
    assert len({key for key,ms in answers})==100
    c=totals(s.data/'rgl.sqlite')
    assert c['orders']==counts['orders']+100 and c['invoice_numbers']==counts['invoice_numbers']+100
    return {'distinct_orders_created':100,'idempotent_retries':100,'concurrent_buyers':4,'buyers_after':c['buyers'],'orders_after':c['orders'],'invoice_numbers_after':c['invoice_numbers'],'checkout_median_ms':round(statistics.median(ms for _,ms in answers),3),'checkout_p95_ms':round(pct([ms for _,ms in answers],.95),3)}

def mobile(s):
    import base64
    import subprocess
    from playwright.sync_api import sync_playwright
    pem=subprocess.check_output(['openssl','x509','-in',s.cert,'-pubkey','-noout'])
    der=subprocess.check_output(['openssl','pkey','-pubin','-outform','DER'],input=pem)
    pin=base64.b64encode(hashlib.sha256(der).digest()).decode()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BIN','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--ignore-certificate-errors-spki-list='+pin])
        ctx=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True)
        page=ctx.new_page()
        page.add_init_script('new PerformanceObserver(l=>{for(const e of l.getEntries())window.lastLCP=e.startTime}).observe({type:"largest-contentful-paint",buffered:true})')
        cdp=ctx.new_cdp_session(page); cdp.send('Network.enable')
        cdp.send('Network.emulateNetworkConditions',{'offline':False,'latency':40,'downloadThroughput':1_250_000,'uploadThroughput':250_000})
        out={}
        for phase in ('cold','repeat'):
            page.goto(s.origin+'/de');page.locator('.bag [data-bind]').wait_for()
            page.wait_for_load_state('networkidle');assert page.locator('.bag [data-bind]').inner_text()=='0'
            out[phase]=page.evaluate('''() => {
               const rows=[...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")].filter(e => e.name.startsWith(location.origin+"/"));
               if(rows.some(e=>![200,304].includes(e.responseStatus))) throw Error("Incomplete navigation");
               return {transfer_bytes:rows.reduce((n,e)=>n+e.transferSize,0),requests:rows.filter(e=>e.transferSize>0).length,
                 lcp_ms:window.lastLCP,html_body_bytes:rows[0].encodedBodySize,
                 hero:new URL(document.querySelector(".hero-photo img").currentSrc).pathname}
            }''')
            page.goto('about:blank')
        browser.close()
        return out

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('repo',type=Path);p.add_argument('--fixture-root',default=ROOT,type=Path);p.add_argument('--output',type=Path,required=True)
    p.add_argument('--datasets',nargs='+',default=['small','fixture','catalog_control','catalog_control','fixture','small','fixture','small','catalog_control'])
    p.add_argument('--mobile',action='store_true');p.add_argument('--checkout',action='store_true')
    args=p.parse_args()
    Server,Client=load_native(args.repo)
    from bench_http import run
    r=[]
    for name in args.datasets:
        dataset=args.fixture_root/name
        with tempfile.TemporaryDirectory() as work:
            s=Server(snapshot(dataset,work),tls=True)
            try:
                counts=totals(s.data/'rgl.sqlite')
                assert counts['buyers']==counts['orders']==counts['customers_with_orders']==counts['invoice_numbers']==counts['salted_hashes']
                row={'dataset':name,'counts':counts,'pages':probe_pages(s,Client,counts),'mixed_read':run(s,1000,16)}
                if args.mobile and name!='catalog_control': row['mobile']=mobile(s)
                if args.checkout and name=='fixture' and not any('checkout' in x for x in r): row['checkout']=checkout(s,Client,counts)
                r.append(row); args.output.write_text(json.dumps(r,indent=2)+'\n')
                print(name,counts['products'],counts['buyers'],row['mixed_read']['requests_per_second'],'reads/s',flush=True)
            finally: s.close()
