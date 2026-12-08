import assert from "node:assert/strict";
import {randomBytes,scryptSync} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {localStorage} from "../scripts/local-store.mjs";
import {serveRequest} from "../server/entry.mjs";

test("shop login keeps the existing administrator subject and requires the owner to bind the first key", async t => {
  const directory = mkdtempSync(join(tmpdir(),"rgl-account-test-"));
  const env = localStorage(directory);
  t.after(() => { env.dispose(); rmSync(directory,{recursive:true,force:true}); });
  const origin = "https://shop.example.test";
  const owner = {id:"old-platform-account", email:"owner@example.test"};
  const password = randomBytes(24).toString("base64url"), salt = randomBytes(16);
  const digest = scryptSync(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024});
  env.RGL_PROFILE_KEY = randomBytes(32).toString("base64url");
  env.SHOP_ADMIN_EMAIL = owner.email;
  env.RGL_ADMIN_BOOTSTRAP = JSON.stringify({account:owner.id,email:owner.email,
    hash:["scrypt",32768,8,3,salt.toString("base64url"),digest.toString("base64url")].join("$")});
  await env.DB.prepare("INSERT INTO shop_roles(account,admin,bootstrap) VALUES(?,1,1)").bind(owner.id).run();

  function request(path, {body,provider,cookie} = {}) {
    const headers = {Origin:origin};
    if (cookie) headers.Cookie = cookie;
    const init = {headers};
    if (body !== undefined) {
      init.method = "POST";
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    return serveRequest(new Request(origin+path,init),env,undefined,provider,{origin,shopAuth:true});
  }
  const action = name => "/api/v1/actions/" + name;
  const snapshot = "/api/page/en/account";
  const guest = await (await request(snapshot,{provider:owner})).json();
  assert.equal(guest.state.identity.signed,false);
  assert.equal(guest.state.shopAuth,true);
  assert.equal((await request("/api/page/en/admin",{provider:owner})).status,401);
  assert.equal((await request(action("account.register"), {body:{
    name:"Reserved account",email:owner.email,password
  }})).ok,false);
  const signed = await request(action("account.login"),{body:{email:owner.email,password}});
  assert.equal(signed.status,200);
  assert.equal((await signed.json()).value.keyRequired,"enroll");
  const session = signed.headers.getSetCookie().find(c => c.startsWith("__Host-rgl_shop="));
  assert.ok(session);
  assert.match(session,/;\s*HttpOnly\b/i);
  assert.match(session,/;\s*Secure\b/i);
  const cookie = session.split(";")[0];

  for (const provider of [undefined, {...owner,id:"other-subject"}, {...owner,email:"different@example.test"}]) {
    const context = {cookie,provider};
    const account = (await (await request(snapshot,context)).json()).state;
    assert.equal(account.identity.signed,true);
    assert.equal(account.identity.admin,false);
    assert.equal(account.hostedKeys.ownerSetup,true);
    assert.equal(account.profile,null);
    assert.deepEqual(account.orders,[]);
    const locked = await request("/en/admin",context);
    assert.ok([302,303,403].includes(locked.status));
    assert.equal((await request(action("admin.dashboard"),{...context,body:{}})).status,403);
    assert.equal((await request("/api/account/keys/register/options",{...context,body:{}})).status,403);
  }
  const proof = {cookie,provider:owner,body:{}};
  assert.equal((await request(action("admin.dashboard"),proof)).status,403);
  assert.equal((await request("/api/account/keys/register/options",proof)).status,200);

  const created = await request(action("account.register"), {body:{
    name:"Independent customer",email:"customer@example.test",password:randomBytes(24).toString("base64url")
  }});
  assert.equal(created.status,200);
  const customer = created.headers.getSetCookie().find(c => c.startsWith("__Host-rgl_shop=")).split(";")[0];
  const ordinary = (await (await request(snapshot,{cookie:customer,provider:owner})).json()).state;
  assert.equal(ordinary.identity.email,"customer@example.test");
  assert.equal(ordinary.identity.admin,false);
  assert.equal((await request(action("admin.dashboard"),{cookie:customer,provider:owner,body:{}})).status,403);
  const flags = (await env.DB.prepare("SELECT account FROM shop_roles WHERE admin=1").bind().all()).results;
  assert.deepEqual(flags.map(row => row.account),[owner.id]);
});
