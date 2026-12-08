import assert from "node:assert/strict";
import {randomBytes,scryptSync} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {localStorage} from "../scripts/local-store.mjs";
import {deviceProof} from "../server/hosted-passkeys.mjs";
import {handleShopAuth,readShopSession,shopSessionActive} from "../server/shop-passwords.mjs";

const origin="https://accounts.example.test";
const generate=()=>randomBytes(24).toString("base64url");
const cookie=res=>res.headers.getSetCookie().find(c=>c.startsWith("__Host-rgl_shop=")).split(";")[0];
const value=async res=>(await res.json()).value;
const denied=(promise,code,status)=>assert.rejects(promise,e=>e.code===code && e.status===status);
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),"rgl-passwords-"));
  const env={...localStorage(dir),RGL_PROFILE_KEY:randomBytes(32).toString("base64url")};
  t.after(()=>{env.dispose();rmSync(dir,{recursive:true,force:true});});
  const get=(cookie="")=>new Request(origin+"/de/konto",{headers:{cookie}});
  function action(name,input,jar="",options={},extra={}) {
    const req=new Request(origin+"/api/v1/actions/"+name,{method:"POST",
      headers:{Origin:origin,"Content-Type":"application/json","CF-Connecting-IP":"192.0.2.10",Cookie:jar,...extra}});
    return handleShopAuth(env,req,name,input,{origin,...options});
  }
  return {env,get,action,q:(sql,...args)=>env.DB.prepare(sql).bind(...args),data:{name:"Test Buyer",email:"buyer@example.test",password:generate()}};
}
function verifier(password) {
  const salt=randomBytes(16),digest=scryptSync(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024});
  return ["scrypt",32768,8,3,salt.toString("base64url"),digest.toString("base64url")].join("$");
}

test("local passwords use encrypted addresses and random, revocable shop sessions",async t=>{
  const {env,get,action,q,data}=fixture(t);
  const a=await action("account.register",{...data,email:" Buyer@Example.Test "});
  const first=cookie(a), registered=await value(a);
  assert.match(registered.recoveryCode,/^[\w-]{43}$/);
  assert.match(a.headers.getSetCookie()[0],/; Path=\/; Max-Age=604800; Secure; HttpOnly; SameSite=Lax$/);
  const identity=await readShopSession(env,get(first));
  assert.equal(identity.email,data.email);
  assert.equal(await shopSessionActive(env,identity),true);
  const row=await q("SELECT * FROM shop_password_accounts").first();
  assert.match(row.password_hash,/^scrypt\$32768\$8\$3\$/);
  for(const secret of [data.password,data.email,registered.recoveryCode]) assert.ok(!JSON.stringify(row).includes(secret));
  assert.ok(!(await q("SELECT data FROM profiles").first()).data.includes(data.email));
  const options={email:data.email,password:generate()};
  await denied(action("account.login",options),"credentials",401);
  await denied(action("account.login",{...options,email:"unknown@example.test"}),"credentials",401);
  await denied(action("account.register",data,first),"accountExists",409);
  assert.equal(await shopSessionActive(env,identity),true);
  const concurrent=await action("account.login",data);
  const rotated=await action("account.login",data,first);
  assert.equal(await shopSessionActive(env,identity),false);
  assert.equal(await readShopSession(env,get(first)),null);
  const other=await readShopSession(env,get(cookie(concurrent)));
  const current=await readShopSession(env,get(cookie(rotated)));
  assert.notEqual(current.shopSession,cookie(rotated).split("=")[1]);
  await action("account.logout",{},cookie(rotated));
  assert.equal(await shopSessionActive(env,current),false);
  assert.equal(await shopSessionActive(env,other),true);
  assert.equal(await readShopSession(env,get()),null);
  const optional=await action("account.register",{email:"profile-later@example.test",password:generate()});
  const noName=await readShopSession(env,get(cookie(optional)));
  assert.equal(await q("SELECT id FROM profiles WHERE id=?","u:"+noName.id).first(),null);
});

