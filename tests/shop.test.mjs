import { allowDevRequest } from "../scripts/dev-origin.mjs";
import {decode as decodeWebP} from "@stacksjs/ts-webp";
import {encode as encodePNG} from "fast-png";
import jpeg from "jpeg-js";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { localStorage } from "../scripts/local-store.mjs";
import { serveRequest, localLive, upgradeLive, attachLive } from "../server/entry.mjs";
const origin = "https://shop.test",
  admin = {authorization: "Bearer fixture-owner"},
  other = {authorization: "Bearer fixture-customer"};
function workerFetch(req, env) {
  const identities = {
    "Bearer fixture-owner": {id:"owner", email:"admin@example.test"},
    "Bearer fixture-customer": {id:"customer", email:"customer@example.test"}
  };
  return serveRequest(req, env, undefined, identities[req.headers.get("authorization")]);
}
function setup(t) {
  const dir = mkdtempSync(tmpdir() + "/riegelwerk-test-");
  const env = localStorage(dir);
  env.SHOP_ADMIN_EMAIL = "admin@example.test";
  t.after(() => {
    env.dispose();
    rmSync(dir, {
      recursive: true,
      force: true
    });
  });
  return env;
}
const act = async (env, name, input, headers = {}) => {
  const response = await workerFetch(new Request(origin + "/api/action", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers
    },
    body: JSON.stringify({
      name,
      input
    })
  }), env);
  return {
    status: response.status,
    ...(await response.json())
  };
};
const checkout = () => ({
  name: "Demo Person",
  email: "test@example.test",
  street: "Studio 12",
  postal: "10115",
  city: "Berlin",
  country: "DE",
  terms: true,
  key: crypto.randomUUID()
});
test("HTTP render, route headers, product filters, source archive and 404", async t => {
  const env = setup(t);
  let r = await workerFetch(new Request(origin + "/", {
    headers: {
      "accept-language": "en-GB"
    }
  }), env);
  assert.equal(r.headers.get("location"), "/en");
  r = await workerFetch(new Request(origin + "/de?category=light"), env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-language"), "de");
  const html = await r.text();
  assert.match(html, /<title(?: data-rgl-seo)?>[^<]* · Riegelwerk<\/title>/);
  assert.match(html, /class="brand-mark" src="\/v\/\d+\/ui\/riegelwerk-mark\.svg"/);
  assert.match(html, /Objekte mit/);
  const scriptPolicy = r.headers.get("content-security-policy").split(";").find(part => part.trim().startsWith("script-src"));
  const nonce = scriptPolicy.match(/'nonce-([A-Za-z0-9+/]{24})'/)[1];
  assert.ok(!scriptPolicy.includes("unsafe-inline"));
  assert.equal(html.split('nonce="' + nonce + '"').length - 1, 3);
  const another = await workerFetch(new Request(origin + "/de"), env);
  assert.ok(!another.headers.get("content-security-policy").includes(nonce));
  assert.match(html, /href="\/de\/entwickler"[^>]*>Entwickler</);
  const storefront = html.split('<script type="application/json"')[0];
  assert.doesNotMatch(storefront, /href="(?:#riegelwerk|[^"]*github\.com[^"]*|\/de\/komponenten)"|data-inspect-toggle/);
  for (const [path, label] of [["/de/entwickler", "Entwickler"], ["/en/developers", "Developers"]]) {
    const page = await workerFetch(new Request(origin + path), env);
    assert.equal(page.status, 200);
    const markup = await page.text();
    assert.ok(markup.includes("<h1>" + label + "</h1>"));
    assert.match(markup, /href="https:\/\/github\.com\/Maetti79\/Riegelwerk">GitHub<\/a>/);
    assert.match(markup, /data-inspect-toggle/);
    assert.match(markup, /<a[^>]+href="\/(?:de\/komponenten|en\/components)"/);
    assert.ok(markup.includes("<code>POST /mcp</code>"));
    assert.ok(markup.includes("<code>GET /api/v1/actions</code>"));
  }
  assert.match(html, /1 Objekt</);
  for (const path of ["/en/object/ripple", "/en/faq", "/de/impressum", "/de/datenschutz", "/de/bedingungen", "/de/registrieren", "/en/login", "/en/search?q=steel", "/download/riegelwerk.zip", "/ui/app.js", "/ui/riegelwerk.css", "/ui/riegelwerk.js", "/ui/riegelwerk-mark.svg", "/img/arc.webp"]) {
    assert.equal((await workerFetch(new Request(origin + path), env)).status, 200, path);
  }
  assert.equal((await workerFetch(new Request(origin + "/de/objekt/absent"), env)).status, 404);
});
test("checkout is idempotent and totals are authoritative, orders are scoped", async t => {
  const env = setup(t);
  const p = checkout();
  const cart = await act(env, "cart", {
    id: "ripple",
    qty: 2
  }, other);
  assert.equal(cart.status, 200);
  assert.deepEqual(cart.result.commands, [{
    op: "text",
    target: "cart.count",
    value: "2"
  }].map(c => ({
    ...c,
    value: 2
  })));
  const good = await Promise.all([act(env, "checkout", {
    ...p,
    total: 1
  }, other), act(env, "checkout", p, other)]);
  assert.equal(good[0].status, 200);
  assert.equal(good[1].status, 200);
  assert.equal(good[0].result.value.id, good[1].result.value.id);
  const state = (await act(env, "state", undefined, other)).result.value;
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].total, 6800);
  assert.deepEqual(state.cart, {});
  assert.equal((await act(env, "state", undefined, admin)).result.value.orders.length, 0);
  assert.equal((await act(env, "checkout", checkout(), other)).status, 409);
});
test("registration, isolation, guest adoption, invalid quantities and checkout fields", async t => {
  const env = setup(t),
    h = {
      cookie: "rgl_guest=" + crypto.randomUUID()
    };
  assert.equal((await act(env, "register", {
    name: "Demo"
  }, h)).status, 401);
  await act(env, "cart", {
    id: "arc",
    qty: 1
  }, h);
  await act(env, "cart", {
    id: "arc",
    qty: 2
  }, other);
  await act(env, "register", {
    name: "Demo User"
  }, {
    ...other,
    ...h
  });
  const bob = (await act(env, "state", undefined, {
    ...other,
    ...h
  })).result.value;
  assert.equal(bob.profile.name, "Demo User");
  assert.equal(bob.cart.arc, 3);
  assert.deepEqual((await act(env, "state", undefined, h)).result.value.cart, {});
  assert.equal((await act(env, "cart", {
    id: "arc",
    qty: -2
  }, other)).status, 400);
  assert.equal((await act(env, "checkout", {
    ...checkout(),
    terms: false
  }, other)).status, 400);
});
test("admin persists corporate design, product visibility and order status", async t => {
  const env = setup(t);
  assert.equal((await act(env, "admin", undefined, other)).status, 403);
  const state = (await act(env, "state", undefined, admin)).result.value,
    design = {
      ...state.design,
      brand: "Atelier",
      radius: 9
    };
  assert.equal((await act(env, "design", design, other)).status, 403);
  assert.equal((await act(env, "design", design, admin)).status, 200);
  assert.equal((await act(env, "state", undefined, other)).result.value.design.brand, "Atelier");
  await act(env, "cart", {
    id: "arc",
    qty: 1
  }, other);
  const id = (await act(env, "checkout", checkout(), other)).result.value.id;
  await act(env, "orderStatus", {
    id,
    status: "complete"
  }, admin);
  assert.equal((await act(env, "state", undefined, other)).result.value.orders[0].status, "complete");
  const product = state.products[0];
  await act(env, "product", {
    ...product,
    active: false
  }, admin);
  assert.equal((await act(env, "state", undefined, other)).result.value.products.some(p => p.id === product.id), false);
});
test("valid uploads persist and can be retrieved, other accounts cannot upload", async t => {
  const env = setup(t);
  async function upload(headers, bytes) {
    const fd = new FormData();
    fd.set("file", new Blob([bytes]), "photo.webp");
    return workerFetch(new Request(origin + "/api/upload", {
      method: "POST",
      headers,
      body: fd
    }), env);
  }
  const bytes = readFileSync(new URL("../public/img/ripple.webp", import.meta.url));
  assert.equal((await upload(other, bytes)).status, 403);
  assert.equal((await upload(admin, Buffer.from("not an image file at all"))).status, 400);
  env.RGL_IMAGE_NORMALIZATION = {format:"webp",maxEdge:32,quality:82};
  const r = await upload(admin, bytes);
  assert.equal(r.status, 200);
  const {
    path
  } = await r.json();
  const image = await workerFetch(new Request(origin + path), env);
  assert.equal(image.headers.get("content-type"), "image/webp");
  const output = decodeWebP(new Uint8Array(await image.arrayBuffer()));
  assert.deepEqual([output.width,output.height],[32,32]);
  const data = Uint8Array.from({length:64 * 32 * 4}, (_,i) => [204,36,51,255][i%4]);
  const metadata = "Private camera annotation";
  const inputs = [
    encodePNG({width:64,height:32,channels:4,data}),
    jpeg.encode({width:64,height:32,data,comments:[metadata]},95).data
  ];
  assert.ok(Buffer.from(inputs[1]).includes(metadata));
  for (const raw of inputs) {
    const uploaded = await upload(admin,raw);
    assert.equal(uploaded.status,200);
    const stored = await workerFetch(new Request(origin+(await uploaded.json()).path),env);
    const picture = Buffer.from(await stored.arrayBuffer());
    const pixels = decodeWebP(picture);
    assert.deepEqual([pixels.width,pixels.height],[32,16]);
    assert.ok(Math.abs(pixels.data[0]-204)<12);
    assert.ok(!picture.includes(metadata));
  }
  assert.equal((await upload(admin,inputs[0].subarray(0,20))).status,422);
});
test("language preference is optional and its consent can be withdrawn",async t=>{
  const env = setup(t);
  const page = cookie => workerFetch(new Request(origin+"/de",{headers:{cookie}}),env);
  assert.doesNotMatch((await page("")).headers.get("set-cookie")||"",/rgl_lang=/);
  assert.doesNotMatch((await page("rgl_preferences=v1.deny")).headers.get("set-cookie")||"",/rgl_lang=/);
  assert.match((await page("rgl_preferences=v1.allow")).headers.get("set-cookie")||"",/rgl_lang=de/);
});
test("live binding sends initial and updated price and accepts named actions", async t => {
  const env = setup(t);
  let receive;
  const messages = [];
  const done = localLive(env, new Request(origin + "/live", {
    headers: other
  }), m => messages.push(m), cb => receive = cb, () => {});
  t.after(done);
  const wait = async pred => {
    for (let i = 0; i < 60; i++) {
      const m = messages.find(pred);
      if (m) return m;
      await new Promise(r => setTimeout(r, 5));
    }
    throw Error("Live message missing");
  };
  receive(JSON.stringify({
    type: "watch",
    field: {
      model: "product",
      id: "ripple",
      field: "price",
      target: "product.price",
      lang: "en"
    }
  }));
  assert.equal((await wait(m => m.type === "commands")).commands[0].value, "€34.00");
  const p = (await act(env, "state", undefined, admin)).result.value.products.find(p => p.id === "ripple");
  await act(env, "product", {
    ...p,
    price: 6500
  }, admin);
  assert.ok(await wait(m => m.commands?.[0].value === "€65.00"));
  receive(JSON.stringify({
    type: "action",
    name: "cart",
    seq: 9,
    input: {
      id: "ripple",
      qty: 3
    }
  }));
  assert.equal((await wait(m => m.seq === 9)).result.value.ripple, 3);
});

