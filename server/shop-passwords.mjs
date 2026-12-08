import {scryptAsync} from "@noble/hashes/scrypt.js";
import {fail} from "../framework/storage.mjs";
import {deviceProof, keyState} from "./hosted-passkeys.mjs";

const utf8 = new TextEncoder();
const text = new TextDecoder();
const bytes = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const unb64 = s => Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")), c => c.charCodeAt(0));
const sha = async value => b64(await crypto.subtle.digest("SHA-256",utf8.encode(value)));
const sessionName = "__Host-rgl_shop";
const lifetime = 7 * 86400;
const verifierFormat = /^scrypt\$32768\$8\$3\$([a-zA-Z0-9_-]{22})\$([a-zA-Z0-9_-]{43})$/u;
const tokenFormat = /^[A-Za-z0-9_-]{43}$/u;
const resetPaths = {de:"passwort-zuruecksetzen",en:"reset-password",fr:"mot-de-passe",it:"reimposta-password",es:"restablecer-contrasena"};
const mailCopy = {
  de:["Shop-Kennwort zurücksetzen", "Öffne diesen Link innerhalb einer Stunde, um dein Shop-Kennwort zu ändern."],
  en:["Reset your shop password", "Open this link within an hour to change your shop password."],
  fr:["Réinitialiser le mot de passe de la boutique", "Ouvre ce lien dans l’heure pour changer ton mot de passe."],
  it:["Reimposta la password del negozio", "Apri questo link entro un’ora per cambiare la password del negozio."],
  es:["Restablece la contraseña de la tienda", "Abre este enlace en el plazo de una hora para cambiar la contraseña de la tienda."]
};
const limits = {
  "account.login": [40,12,300], "account.register":[20,5,900], "account.recovery.rotate":[20,8,900],
  "password.reset.request":[20,4,900], "password.reset.complete":[25,8,900]
};
const stmt = (db,sql,...args) => db.prepare(sql).bind(...args);

function emailOf(value) {
  if(typeof value !== "string") fail("field.email");
  const email=value.trim().toLowerCase();
  if(email.length>254 || !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/u.test(email)) fail("field.email");
  return email;
}

function passwordOf(value,create) {
  if(typeof value!=="string" || value.length===0 || utf8.encode(value).length>256 || (create && [...value].length<12))
    fail(create?"field.password":"credentials",create?400:401);
  return value;
}

function bootstrap(env) {
  if(!env.RGL_ADMIN_BOOTSTRAP) return null;
  let cfg;
  try {cfg=JSON.parse(env.RGL_ADMIN_BOOTSTRAP);} catch {fail("unavailable",503);}
  if(typeof cfg?.account!=="string" || !cfg.account.length || cfg.account.length>255 ||
      typeof cfg.email!=="string" || !env.SHOP_ADMIN_EMAIL ||
      cfg.email.toLowerCase()!==env.SHOP_ADMIN_EMAIL.trim().toLowerCase() || !verifierFormat.test(cfg.hash))
    fail("unavailable",503);
  return {...cfg,email:cfg.email.toLowerCase()};
}

// Independent encryption and lookup keys keep randomized contact ciphertext searchable.
async function accountKeys(env) {
  if(typeof env.RGL_PROFILE_KEY!=="string" || !/^[\w-]{43}$/u.test(env.RGL_PROFILE_KEY)) fail("unavailable",503);
  const root=await crypto.subtle.importKey("raw",unb64(env.RGL_PROFILE_KEY),"HKDF",false,["deriveKey"]);
  const derive=(label,algorithm,uses)=>crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",
    salt:utf8.encode("riegelwerk/shop-passwords/v1"),info:utf8.encode(label)},root,algorithm,false,uses);
  const [index,box]=await Promise.all([
    derive("lookup",{name:"HMAC",hash:"SHA-256",length:256},["sign"]),
    derive("email",{name:"AES-GCM",length:256},["encrypt","decrypt"])
  ]);
  return {index,box};
}

