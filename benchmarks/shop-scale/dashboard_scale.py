"""Check the real administrator action responses against independently calculated native fixture totals."""
import argparse
import contextlib
import hashlib
import http.client
import json
import math
import ssl
import statistics
import tempfile
import time
from pathlib import Path
from scale_fixture import load_native,signed,snapshot
from measure_scale import pct

def run(repo,source,binary=None):
    Server,Client=load_native(repo)
    import test_storefront
    if binary: test_storefront.BIN=binary
    truth=json.loads((source/'expected.json').read_text())
    days=sorted(truth['byDay'])
    outcomes={}
    with tempfile.TemporaryDirectory() as work:
        server=Server(snapshot(source,work),tls=True)
        try:
            admin=signed(server,Client,1)
            buyer=signed(server,Client,2)
            guest=Client(server)
            assert guest.request('/de')[0]==200
            session='rgl_session='+next(iter(admin.jar)).value
            ctx=ssl.create_default_context(cafile=str(server.cert))
            ctx.minimum_version=ssl.TLSVersion.TLSv1_3
            with contextlib.closing(http.client.HTTPSConnection('127.0.0.1',server.port,context=ctx,timeout=30)) as conn:
                # Allocate TLS before reading any report, so the first measurement has a cold application report cache.
                conn.request('GET','/api/revision',headers={'Cookie':session});resp=conn.getresponse();resp.read();assert resp.status==200
                def call(action,params,repetitions=1):
                    durations=[];sizes=[]
                    for _ in range(repetitions):
                        before=time.perf_counter_ns()
                        conn.request('POST','/api/v1/actions/'+action,json.dumps(params),{'Content-Type':'application/json','Cookie':session})
                        response=conn.getresponse();body=response.read();durations.append((time.perf_counter_ns()-before)/1e6)
                        assert response.status==200,(action,response.status,body[:180])
                        assert 'private' in response.getheader('Cache-Control','') and 'no-store' in response.getheader('Cache-Control','')
                        parsed=json.loads(body)['value'];sizes.append(len(body))
                    return parsed,dict(reads=repetitions,body_bytes=max(sizes),median_ms=round(statistics.median(durations),3),p95_ms=round(pct(durations,.95),3))
                def verify(v,selected,status=None):
                    states={s:{'orders':0,'cents':0} for s in ['new','prepared','complete']}
                    for day in selected:
                        for k,sub in truth['byDay'][day].items():
                            if status and status!=k:continue
                            for field in states[k]:states[k][field]+=sub[field]
                    count=sum(item['orders'] for item in states.values())
                    total=sum(item['cents'] for item in states.values())
                    assert v['kpis']==dict(orders=count,buyers=count,revenue=total,average=(total+count//2)//count if count else 0),(v['kpis'],count,total)
                    assert {x['status']:x['count'] for x in v['statuses']}=={s:t['orders'] for s,t in states.items()}
                    assert sum(row['orders'] for row in v['trend'])==count and sum(row['revenue'] for row in v['trend'])==total
                    assert v['orders']['count']==count and len(v['orders']['rows'])<=20
                full={'from':days[0],'to':days[-1]}
                dashboard, outcomes['cold_full_dashboard']=call('admin.dashboard',full)
                verify(dashboard,days)
                assert dashboard['interval']=='day' and len(dashboard['trend'])==len(days)
                for point in dashboard['trend']:
                    day=truth['byDay'][point['day']]
                    assert point['orders']==sum(r['orders'] for r in day.values()) and point['revenue']==sum(r['cents'] for r in day.values())
                model,outcomes['warm_full_dashboard']=call('admin.dashboard',full,20); verify(model,days)
                filt={'from':days[-7],'to':days[-1],'status':'prepared'}
                model,outcomes['seven_days_prepared']=call('admin.dashboard',filt,20);verify(model,days[-7:],'prepared')
                outcomes['seven_days_prepared_expected']=model['kpis']
                model,outcomes['monthly']=call('admin.dashboard',{},4);verify(model,days);assert model['interval']=='month'
                first=dashboard['orders']['rows']
                tail,outcomes['last_order_page']=call('admin.dashboard',{**full,'page':100})
                verify(tail,days);assert len(tail['orders']['rows'])==20 and not({r['id'] for r in first}&{r['id'] for r in tail['orders']['rows']})
                cold_customers,outcomes['first_full_customer_search']=call('admin.customers',{'q':'BUYER2000@SHOP.EXAMPLE.TEST'})
                assert cold_customers['count']==1
                nobody,_=call('admin.dashboard',{**full,'q':'no-such-fixture-person'})
                assert nobody['kpis']['orders']==0 and not nobody['orders']['rows']
                customers,outcomes['customer_page']=call('admin.customers',{},12)
                assert customers['count']==truth['buyers'] and len(customers['rows'])==20
                matches,outcomes['customer_search']=call('admin.customers',{'q':'BUYER2000@SHOP.EXAMPLE.TEST'},20)
                assert matches['count']==1 and matches['rows'][0]['email']=='buyer2000@shop.example.test'
                named,_=call('admin.customers',{'q':'KRÜGER'})
                assert named['count']==248 and all('Krüger' in person['name'] for person in named['rows'])
                user=matches['rows'][0]
                report,outcomes['orders_of_customer']=call('admin.dashboard',{'customerId':user['id']},8)
                assert report['kpis']['orders']==report['kpis']['buyers']==1 and report['kpis']['revenue']==user['revenue']
                report_by_email,_=call('admin.dashboard',{'q':user['email']})
                assert report_by_email['orders']['rows']==report['orders']['rows']
                order_id=report['orders']['rows'][0]['id']
                detail,outcomes['order_detail']=call('admin.order',{'id':order_id},20)
                assert detail['customerId']==user['id'] and detail['email']==user['email'] and detail['name']==user['name']
                assert detail['total']==user['revenue']==sum(i['price']*i['qty'] for i in detail['items'])
                assert detail['street'].startswith('Beispielweg ') and detail['city']=='Teststadt'
                person,outcomes['customer_detail']=call('admin.customer',{'id':user['id']},20)
                assert person['orders']==1 and person['recent'][0]['id']==order_id
                products,outcomes['products_last_page']=call('admin.products',{'page':13},8)
                assert products['count']==250 and len(products['rows'])==10
                for role in [guest,buyer]:
                    for name,args in [('admin.dashboard',{}),('admin.customers',{'q':'BUYER2000'}),('admin.customer',{'id':user['id']}),('admin.order',{'id':order_id}),('admin.products',{})]:
                        code,body,h=role.request('/api/v1/actions/'+name,args)
                        assert code==403 and 'value' not in body and ('no-store' in h.get('Cache-Control',''))
                # A normal admin status edit should affect the same filtered dashboard immediately.
                old=detail['status'];target='new' if old!='new' else 'complete'
                updated,_=call('order.status',dict(id=order_id,status=target))
                changed,_=call('admin.order',dict(id=order_id));assert changed['status']==target
                new_only,_=call('admin.dashboard',{'customerId':user['id'],'status':target});assert new_only['kpis']['orders']==1
                old_only,_=call('admin.dashboard',{'customerId':user['id'],'status':old});assert old_only['kpis']['orders']==0
                # Catalog edits must not retroactively alter the historical order or its billed total.
                sku=detail['items'][0]['id']
                listed,_=call('admin.products',{'q':sku})
                product=next(p for p in listed['rows'] if p['id']==sku)
                modified={**product,'price':product['price']+1250}
                call('product.save',modified)
                historical,_=call('admin.order',dict(id=order_id))
                assert historical['items']==detail['items'] and historical['total']==detail['total']
                code,state=buyer.action('state')
                assert code==200
                code,pdf,_=buyer.request('/api/invoices/'+state['orders'][0]['id']+'.pdf')
                assert code==200 and pdf.startswith(b'%PDF')
                outcomes['customer_invoice_pdf_verified']=True
                outcomes['immutable_order_snapshot_verified']=True
                outcomes['status_refresh_verified']=True
                outcomes['denied_requests_verified']=10
                outcomes['totals']=dashboard['kpis']
                outcomes['build_sha256']=hashlib.sha256(test_storefront.BIN.read_bytes()).hexdigest()
        finally:server.close()
    return outcomes

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('repo',type=Path);p.add_argument('source',type=Path)
    p.add_argument('--binary',type=Path);p.add_argument('--output',type=Path,required=True)
    args=p.parse_args()
    args.output.write_text(json.dumps(run(args.repo,args.source,args.binary),indent=2)+'\n')
    print('Verified all native dashboard, customer, order and role checks.')