test("action body budget counts UTF-8 bytes and cancels an oversized stream", async t => {
  const env = setup(t);
  const bytes = new TextEncoder();
  const valid = '{"name":"state","padding":"ö"}';
  const exact = valid + " ".repeat(65536 - bytes.encode(valid).length);
  const submit = body => workerFetch(new Request(origin + "/api/action", {method:"POST",body,duplex:"half"}),env);
  assert.equal((await submit(exact)).status,200);
  let cancelled = false;
  const body = new ReadableStream({
    start(ctrl) {
      ctrl.enqueue(bytes.encode(exact));
      ctrl.enqueue(bytes.encode(" "));
    },
    cancel() { cancelled = true; }
  });
  assert.equal((await submit(body)).status,413);
  assert.equal(cancelled,true);
});

test("guest cart expiry and empty carts preserve customer data", async t => {
  const env = setup(t);
  const guest = {cookie:"rgl_guest="+crypto.randomUUID()};
  const stmt = sql => env.DB.prepare(sql).bind();
  await act(env,"cart",{id:"arc",qty:0},guest);
  assert.equal((await stmt("SELECT count(*) AS n FROM carts").first()).n,0);
  await act(env,"cart",{id:"arc",qty:2},guest);
  await act(env,"cart",{id:"arc",qty:1},other);
  await stmt("UPDATE carts SET touched=0 WHERE id GLOB 'g:*'").run();
  assert.deepEqual((await act(env,"state",undefined,guest)).result.value.cart,{});
  assert.deepEqual((await act(env,"state",undefined,{...guest,...other})).result.value.cart,{arc:1});
  assert.equal((await stmt("SELECT count(*) AS n FROM carts WHERE id GLOB 'g:*'").first()).n,0);
});