const indexOf = async (keys,purpose,value) => b64(await crypto.subtle.sign("HMAC",keys.index,utf8.encode(purpose+"\0"+value)));
const cipher = (id,iv) => ({name:"AES-GCM",iv,additionalData:utf8.encode("riegelwerk/shop-passwords/email/v1/"+id)});
async function seal(keys,id,email) {
  const iv=bytes(12);
  return b64(iv)+"."+b64(await crypto.subtle.encrypt(cipher(id,iv),keys.box,utf8.encode(email)));
}
async function openEmail(keys,id,record) {
  const [iv,encrypted]=record.split(".");
  return text.decode(await crypto.subtle.decrypt(cipher(id,unb64(iv)),keys.box,unb64(encrypted)));
}

let activeKdfs=0;
async function derive(password,salt) {
  // A 128 MiB Worker can accommodate two 32 MiB work areas plus its application.
  if(activeKdfs>=2) fail("busy",429);
  activeKdfs++;
  try {return await scryptAsync(utf8.encode(password),salt,{N:32768,r:8,p:3,dkLen:32});}
  finally {activeKdfs--;}
}
async function makeVerifier(password) {
  const salt=bytes(16);
  return "scrypt$32768$8$3$"+b64(salt)+"$"+b64(await derive(password,salt));
}
async function verifyPassword(password,encoded) {
  const match=typeof encoded==="string" && encoded.match(verifierFormat);
  const candidate=await derive(password,match?unb64(match[1]):bytes(16));
  const expected=match?unb64(match[2]):new Uint8Array(32);
  let difference=0;
  for(let i=0;i<32;i++) difference|=candidate[i]^expected[i];
  return !!match && difference===0;
}

async function throttle(db,keys,request,name,target) {
  const [ipLimit,targetLimit,seconds]=limits[name];
  const ip=request.headers.get("CF-Connecting-IP") || "unknown";
  const sql=`INSERT INTO shop_password_limits(bucket,attempts,expires) VALUES(?,1,unixepoch()+?)
    ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN expires<=unixepoch() THEN 1 ELSE attempts+1 END,
    expires=CASE WHEN expires<=unixepoch() THEN excluded.expires ELSE expires END
    WHERE attempts<? OR expires<=unixepoch()`;
  await stmt(db,"DELETE FROM shop_password_limits WHERE expires<=unixepoch()").run();
  const ipKey=await indexOf(keys,"ip:"+name,ip);
  if(!(await stmt(db,sql,ipKey,seconds,ipLimit).run()).meta.changes) fail("busy",429);
  const key=await indexOf(keys,"target:"+name,target);
  if(!(await stmt(db,sql,key,seconds,targetLimit).run()).meta.changes) fail("busy",429);
}

function cookie(name,value,age) {
  return name+"="+value+"; Path=/; Max-Age="+age+"; Secure; HttpOnly; SameSite=Lax";
}
function reply(value,token) {
  const headers=new Headers({"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"});
  if(token!==undefined) {
    headers.append("Set-Cookie",cookie(sessionName,token,token?lifetime:0));
    headers.append("Set-Cookie",cookie("__Host-rgl_device","",0));
  }
  return Response.json({value,commands:[]},{headers});
}
async function requestSession(req) {
  const token=/(?:^|;\s*)__Host-rgl_shop=([\w-]{43})(?:;|$)/u.exec(req.headers.get("Cookie")||"")?.[1];
  return token?sha(token):"";
}
const validSession=` FROM shop_password_sessions s JOIN shop_password_accounts a ON a.id=s.account
  WHERE s.token_hash=? AND s.generation=a.generation AND s.expires>unixepoch()`;
export async function readShopSession(env,req) {
  const token=await requestSession(req);
  if(!token) return null;
  const row=await stmt(env.DB,"SELECT a.id,a.sealed_email,s.expires"+validSession,token).first();
  if(!row) return null;
  const email=await openEmail(await accountKeys(env),row.id,row.sealed_email);
  return {id:row.id,email,expires:row.expires*1000,shopSession:token};
}
export async function shopSessionActive(env,who) {
  if(!who?.shopSession || !who.id) return false;
  return !!await stmt(env.DB,"SELECT 1 AS active"+validSession+" AND a.id=?",who.shopSession,who.id).first();
}

