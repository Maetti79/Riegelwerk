import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {adminReport} from "../server/admin-reports.mjs";
import {localStorage} from "../scripts/local-store.mjs";

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(),"rgl-report-test-"));
  const env = localStorage(dir);
  t.after(() => { env.dispose(); rmSync(dir,{recursive:true,force:true}); });
  return env.DB;
}

const record = (name, email, total, qty = 1) => ({
  name, email, street:"Street 12", postal:"10115", city:"Berlin", country:"DE",
  total, items:[{id:"cup",name:"Historischer Becher",qty,price:total/qty,privateDebug:"omit"}],
  issuer:{secret:"omit"}, key:"omit"
});
function insertOrder(db, id, owner, created, status, data) {
  return db.prepare("INSERT INTO orders(id,customer,request_key,data,status,created) VALUES(?,?,?,?,?,?)")
    .bind(id, "u:" + owner, id + "-key", JSON.stringify(data), status, created);
}
function profile(db, id, name, email) {
  return db.prepare("INSERT INTO profiles(id,data) VALUES(?,?)").bind("u:"+id,JSON.stringify({name,email}));
}

test("all reporting views use uncapped totals and independent, stable pages", async t => {
  const db = setup(t), fixtures = [], expected = {orders:2000, buyers:2000, revenue:0};
  for (let i=0; i<2000; i++) {
    const id = String(i).padStart(4,"0"), total = 1000+i;
    fixtures.push(insertOrder(db,"FW-"+id,"user-"+id,"2026-01-01T10:00:00.000Z",
      ["new","prepared","complete"][i%3],record("Buyer "+id, id+"@example.test",total)));
    expected.revenue += total;
  }
  await db.batch(fixtures);
  expected.average = Math.round(expected.revenue/2000);
  const a = await adminReport(db,"dashboard",{page:1});
  assert.deepEqual(a.kpis, expected);
  assert.deepEqual(a.trend,[{day:"2026-01-01",orders:2000,revenue:expected.revenue}]);
  assert.deepEqual(a.statuses.map(s=>s.count),[667,667,666]);
  assert.equal(a.orders.count, 2000);
  assert.equal(a.orders.rows.length,20);
  assert.equal(a.orders.rows[0].id,"FW-1999");
  assert.equal(a.interval,"month");
  const b = await adminReport(db,"dashboard",{page:100});
  assert.equal(b.orders.rows.at(-1).id,"FW-0000");
  assert.deepEqual(a.kpis,b.kpis);
  const past = await adminReport(db,"dashboard",{page:101});
  assert.deepEqual(past.orders.rows,[]);
  assert.equal(past.orders.count,2000);
  const users = await adminReport(db,"customers",{page:100});
  assert.equal(users.count,2000);
  assert.equal(users.rows.length,20);
  assert.equal(users.rows.at(-1).id,"user-1999");
});

test("period, status, partial search, directory fallbacks and order snapshots", async t => {
  const db = setup(t);
  await db.batch([
    profile(db,"d","Unbestellt","empty@example.test"),
    profile(db,"a","MÜller","actual@example.test"),
    insertOrder(db,"FW-001","a","2026-01-31T23:59:59.999Z","new",record("Shipping A","legacy@example.test",3600,2)),
    insertOrder(db,"FW-002","a","2026-02-01T00:00:00.000Z","complete",record("Other","new@example.test",2501)),
    insertOrder(db,"FW-003","b","2026-02-28T23:59:59.999Z","prepared",record("B 100%_","b@example.test",4000,2)),
    insertOrder(db,"FW-004","b","2026-03-01T00:00:00.000Z","new",record("Neue Adresse","last@example.test",1250)),
    insertOrder(db,"FW-005","c","2026-02-05T00:00:00.000Z","complete",record("Voss","c@example.test",900))
  ]);
  const run = (action, input) => adminReport(db,action,input);
  const all = await run("dashboard",{});
  assert.deepEqual(all.kpis,{orders:5,revenue:12251,buyers:3,average:2450});
  assert.deepEqual(all.trend.map(x=>[x.day,x.orders]),[["2026-01-01",1],["2026-02-01",3],["2026-03-01",1]]);
  const r = await run("dashboard",{from:"2026-02-01",to:"2026-02-28",status:"complete"});
  assert.equal(r.interval,"day");
  assert.deepEqual(r.kpis,{orders:2,revenue:3401,buyers:2,average:1701});
  assert.deepEqual(r.statuses,[{status:"new",count:0},{status:"prepared",count:0},{status:"complete",count:2}]);
  assert.deepEqual(r.orders.rows.map(x=>x.id),["FW-005","FW-002"]);
  const exact = await run("dashboard",{customerId:"a"});
  assert.equal(exact.orders.count,2);
  assert.equal((await run("dashboard",{q:"müller"})).orders.count,2);
  assert.equal((await run("dashboard",{q:"%_"})).orders.count,1);
  assert.equal((await run("dashboard",{q:"legacy@example."})).orders.count,1);
  assert.equal((await run("dashboard",{q:"FW-004"})).orders.rows[0].customerId,"b");
  assert.equal((await run("dashboard",{q:"not present"})).kpis.average,0);
  const directory = await run("customers",{});
  assert.equal(directory.count,4);
  assert.deepEqual((await run("customers",{q:"last@example"})).rows,[{id:"b",name:"Neue Adresse",email:"last@example.test",orders:2,revenue:5250,revenueByCurrency:{EUR:5250,USD:0}}]);
  assert.equal((await run("customers",{q:"MÜLL"})).rows[0].id,"a");
  assert.equal((await run("customers",{q:"Unbestellt"})).rows[0].orders,0);
  assert.equal((await run("customers",{q:"%_"})).count,0);
  const user = await run("customerDetail",{id:"a"});
  assert.deepEqual(user.recent.map(x=>x.id),["FW-002","FW-001"]);
  assert.equal(user.revenue,6101);
  assert.equal(user.name,"MÜller");
  assert.equal((await run("customerDetail",{id:"d"})).recent.length,0);
  const receipt = await run("orderDetail",{id:"FW-001"});
  assert.deepEqual(receipt,{id:"FW-001",created:"2026-01-31T23:59:59.999Z",status:"new",total:3600,currency:"EUR",
    customerId:"a", name:"Shipping A",email:"legacy@example.test",street:"Street 12",postal:"10115",
    city:"Berlin",country:"DE",items:[{id:"cup",name:"Historischer Becher",qty:2,price:1800}]});
  await db.prepare("UPDATE orders SET status=? WHERE id=?").bind("prepared","FW-001").run();
  assert.equal((await run("orderDetail",{id:"FW-001"})).status,"prepared");
  for (const [action,input] of [
    ["dashboard",{from:"2026-02-30"}],["dashboard",{from:"2026-03-01",to:"2026-02-01"}],
    ["dashboard",{status:"bad"}],["customers",{page:-1}],["customers",{page:1.5}],
    ["customers",{q:"ü".repeat(61)}],["orderDetail",{id:""}],["customerDetail",{id:12}]
  ]) await assert.rejects(run(action,input),{status:400});
  await assert.rejects(run("customerDetail",{id:"absent"}),{status:404});
  await assert.rejects(run("orderDetail",{id:"absent"}),{status:404});
});