test("live admission reserves per-source and shared capacity, idle sessions release it", t => {
  const bySource = new Set(Array.from({length:12}, () => ({source:"fixture"})));
  assert.equal(upgradeLive({}, {source:"fixture"}, {}, bySource).status,429);
  const full = new Set(Array.from({length:256}, (_,i) => ({source:String(i)})));
  assert.equal(upgradeLive({}, {source:"fixture"}, {}, full).status,429);
  t.mock.timers.enable({apis:["setTimeout","Date"]});
  let closed = 0;
  const peers = new Set();
  attachLive({}, {source:"fixture"}, () => {}, () => {}, () => closed++, null, peers);
  t.mock.timers.tick(120000);
  assert.equal(peers.size,0);
  assert.equal(closed,1);
});

test("local identity uses the configured authority and the current process cookie", () => {
  const host = "127.0.0.1:5173";
  const origin = "http://" + host;
  const check = (method, headers, upgrade) => allowDevRequest({method,headers},host,"fixture",upgrade);
  assert.equal(check("GET",{host}),true);
  assert.equal(check("GET",{host:"localhost:5173"}),false);
  assert.equal(check("POST",{host,origin}),false);
  assert.equal(check("POST",{host,origin,cookie:"rgl_dev=fixture"}),true);
  assert.equal(check("GET",{host,cookie:"rgl_dev=fixture"},true),false);
  assert.equal(check("GET",{host,origin,cookie:"rgl_dev=fixture"},true),true);
});

