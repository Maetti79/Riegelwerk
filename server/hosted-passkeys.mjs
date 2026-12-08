import {generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse} from "@simplewebauthn/server";
import {fail} from "../framework/storage.mjs";

const codec = new TextEncoder();
const keyAlgorithms = [-7, -257]; // ES256 and RS256, for both registration options and verification.
const temporary = bytes => Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
const random = () => temporary(crypto.getRandomValues(new Uint8Array(32)));
const digest = async s => temporary(new Uint8Array(await crypto.subtle.digest("SHA-256",codec.encode(s))));
const base64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/g,"");
const bytes = s => Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")), c=>c.charCodeAt(0));
const safeToken = s => typeof s === "string" && /^[A-Za-z0-9_-]{1,2048}$/.test(s);
export function keyOrigin(expected) {
  try {
    const url=new URL(expected);
    return url.protocol==="https:" && !url.username && !url.password ? url.origin : "";
  } catch {return "";}
}
export async function accountRole(env,who) {
  if (!who.id) return false;
  const row=await env.DB.prepare("SELECT admin FROM shop_roles WHERE account=?").bind(who.id).first();
  if (row) return row.admin===1;
  if (who.shopSession || !env.SHOP_ADMIN_EMAIL || !who.email || who.email.toLowerCase()!==env.SHOP_ADMIN_EMAIL.toLowerCase()) return false;
  // Both entry points authenticate the principal before invoking shop code. Pin the
  // bootstrap grant to its provider subject. Revoking the account flag is persistent.
  await env.DB.prepare("INSERT OR IGNORE INTO shop_roles(account,admin,bootstrap) VALUES(?,1,1)").bind(who.id).run();
  const flag=await env.DB.prepare("SELECT admin FROM shop_roles WHERE account=?").bind(who.id).first();
  return flag?.admin===1;
}
function sessionDigest(value, session) {
  return digest(session ? "riegelwerk/shop-session/v1/" + session + "/" + value : value);
}
export async function deviceProof(req, session) {
  const token=/(?:^|;\s*)__Host-rgl_device=([0-9a-f]{64})(?:;|$)/.exec(req.headers.get("cookie")||"")?.[1];
  return token ? sessionDigest(token,session) : "";
}
export async function keyState(db,who) {
  if(!who.id)return {count:0,verified:false};
  const row=await db.prepare("SELECT (SELECT count(*) FROM shop_authenticators WHERE account=?) AS n, EXISTS(SELECT 1 FROM shop_key_sessions WHERE account=? AND token=? AND expires>unixepoch()) AS ok")
    .bind(who.id,who.id,(await who.deviceProof)||"").first();
  return {count:row.n,verified:Boolean(row.ok)};
}
export async function hostedKeyAction(env,who,req,origin,kind,step,body) {
  if(!who.id) fail("login",401);
  if(!origin || req.headers.get("origin")!==origin)fail("origin",403);
  if(!["register","verify"].includes(kind)||!["options","finish"].includes(step))fail("missing",404);
  const rpID=new URL(origin).hostname, db=env.DB;
  const status=await keyState(db,who);
  if (kind === "register" && who.shopSession && !status.count && !who.ownerProof && await accountRole(env,who))
    fail("passkeyPending",403);
  if(kind==="register" && status.count && !status.verified)fail("passkeyPending",403);
  if(kind==="register" && status.count>=8)fail("busy",409);
  if(kind==="verify" && !status.count)fail("passkeyUnavailable",409);
  if(step==="options"){
    const rows=(await db.prepare("SELECT id FROM shop_authenticators WHERE account=? ORDER BY id LIMIT 8").bind(who.id).all()).results;
    const ids=rows.map(({id})=>({id}));
    const handle=new Uint8Array(await crypto.subtle.digest("SHA-256",codec.encode("riegelwerk/passkey/"+who.id)));
    const publicKey= kind==="register" ? await generateRegistrationOptions({rpName:"Riegelwerk",rpID,userID:handle,userName:who.email||"Shop account",
      attestationType:"none",excludeCredentials:ids,supportedAlgorithmIDs:keyAlgorithms,authenticatorSelection:{residentKey:"preferred",userVerification:"required"}})
      : await generateAuthenticationOptions({rpID,allowCredentials:ids,userVerification:"required"});
    const ticket=random();
    const batch=await db.batch([
      db.prepare("DELETE FROM shop_key_challenges WHERE expires<=unixepoch()").bind(),
      db.prepare("DELETE FROM shop_key_sessions WHERE expires<=unixepoch()").bind(),
      db.prepare("INSERT INTO shop_key_challenges SELECT ?,?,?,?,unixepoch()+180 WHERE (SELECT count(*) FROM shop_key_challenges WHERE account=?)<12")
        .bind(who.shopSession ? await sessionDigest(ticket,who.shopSession) : ticket,who.id,kind,publicKey.challenge,who.id)]);
    if(batch[2].meta.changes!==1)fail("busy",429);
    return Response.json({ticket,publicKey},{headers:{"Cache-Control":"private, no-store"}});
  }
  if(!/^[a-f0-9]{64}$/.test(body?.ticket??"") || !safeToken(body?.credential?.id) || body.credential.type!=="public-key")fail("passkeyFailed",400);
  const q=await db.prepare("DELETE FROM shop_key_challenges WHERE ticket=? AND account=? AND kind=? AND expires>unixepoch() RETURNING challenge")
    .bind(who.shopSession ? await sessionDigest(body.ticket,who.shopSession) : body.ticket,who.id,kind).first();
  if(!q)fail("passkeyFailed",401);
  const common={response:body.credential,expectedChallenge:q.challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true};
  if(kind==="register"){
    const r=await verifyRegistrationResponse({...common,supportedAlgorithmIDs:keyAlgorithms}).catch(()=>null);
    if(!r?.verified || !r.registrationInfo)fail("passkeyFailed",401);
    const k=r.registrationInfo.credential;
    const add=await db.prepare("INSERT OR IGNORE INTO shop_authenticators SELECT ?,?,?,? WHERE (SELECT count(*) FROM shop_authenticators WHERE account=?) < ?")
      .bind(k.id,who.id,base64(k.publicKey),k.counter,who.id,status.verified?8:1).run();
    if(add.meta.changes!==1)fail("passkeyFailed",409);
  } else {
    const row=await db.prepare("SELECT id,public_key,counter FROM shop_authenticators WHERE account=? AND id=?").bind(who.id,body.credential.id).first();
    if(!row)fail("passkeyFailed",401);
    const r=await verifyAuthenticationResponse({...common,credential:{id:row.id,publicKey:bytes(row.public_key),counter:row.counter}}).catch(()=>null);
    if(!r?.verified)fail("passkeyFailed",401);
    const change=await db.prepare("UPDATE shop_authenticators SET counter=? WHERE account=? AND id=? AND counter=?")
      .bind(r.authenticationInfo.newCounter,who.id,row.id,row.counter).run();
    if(change.meta.changes!==1)fail("passkeyFailed",401);
  }
  const token=random();
  await db.prepare("INSERT INTO shop_key_sessions VALUES(?,?,unixepoch()+3600)").bind(await sessionDigest(token,who.shopSession),who.id).run();
  return Response.json({verified:true},{headers:{"Cache-Control":"private, no-store","Set-Cookie":"__Host-rgl_device="+token+"; Path=/; Max-Age=3600; Secure; HttpOnly; SameSite=Strict"}});
}