test("recovery codes rotate once across simultaneous resets, revoke sessions and preserve enrolled keys",async t=>{
  const {env,get,action,q,data}=fixture(t);
  const registered=await action("account.register",data);
  const old=await readShopSession(env,get(cookie(registered)));
  const {recoveryCode}=await value(registered);
  const another=await action("account.login",data);
  const other=await readShopSession(env,get(cookie(another)));
  await q("INSERT INTO shop_authenticators VALUES(?,?,?,0)","fixture",old.id,"dummy-public-key").run();
  await q("INSERT INTO shop_key_sessions VALUES(?,?,unixepoch()+60)","device",old.id).run();
  await q("INSERT INTO shop_key_challenges VALUES(?,?,?, ?,unixepoch()+60)","ticket",old.id,"verify","challenge").run();
  const next=generate(),input={email:data.email,password:next,recoveryCode};
  const attempts=await Promise.allSettled([action("password.reset.complete",input),action("password.reset.complete",input)]);
  const won=attempts.filter(x=>x.status==="fulfilled");
  assert.equal(won.length,1);
  assert.equal(attempts.find(x=>x.status==="rejected").reason.code,"recoveryInvalid");
  const freshCode=(await value(won[0].value)).recoveryCode;
  assert.notEqual(freshCode,recoveryCode);
  assert.ok(!await shopSessionActive(env,old));
  assert.ok(!await shopSessionActive(env,other));
  assert.equal((await q("SELECT count(*) AS n FROM shop_key_sessions").first()).n,0);
  assert.equal((await q("SELECT count(*) AS n FROM shop_key_challenges").first()).n,0);
  await denied(action("password.reset.complete",input),"recoveryInvalid",400);
  await denied(action("account.login",data),"credentials",401);
  assert.equal((await value(await action("account.login",{...data,password:next}))).keyRequired,"verify");
  assert.equal((await value(await action("password.reset.complete",{...input,recoveryCode:freshCode}))).reset,true);
});

test("operator login requires a pinned admin subject and preserves existing role and key records",async t=>{
  const {env,get,action,q}=fixture(t);
  const admin={name:"Fixture operator",email:"operator@example.test",password:generate()};
  env.SHOP_ADMIN_EMAIL=admin.email;
  env.RGL_ADMIN_BOOTSTRAP=JSON.stringify({email:admin.email,account:"legacy-subject",hash:verifier(admin.password)});
  await denied(action("account.register",{...admin,email:"Operator@example.test"}),"accountExists",409);
  await denied(action("account.login",{...admin,password:generate()}),"credentials",401);
  assert.equal((await q("SELECT count(*) AS n FROM shop_password_accounts").first()).n,0);
  let response=await action("account.login",admin);
  assert.deepEqual(await value(response),{signed:true,keyRequired:"enroll",ownerSetup:true});
  assert.equal((await readShopSession(env,get(cookie(response)))).id,"legacy-subject");
  const trusted=await value(await action("account.login",admin,"",{platformPrincipal:{id:"legacy-subject",email:admin.email}}));
  assert.deepEqual(trusted,{signed:true,keyRequired:"enroll"});
  await q("INSERT INTO shop_authenticators VALUES(?,?,?,0)","existing","legacy-subject","public-fixture").run();
  assert.equal((await value(await action("account.login",admin))).keyRequired,"verify");
  await q("UPDATE shop_roles SET admin=0 WHERE account=?","legacy-subject").run();
  await action("account.login",admin);
  assert.equal((await q("SELECT admin FROM shop_roles WHERE account=?","legacy-subject").first()).admin,0);
});