test("element inspector resolves only published fields and exact Worker method ranges over REST and MCP", async t => {
  const env = setup(t);
  const post = (url, body) => workerFetch(new Request(origin+url,{method:"POST",
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),env);
  const api = (name, args) => post("/api/v1/actions/"+name,args);
  const mcp = async (method,params) => (await post("/mcp",{jsonrpc:"2.0",id:2,method,params})).json();
  const ids = await (await api("element.list",{lang:"de"})).json();
  const labels = JSON.parse(readFileSync(new URL("../shop/messages.json",import.meta.url)));
  assert.equal(ids.value.find(e=>e.id==="product.add").label,labels.add.de);
  for (const {id} of ids.value) {
    for (const lang of ["de","en"]) {
      const arg = {id,lang,part:"text"};
      const {value} = await (await api("element.inspect",arg)).json();
      assert.equal(value.value,labels[value.key][lang]);
      assert.equal(value.path,"shop/messages.json");
      assert.deepEqual(Object.keys(value).sort(),["id","key","lang","path","value"]);
      const tool = await mcp("tools/call",{name:"element.inspect",arguments:arg});
      assert.deepEqual(tool.result.structuredContent.value,value);
    }
    const {value} = await (await api("element.inspect",{id,lang:"en",part:"logic"})).json();
    const lines = readFileSync(new URL("../"+value.path,import.meta.url),"utf8").split(/\r?\n/);
    assert.equal(value.source,lines.slice(value.startLine-1,value.endLine).join("\n"));
    assert.match(value.source,/^\s*method [\s\S]+\n\s*end$/);
    if(id==="product.add") assert.equal(value.method,"Store.cart");
  }
  assert.deepEqual((await mcp("tools/list",{})).result.tools.map(t=>t.name),["element.list","element.inspect"]);
  assert.ok((await mcp("server/discover",{})).result.supportedVersions.includes("2026-07-28"));
  assert.equal((await api("element.inspect",{id:"not.listed",lang:"de",part:"logic"})).status,404);
  assert.equal((await api("element.inspect",{id:"product.add",lang:"xx",part:"text"})).status,400);
  assert.equal((await api("element.inspect",{id:"product.add",lang:"de",part:"text",path:"extra"})).status,400);
});

test("immutable UI context excludes session state and versioned assets revalidate", async t => {
  const env = setup(t);
  const get = (path, headers = {}, method = "GET") => workerFetch(new Request(origin + path, {headers, method}), env);
  async function visit(headers) {
    const response = await get("/de", headers);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
    const html = await response.text();
    return JSON.parse(html.match(/id="initial-state">([^<]+)<\/script>/)[1]);
  }
  const customer = await visit(other), manager = await visit(admin);
  assert.notDeepEqual(customer.state.identity, manager.state.identity);
  assert.equal(customer.uiContext, manager.uiContext);
  assert.equal(customer.messages, undefined);
  const resource = await get(customer.uiContext, other);
  const shared = await resource.json();
  assert.deepEqual(Object.keys(shared).sort(), ["baseDesign","messages","routes","views"]);
  assert.equal(resource.headers.get("set-cookie"),null);
  assert.match(resource.headers.get("cache-control"),/immutable/);
  const etag = resource.headers.get("etag");
  const same = await get(manager.uiContext, {...admin, "If-None-Match": etag.slice(2)});
  assert.equal(same.status,304);
  assert.equal(await same.text(),"");
  const head = await get(manager.uiContext, {}, "HEAD");
  assert.equal(head.status,200);
  assert.ok(Number(head.headers.get("Content-Length")) > 1000);
  assert.equal(await head.text(),"");
  assert.match((await get("/ui/app.js")).headers.get("Cache-Control"),/no-cache/);
  assert.equal((await get(customer.assetBase+"/de")).status,404);
});

test("the hosted admin reporting routes enforce identity and expose the stored order", async t => {
  const env = setup(t);
  const post = (name, body, who) => serveRequest(new Request(origin+"/api/v1/actions/admin."+name,{
    method:"POST",headers:{"Content-Type":"application/json","Origin":origin},body:JSON.stringify(body)
  }),env,undefined,who);
  for (const [name,args] of [["dashboard",{}],["customers",{}],["products",{}],["customer",{id:"none"}],["order",{id:"none"}]]) {
    assert.equal((await post(name,args,{})).status,403);
    assert.equal((await post(name,args,{id:"someone",email:"someone@example.test"})).status,403);
  }
  const who={id:"reportAdmin",email:env.SHOP_ADMIN_EMAIL};
  const overview=await post("dashboard",{},who);
  assert.equal(overview.status,200);
  assert.match(overview.headers.get("cache-control"),/no-store/);
  assert.deepEqual((await overview.json()).value.kpis,{orders:0,buyers:0,revenue:0,average:0});
  assert.equal((await (await post("products",{q:"ripple"},who)).json()).value.count,1);
});

test("Worker emits public locale URLs from trusted configuration and keeps private pages out", async t => {
  const env=setup(t);
  Object.assign(env,{RGL_SEO_ORIGIN:"https://shop.example.test",RGL_SEO_INDEX:"true",RGL_SEO_OFFERS:"true"});
  const get=path=>serveRequest(new Request(origin+path),env,undefined,{});
  const first=await get("/sitemap.xml");
  assert.equal(first.status,200);
  const sitemap=await first.text();
  assert.ok(sitemap.includes("https://shop.example.test/de/objekt/arc"));
  assert.ok(!sitemap.includes("/admin") && !sitemap.includes("/kasse"));
  assert.ok((await (await get("/robots.txt")).text()).includes("https://shop.example.test/sitemap.xml"));
  const doc=await (await get("/en/object/arc")).text();
  assert.match(doc,/"@type":"Product"/); assert.match(doc,/"price":"169.00"/);
  env.RGL_SEO_INDEX="false";assert.equal((await get("/sitemap.xml")).status,404);
});

test("brand migration keeps custom names and logos and upgrades a legacy guest cookie", async t => {
  const env = setup(t);
  const design = {brand:"WebAssembler", logo:"/uploads/operator.svg", radius:7};
  const sql = readFileSync(new URL("../drizzle/0004_riegelwerk_brand.sql", import.meta.url), "utf8");
  const save = value => env.DB.prepare("INSERT OR REPLACE INTO settings(id,data) VALUES('design',?)").bind(JSON.stringify(value)).run();
  const read = async () => JSON.parse((await env.DB.prepare("SELECT data FROM settings WHERE id='design'").bind().first()).data);
  await save(design);
  await env.DB.prepare(sql).bind().run();
  assert.deepEqual(await read(), {...design, brand:"Riegelwerk"});
  await save({...design, brand:"Studio"});
  await env.DB.prepare(sql).bind().run();
  assert.equal((await read()).brand, "Studio");
  const guest = crypto.randomUUID();
  const response = await workerFetch(new Request(origin+"/de", {headers:{cookie:"wa_guest="+guest}}), env);
  assert.ok(response.headers.getSetCookie().some(line => line.startsWith("rgl_guest="+guest+";")));
});

test("French, Italian and Spanish routes preserve the product and query when switching languages",async t=>{
  const env = setup(t);
  const variants = [
    ["fr","objet","Lampe de table","panier","Panier"],
    ["it","oggetto","Lampada da tavolo","carrello","Carrello"],
    ["es","objeto","Lámpara de mesa","carrito","Carrito"]
  ];
  for (const [lang,part,kind,cart,cartLabel] of variants) {
    const response = await workerFetch(new Request(origin + "/" + lang + "/" + part + "/arc?currency=USD"),env);
    assert.equal(response.status,200);
    assert.equal(response.headers.get("content-language"),lang);
    const markup = await response.text();
    assert.ok(markup.includes(kind));
    assert.match(markup,/lang="en" hreflang="en" href="\/en\/object\/arc\?currency=USD"/);
    assert.ok(markup.includes('href="/' + lang + '/' + cart + '?currency=USD" aria-label="' + cartLabel));
    const page = await workerFetch(new Request(origin + "/api/page/" + lang + "/" + cart),env);
    assert.equal(page.status,200);
    assert.deepEqual((await page.json()).state.cart,{});
  }
  for(const [cookie,selected] of [["rgl_lang=es","fr"],["rgl_lang=es; rgl_preferences=v1.allow","es"]]){
    const response = await workerFetch(new Request(origin + "/", {headers:{cookie,"accept-language":"fr-CA,it;q=0.8"}}),env);
    assert.equal(response.headers.get("location"),"/"+selected);
  }
});

test("upgrading a bilingual seed preserves custom product data and any existing USD price",async t=>{
  const env = setup(t);
  const products = JSON.parse(readFileSync(new URL("../shop/catalog.json",import.meta.url)));
  const old = products.slice(0,3).map(product=>{
    const row={...product};
    delete row.usdPrice;
    for(const key of ["kind","description","material"]) row[key]={de:product[key].de,en:product[key].en};
    return row;
  });
  old[1].name="Customized";
  old[2].usdPrice=9382;
  old[2].kind.es="Mi bandeja";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO settings VALUES('initialized','true')").bind(),
    ...old.map(p=>env.DB.prepare("INSERT INTO products(id,data) VALUES(?,?)").bind(p.id,JSON.stringify(p)))
  ]);
  const response=await workerFetch(new Request(origin+"/fr/objet/arc"),env);
  assert.equal(response.status,200);
  const migrated = await Promise.all(old.map(async p => JSON.parse((await env.DB.prepare("SELECT data FROM products WHERE id=?").bind(p.id).first()).data)));
  assert.equal(migrated[0].kind.fr,products[0].kind.fr);
  assert.equal(migrated[0].usdPrice,products[0].usdPrice);
  assert.deepEqual(migrated[1],old[1]);
  assert.equal(migrated[2].usdPrice,9382);
  assert.equal(migrated[2].kind.es,"Mi bandeja");
});