async function oldCookies(request,db,newSessionHash) {
  const session=await requestSession(request);
  const device=await deviceProof(request,session);
  const guard=newSessionHash?" AND EXISTS(SELECT 1 FROM shop_password_sessions WHERE token_hash=?)":"";
  const args=newSessionHash?[newSessionHash]:[];
  return [stmt(db,"DELETE FROM shop_password_sessions WHERE (token_hash=? OR expires<=unixepoch())"+guard,session,...args),
    stmt(db,"DELETE FROM shop_key_sessions WHERE token=?"+guard,device,...args)];
}
async function newSession(db,id,hash,generation) {
  const raw=b64(bytes(32)),digest=await sha(raw);
  return {raw,digest,insert:stmt(db,`INSERT INTO shop_password_sessions(token_hash,account,generation,expires)
    SELECT ?,id,generation,unixepoch()+? FROM shop_password_accounts WHERE id=? AND password_hash=? AND generation=?`,
    digest,lifetime,id,hash,generation)};
}
async function signUp(env,keys,request,input,email,idx) {
  const password=passwordOf(input.password,true);
  const name=input.name===undefined?"":input.name;
  if(typeof name!=="string" || (name!=="" && (name.trim().length<2 || name.trim().length>100))) fail("field.name");
  if(email===env.SHOP_ADMIN_EMAIL?.trim().toLowerCase() || email===bootstrap(env)?.email) fail("accountExists",409);
  const db=env.DB,id="shop-"+crypto.randomUUID(),code=b64(bytes(32));
  const [hash,encrypted,recovery]=await Promise.all([makeVerifier(password),seal(keys,id,email),sha(code)]);
  const session=await newSession(db,id,hash,1);
  const [created,issued]=await db.batch([
    stmt(db,"INSERT OR IGNORE INTO shop_password_accounts(id,email_key,sealed_email,password_hash,recovery_hash) VALUES(?,?,?,?,?)",id,idx,encrypted,hash,recovery),
    session.insert,
    stmt(db,"INSERT INTO profiles(id,data) SELECT 'u:'||id,? FROM shop_password_accounts WHERE id=? AND ?<>''",JSON.stringify({name:name.trim()}),id,name),
    stmt(db,"INSERT INTO shop_roles(account,admin,bootstrap) SELECT id,0,0 FROM shop_password_accounts WHERE id=?",id),
    // A duplicate registration must leave the caller's current login untouched.
    ...await oldCookies(request,db,session.digest)
  ]);
  if(!created.meta.changes || !issued.meta.changes) fail("accountExists",409);
  return reply({signed:true,recoveryCode:code},session.raw);
}
async function login(env,keys,request,input,email,idx,platform) {
  const db=env.DB,password=passwordOf(input.password,false),cfg=bootstrap(env);
  let row=await stmt(db,"SELECT id,password_hash,generation FROM shop_password_accounts WHERE email_key=?",idx).first();
  const boot=cfg && email===cfg.email;
  const expected=row?.password_hash || (boot?cfg.hash:null);
  if(!await verifyPassword(password,expected) || (boot && row && row.id!==cfg.account)) fail("credentials",401);
  if(!row) {
    // The operator binds a password to a specific pre-existing subject, including its passkeys and orders.
    const encrypted=await seal(keys,cfg.account,email);
    await db.batch([stmt(db,"INSERT OR IGNORE INTO shop_password_accounts(id,email_key,sealed_email,password_hash) VALUES(?,?,?,?)",cfg.account,idx,encrypted,expected),
      stmt(db,"INSERT OR IGNORE INTO shop_roles(account,admin,bootstrap) SELECT id,1,1 FROM shop_password_accounts WHERE id=? AND email_key=?",
        cfg.account,idx)]);
    row=await stmt(db,"SELECT id,password_hash,generation FROM shop_password_accounts WHERE email_key=?",idx).first();
    if(row?.id!==cfg.account || row.password_hash!==expected) fail("credentials",401);
  }
  const session=await newSession(db,row.id,expected,row.generation);
  const [issued]=await db.batch([session.insert,...await oldCookies(request,db,session.digest)]);
  if(!issued.meta.changes) fail("credentials",401);
  const info=await stmt(db,`SELECT EXISTS(SELECT 1 FROM shop_roles WHERE account=? AND admin=1) AS admin,
    EXISTS(SELECT 1 FROM shop_authenticators WHERE account=?) AS enrolled`,row.id,row.id).first();
  const keyRequired=info.enrolled?"verify":info.admin?"enroll":null;
  const ownerSetup=keyRequired==="enroll" && !(boot && cfg.account===row.id && platform?.id===row.id && platform?.email?.toLowerCase()===email);
  const result={signed:true};
  if(keyRequired) result.keyRequired=keyRequired;
  if(ownerSetup) result.ownerSetup=true;
  return reply(result,session.raw);
}

