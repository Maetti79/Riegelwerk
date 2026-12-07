import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {localStorage} from "../scripts/local-store.mjs";
import {pageData} from "../server/page-data.mjs";

const data = file => JSON.parse(readFileSync(new URL("../shop/" + file,import.meta.url),"utf8"));
const messages = data("messages.json"), baseDesign = data("design.json"), sample = data("catalog.json")[0];
const guest = {id:"",guest:"guest"}, user = {id:"member",email:"member@example.test"};
function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),"rgl-pages-"));
  const env=localStorage(dir);
  t.after(()=>{env.dispose();rmSync(dir,{recursive:true,force:true});});
  return env.DB;
}
function page(db,name,{id,q={},identity=guest,admin=false,lang="de"}={}) {
  return pageData(db,{identity,admin,baseDesign,messages,route:{name,lang,params:id?{id}:{}},query:q});
}
function insert(db,id,value) {
  return db.prepare("INSERT INTO products(id,data) VALUES(?,?)").bind(id,JSON.stringify({...sample,...value,id}));
}

test("localized public pages project the right fields and paginate the complete catalog",async t=>{
  const db=setup(t), fixtures=[];
  for(let i=0;i<250;i++){
    const id="sku-"+String(i).padStart(3,"0");
    fixtures.push(insert(db,id,{rank:i,price:2000-i,name:i===249?"Übung%_":"Edition "+i,
      kind:{de:"Gerät",en:"Object"},material:{de:"Holz",en:"Wood"},category:i%2?"desk":"light"}));
  }
  fixtures.push(insert(db,"hidden",{active:false}));
  await db.batch(fixtures);
  const home=await page(db,"home",{q:{page:"5"}});
  assert.equal(home.status,200);
  assert.deepEqual(home.state.listing,{total:250,pages:42,page:1,pageSize:6});
  assert.equal(home.state.products.length,6);
  assert.deepEqual(Object.keys(home.state.products[0]).sort(),["active","category","id","image","kind","material","name","price"]);
  assert.deepEqual(Object.keys(home.state.products[0].kind),["de"]);
  const catalog=await page(db,"catalog",{q:{sort:"low",page:"2"},lang:"en"});
  assert.deepEqual(catalog.state.listing,{total:250,pages:11,page:2,pageSize:24});
  assert.equal(catalog.state.products[0].id,"sku-225");
  const last=await page(db,"catalog",{q:{page:"999"}});
  assert.equal(last.state.listing.page,11);
  assert.equal(last.state.products.length,10);
  const localized=await page(db,"search",{q:{q:" licht "}});
  assert.equal(localized.state.listing.total,125);
  assert.ok(localized.state.products.every(p=>p.category==="light"));
  const exact=await page(db,"search",{q:{q:"üBUNG%_"}});
  assert.equal(exact.state.listing.total,1);
  assert.equal(exact.state.products[0].id,"sku-249");
  const category=await page(db,"category",{id:"desk",q:{q:"wood",category:"light"},lang:"en"});
  assert.equal(category.state.listing.total,125);
  const categories=await page(db,"categories");
  assert.deepEqual(categories.state.products,[]);
  assert.equal(categories.state.categoryStats.light.count,125);
  const product=await page(db,"product",{id:"sku-240"});
  assert.equal(product.state.products.length,4);
  assert.equal(product.state.products[0].id,"sku-240");
  assert.equal(product.state.products[0].description.en,sample.description.en);
  assert.equal(product.state.products[1].description,undefined);
  assert.equal((await page(db,"product",{id:"hidden"})).status,404);
  assert.equal((await page(db,"category",{id:"unknown"})).status,404);
  assert.equal((await page(db,"developers")).state.products.length,1);
  assert.equal((await page(db,"faq")).state.products.length,0);
  assert.equal((await page(db,"admin")).status,401);
  assert.equal((await page(db,"admin",{identity:user})).status,403);
  const admin=await page(db,"admin",{identity:user,admin:true});
  assert.equal(admin.status,200);
  assert.deepEqual(admin.state.products,[]);
  assert.equal(admin.state.identity.email,"");
});

test("cart, account history and old receipt lookups are scoped to the visitor",async t=>{
  const db=setup(t), fixtures=[
    insert(db,"arc",{}),insert(db,"hidden",{active:false}),
    db.prepare("INSERT INTO carts(id,data,version,touched) VALUES(?,?,1,unixepoch())").bind("g:guest",'{"arc":2,"hidden":1}'),
    db.prepare("INSERT INTO carts(id,data,version,touched) VALUES(?,?,1,1)").bind("g:expired",'{"arc":99}'),
    db.prepare("INSERT INTO profiles(id,data) VALUES(?,?)").bind("u:member",'{"name":"Private Person","email":"member@example.test"}')
  ];
  for (let i=0;i<60;i++) {
    const id="FW-"+String(i).padStart(3,"0");
    fixtures.push(db.prepare("INSERT INTO orders(id,customer,request_key,data,status,created) VALUES(?,?,?,?,?,?)")
      .bind(id,"u:member",id,JSON.stringify({name:"Private Person",street:"Private Street",items:[],total:345}),"new","2026-01-01T10:00:00Z"));
  }
  await db.batch(fixtures);
  const cart=await page(db,"cart");
  assert.deepEqual(cart.state.cart,{arc:2,hidden:1});
  assert.deepEqual(cart.state.products.map(p=>p.id),["arc"]);
  const expired=await page(db,"cart",{identity:{guest:"expired"}});
  assert.deepEqual(expired.state.cart,{});
  assert.deepEqual(expired.state.products,[]);
  const faq=await page(db,"faq",{identity:user});
  assert.deepEqual(faq.state.orders,[]);
  assert.equal(faq.state.profile,null);
  assert.equal(faq.state.identity.email,"");
  const account=await page(db,"account",{identity:user});
  assert.equal(account.state.profile.name,"Private Person");
  assert.equal(account.state.orders.length,50);
  assert.equal(account.state.orders[0].street,undefined);
  assert.equal(account.state.orders.at(-1).id,"FW-010");
  const old=await page(db,"receipt",{identity:user,id:"FW-000"});
  assert.equal(old.status,200);
  assert.equal(old.state.orders[0].street,"Private Street");
  assert.equal((await page(db,"receipt",{identity:{id:"other"},id:"FW-000"})).status,404);
  assert.equal((await page(db,"receipt",{id:"FW-000"})).status,404);
});

test("accented searches and explicit currency prices work on localized Worker catalog pages",async t=>{
  const db=setup(t);
  await db.batch([
    insert(db,"metal",{name:"Équerre",kind:{de:"Winkel",en:"Square",fr:"Équerre",it:"Squadra",es:"Escuadra"},price:300,usdPrice:991}),
    insert(db,"glass",{name:"Verre",price:500,usdPrice:390}),
    insert(db,"local",{name:"Petit vase",price:200,usdPrice:null})
  ]);
  assert.equal((await page(db,"search",{lang:"fr",q:{q:"équerre"}})).state.products[0].id,"metal");
  const list=await page(db,"catalog",{lang:"fr",q:{currency:"USD",sort:"low"}});
  assert.equal(list.state.currency,"USD");
  assert.deepEqual(list.state.products.map(p=>[p.id,p.usdPrice]),[["glass",390],["metal",991],["local",null]]);
  const alpha=await page(db,"catalog",{lang:"fr",q:{sort:"nameSort"}});
  assert.equal(alpha.state.listing.total,3);
});