test("protected localized HTML returns shoppers through sign-in and private snapshots preserve authorization",async t=>{
  const env = setup(t);
  const routes = ["/fr/administration","/fr/apparence","/fr/parametres-boutique","/fr/adresses"];
  for (const path of routes) {
    const guest = await workerFetch(new Request(origin + path + "?next=https://example.test"),env);
    assert.equal(guest.status,302);
    assert.equal(guest.headers.get("location"),"/fr/connexion?next="+encodeURIComponent(path));
    const data = await workerFetch(new Request(origin + "/api/page" + path),env);
    assert.equal(data.status,401);
    const denied = await data.json();
    assert.equal(denied.status,401);
    assert.equal(denied.state.profile,null);
    assert.deepEqual(denied.state.products,[]);
    const member = await workerFetch(new Request(origin + path,{headers:other}),env);
    assert.equal(member.status,path.endsWith("adresses") ? 200 : 403);
    const owner = await workerFetch(new Request(origin + path,{headers:admin}),env);
    assert.equal(owner.status,200);
  }
  const login = await workerFetch(new Request(origin + "/fr/connexion?next=%2Ffr%2Fadministration"),env);
  assert.match(await login.text(),/signin-with-chatgpt\?return_to=%2Ffr%2Fadministration/);
});

test("address book stores sealed records and binds each ciphertext to its customer", async t => {
  const env = setup(t);
  const newKey = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const sample = {name:"Address fixture",street:"Synthetic road 81",city:"Madrid",postal:"28001",country:"ES"};
  const input = {shipping:sample,billing:{...sample,city:"Valencia"}};
  assert.equal((await act(env,"profile.addresses",input,other)).status,503);
  env.RGL_PROFILE_KEY = newKey();
  const account = async (headers) => {
    const res = await workerFetch(new Request(origin+"/api/page/es/cuenta",{headers}),env);
    return {status:res.status,page:await res.json()};
  };
  const entry = () => env.DB.prepare("SELECT sealed FROM shop_addresses WHERE account=?").bind("customer").first();
  assert.equal((await act(env,"profile.addresses",input,other)).status,200);
  const first = await entry();
  assert.match(first.sealed,/^v1\.[a-zA-Z0-9_-]{16}\./);
  assert.doesNotMatch(first.sealed,/Madrid|Valencia|Synthetic/);
  assert.deepEqual((await account(other)).page.state.profile.billing,input.billing);
  assert.equal((await account(admin)).page.state.profile,null);
  await act(env,"profile.addresses",input,other);
  assert.notEqual((await entry()).sealed,first.sealed);
  await env.DB.prepare("INSERT INTO shop_addresses VALUES(?,?)").bind("owner",first.sealed).run();
  assert.equal((await account(admin)).status,503);
  env.RGL_PROFILE_KEY = newKey();
  assert.equal((await account(other)).status,503);
});