async function rotateRecovery(env,request,input) {
  const db=env.DB;
  const session=await requestSession(request);
  if(!session) fail("login",401);
  const account=await stmt(db,`SELECT a.id,a.email_key,a.password_hash,a.generation,a.recovery_hash,
    EXISTS(SELECT 1 FROM shop_roles WHERE account=a.id AND admin=1) AS admin`+validSession,session).first();
  if(!account) fail("login",401);
  await throttle(db,await accountKeys(env),request,"account.recovery.rotate",account.email_key);
  const proof=await deviceProof(request,session);
  const keys=await keyState(db,{id:account.id,deviceProof:proof});
  if((account.admin || keys.count) && (!keys.count || !keys.verified)) fail("passkeyPending",403);
  if(!await verifyPassword(passwordOf(input.password,false),account.password_hash)) fail("credentials",401);

  // The KDF yields. Recheck session, role, device and previous code together at the write.
  const next=b64(bytes(32)),digest=await sha(next);
  const result=await stmt(db,`UPDATE shop_password_accounts AS a SET recovery_hash=?
    WHERE id=? AND generation=? AND recovery_hash IS ?
    AND EXISTS(SELECT 1 FROM shop_password_sessions s WHERE s.token_hash=? AND s.account=a.id
      AND s.generation=a.generation AND s.expires>unixepoch())
    AND ((NOT EXISTS(SELECT 1 FROM shop_roles WHERE account=a.id AND admin=1)
      AND NOT EXISTS(SELECT 1 FROM shop_authenticators WHERE account=a.id))
      OR (EXISTS(SELECT 1 FROM shop_authenticators WHERE account=a.id)
      AND EXISTS(SELECT 1 FROM shop_key_sessions WHERE account=a.id AND token=? AND expires>unixepoch())))`,
    digest,account.id,account.generation,account.recovery_hash,session,proof).run();
  if(!result.meta.changes) fail("busy",409);
  return reply({recoveryCode:next});
}

export const resetMailReady = env => typeof env.RGL_RESEND_API_KEY==="string" && !!env.RGL_RESEND_API_KEY &&
  typeof env.RGL_MAIL_FROM==="string" && !!env.RGL_MAIL_FROM;