test("email recovery uses a one-hour fragment on the trusted shop and returns neutral responses",async t=>{
  const {env,get,action,q,data}=fixture(t);
  const original=await action("account.register",data), old=await readShopSession(env,get(cookie(original)));
  await denied(action("password.reset.request",{email:data.email}),"mailUnavailable",503);
  env.RGL_RESEND_API_KEY="fixture-only";env.RGL_MAIL_FROM="Shop <service@example.test>";
  const messages=[];
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    assert.equal(url,"https://api.resend.com/emails");assert.equal(options.redirect,"error");
    messages.push(JSON.parse(options.body));return Response.json({id:"test"});
  });
  const result=async email=>value(await action("password.reset.request",{email,lang:"de"}));
  assert.deepEqual(await result("unknown@example.test"),await result(data.email));
  assert.equal(messages.length,1);assert.deepEqual(messages[0].to,[data.email]);
  function tokenFrom(i) {
    const link=new URL(messages[i].text.split("\n").at(-1));
    assert.equal(link.origin,origin);assert.equal(link.pathname,"/de/passwort-zuruecksetzen");assert.equal(link.search,"");
    return link.hash.slice(1);
  }
  const expired=tokenFrom(0);
  const pending=await q("SELECT token_hash,expires-unixepoch() AS ttl FROM shop_password_resets").first();
  assert.notEqual(pending.token_hash,expired);assert.ok(pending.ttl<=3600 && pending.ttl>=3598);
  await q("UPDATE shop_password_resets SET expires=unixepoch()-1").run();
  const next=generate();
  await denied(action("password.reset.complete",{token:expired,password:next}),"recoveryInvalid",400);
  await result(data.email);
  const token=tokenFrom(1);
  assert.equal((await value(await action("password.reset.complete",{token,password:next}))).reset,true);
  assert.ok(!await shopSessionActive(env,old));
  await denied(action("password.reset.complete",{token,password:next}),"recoveryInvalid",400);
});

test("foreign-origin requests fail and unknown identifiers share source and identity limits",async t=>{
  const {env,action,data}=fixture(t);
  await denied(action("account.register",data,"",{}, {Origin:"https://another.example.test"}),"origin",403);
  await denied(action("account.register",data,"",{origin:"https://another.example.test"}),"origin",403);
  env.RGL_RESEND_API_KEY="fixture-only";env.RGL_MAIL_FROM="service@example.test";
  for(let i=0;i<4;i++) await action("password.reset.request",{email:"missing@example.test"});
  await denied(action("password.reset.request",{email:"Missing@example.test"}),"busy",429);
  for(let i=0;i<15;i++) await action("password.reset.request",{email:"absent"+i+"@example.test"});
  await denied(action("password.reset.request",{email:"final@example.test"}),"busy",429);
});

test("recovery rotation reauthenticates, retires the previous code and races safely with password reset",async t=>{
  const {action,data}=fixture(t),signup=await action("account.register",data),jar=cookie(signup);
  const old=(await value(signup)).recoveryCode;
  const rotate=(password,session=jar)=>action("account.recovery.rotate",{password},session);
  await denied(rotate(data.password,""),"login",401);
  await denied(rotate(generate()),"credentials",401);
  const replacement=(await value(await rotate(data.password))).recoveryCode;
  assert.notEqual(replacement,old);
  const reset=(recoveryCode)=>action("password.reset.complete",{email:data.email,password:generate(),recoveryCode});
  await denied(reset(old),"recoveryInvalid",400);
  const parallel=await Promise.allSettled([rotate(data.password),reset(replacement)]);
  assert.equal(parallel.filter(x=>x.status==="fulfilled").length,1);
});

test("operator recovery rotation requires a verified key from the current session",async t=>{
  const {env,get,q,action}=fixture(t);
  const admin={email:"operator@example.test",password:generate()};
  env.SHOP_ADMIN_EMAIL=admin.email;
  env.RGL_ADMIN_BOOTSTRAP=JSON.stringify({email:admin.email,account:"operator",hash:verifier(admin.password)});
  const first=cookie(await action("account.login",admin));
  const second=cookie(await action("account.login",admin));
  const rotate=(jar,password=admin.password)=>action("account.recovery.rotate",{password},jar);
  await denied(rotate(first),"passkeyPending",403);
  const who=await readShopSession(env,get(first));
  const device="__Host-rgl_device="+randomBytes(32).toString("hex");
  const jar=first+"; "+device;
  const bound=await deviceProof(get(jar),who.shopSession);
  await q("INSERT INTO shop_authenticators VALUES(?,?,?,0)","enrolled",who.id,"test-key").run();
  await denied(rotate(jar),"passkeyPending",403);
  await q("INSERT INTO shop_key_sessions VALUES(?,?,unixepoch()+60)",bound,who.id).run();
  await denied(rotate(second+"; "+device),"passkeyPending",403);
  await denied(rotate(jar,generate()),"credentials",401);
  assert.match((await value(await rotate(jar))).recoveryCode,/^[\w-]{43}$/);
  await action("account.logout",{},jar);
  assert.equal(await q("SELECT token FROM shop_key_sessions WHERE token=?",bound).first(),null);
  await denied(rotate(jar),"login",401);
});