test("personal demo credit survives checkout retries and settled totals stay in their currency",async t => {
  const env = setup(t);
  const call = async (name,input,who=other) => {
    const response = await act(env,name,input,who);
    assert.equal(response.status,200,name+" "+response.error);
    return response.result.value;
  };
  const order = {demo:true,key:crypto.randomUUID(),lang:"en",currency:"USD",voucher:"DEMO100",expectedTotal:8900,terms:true};
  await call("cart",{id:"arc",qty:1});
  await call("demo.voucher",{currency:"USD"});
  assert.equal((await call("checkout.quote",order)).discount,10000);
  const [first,second] = await Promise.all([call("checkout",order),call("checkout",order)]);
  assert.equal(first.id,second.id);
  assert.equal((await call("demo.voucher",{currency:"USD"})).remaining,0);
  assert.equal((await call("demo.voucher",{currency:"EUR"})).remaining,10000);
  assert.equal((await call("dashboard",{currency:"USD"},admin)).kpis.revenue,8900);
  assert.equal((await call("dashboard",{currency:"EUR"},admin)).kpis.orders,0);
  const directory = await call("customerDetail",{id:"customer"},admin);
  assert.deepEqual(directory.revenueByCurrency,{EUR:0,USD:8900});
  assert.equal(directory.recent[0].currency,"USD");
  assert.equal((await call("orderDetail",{id:first.id},admin)).currency,"USD");
});