async function resetRequest(env,email,idx,input,{origin,waitUntil}) {
  if(!resetMailReady(env)) fail("mailUnavailable",503);
  const db=env.DB, token=b64(bytes(32)), digest=await sha(token);
  const [created]=await db.batch([
    stmt(db,`INSERT INTO shop_password_resets(token_hash,account,generation,expires) SELECT ?,id,generation,unixepoch()+3600
      FROM shop_password_accounts WHERE email_key=?`,digest,idx),
    stmt(db,"DELETE FROM shop_password_resets WHERE expires<=unixepoch()")
  ]);
  if(created.meta.changes) {
    const lang=Object.hasOwn(resetPaths,input.lang)?input.lang:"en";
    const [subject,intro]=mailCopy[lang];
    const url=origin+"/"+lang+"/"+resetPaths[lang]+"#"+token;
    const delivery=(async()=>{
      try {
        const response=await fetch("https://api.resend.com/emails",{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
          headers:{"Authorization":"Bearer "+env.RGL_RESEND_API_KEY,"Content-Type":"application/json"},
          body:JSON.stringify({from:env.RGL_MAIL_FROM,to:[email],subject,text:intro+"\n\n"+url})});
        if(response.ok) return;
      } catch {}
      await stmt(db,"DELETE FROM shop_password_resets WHERE token_hash=?",digest).run();
      console.warn("Shop password recovery email delivery failed");
    })();
    if(waitUntil) waitUntil(delivery); else await delivery;
  }
  return reply({sent:true});
}

async function resetComplete(env,input,idx) {
  const password=passwordOf(input.password,true),db=env.DB;
  const byLink=typeof input.token==="string";
  const secret=byLink?input.token:input.recoveryCode;
  if(typeof secret!=="string" || !tokenFormat.test(secret)) fail("recoveryInvalid");
  const proof=await sha(secret);
  const guard=byLink?`EXISTS(SELECT 1 FROM shop_password_resets t WHERE t.token_hash=? AND t.account=a.id
    AND t.generation=a.generation AND t.expires>unixepoch())`:"a.email_key=? AND a.recovery_hash=?";
  const params=byLink?[proof]:[idx,proof];
  const row=await stmt(db,"SELECT a.id,a.generation FROM shop_password_accounts a WHERE "+guard,...params).first();
  if(!row) fail("recoveryInvalid");
  const code=b64(bytes(32)),recovery=await sha(code),hash=await makeVerifier(password);
  const changed=`EXISTS(SELECT 1 FROM shop_password_accounts WHERE id=? AND recovery_hash=?)`;
  const [updated]=await db.batch([
    stmt(db,`UPDATE shop_password_accounts AS a SET password_hash=?,recovery_hash=?,generation=generation+1 WHERE id=? AND generation=? AND `+guard,
      hash,recovery,row.id,row.generation,...params),
    ...["shop_password_sessions","shop_password_resets","shop_key_sessions","shop_key_challenges"].map(table=>
      stmt(db,"DELETE FROM "+table+" WHERE account=? AND "+changed,row.id,row.id,recovery))
  ]);
  if(updated.meta.changes!==1) fail("recoveryInvalid");
  return reply({reset:true,recoveryCode:code},"");
}

export async function handleShopAuth(env,request,name,input,options={}) {
  if(request.method!=="POST") fail("method",405);
  const actual=new URL(request.url).origin;
  if(!options.origin || !actual.startsWith("https://") || options.origin!==actual ||
     (request.headers.has("origin") && request.headers.get("origin")!==actual) ||
     request.headers.get("sec-fetch-site")==="cross-site") fail("origin",403);
  if(request.headers.get("Content-Type")?.split(";",1)[0].trim().toLowerCase()!=="application/json" ||
     !input || typeof input!=="object" || Array.isArray(input)) fail("form");
  if(name==="account.logout") {
    await env.DB.batch(await oldCookies(request,env.DB));
    return reply({signed:false},"");
  }
  if(name==="account.recovery.rotate") return rotateRecovery(env,request,input);
  if(!Object.hasOwn(limits,name)) fail("missing",404);
  const byToken=name==="password.reset.complete" && typeof input.token==="string";
  const email=byToken?"":emailOf(input.email);
  const keys=await accountKeys(env), idx=email?await indexOf(keys,"email",email):"";
  await throttle(env.DB,keys,request,name,byToken?(tokenFormat.test(input.token)?input.token:"invalid"):idx);
  if(name==="account.register") return signUp(env,keys,request,input,email,idx);
  if(name==="account.login") return login(env,keys,request,input,email,idx,options.platformPrincipal);
  if(name==="password.reset.request") return resetRequest(env,email,idx,input,options);
  return resetComplete(env,input,idx);
}
