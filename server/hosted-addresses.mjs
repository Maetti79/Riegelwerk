import {fail} from "../framework/storage.mjs";

const codec = new TextEncoder();
const limits = {name:100,street:150,city:90,postal:14,country:2};

function address(value) {
  const result = {};
  for (const [key, max] of Object.entries(limits)) {
    const field = value?.[key];
    if (typeof field !== "string" || !field.trim() || codec.encode(field).length > max ||
        /[\x00-\x1f\x7f]/u.test(field)) fail("field.address",400);
    result[key] = field.trim();
  }
  if (!/^[A-Z]{2}$/.test(result.country)) fail("field.country",400);
  return result;
}

const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const decode = value => Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")), c => c.charCodeAt(0));

export function addressBookReady(env) {
  return typeof env.RGL_PROFILE_KEY === "string" && /^[a-zA-Z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(env.RGL_PROFILE_KEY);
}

async function key(env) {
  if (!addressBookReady(env)) fail("unavailable",503);
  return crypto.subtle.importKey("raw",decode(env.RGL_PROFILE_KEY),"AES-GCM",false,["encrypt","decrypt"]);
}

function algorithm(account, iv) {
  return {name:"AES-GCM",iv,additionalData:codec.encode("riegelwerk/shop-addresses/v1/"+account)};
}

export async function saveAddresses(env, account, input) {
  if (!account) fail("login",401);
  const value = {billing:address(input?.billing),shipping:address(input?.shipping)};
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(algorithm(account,iv),await key(env),codec.encode(JSON.stringify(value)));
  const sealed = ["v1",encode(iv),encode(new Uint8Array(ciphertext))].join(".");
  await env.DB.prepare("INSERT INTO shop_addresses(account,sealed) VALUES(?,?) ON CONFLICT(account) DO UPDATE SET sealed=excluded.sealed")
    .bind(account,sealed).run();
  return value;
}

export async function readAddresses(env, account) {
  if (!account) return null;
  const row = await env.DB.prepare("SELECT sealed FROM shop_addresses WHERE account=?").bind(account).first();
  if (!row) return null;
  const encryptionKey = await key(env);
  try {
    const [version,iv,body] = row.sealed.split(".");
    if (version !== "v1") fail("unavailable",503);
    const plaintext = await crypto.subtle.decrypt(algorithm(account,decode(iv)),encryptionKey,decode(body));
    return JSON.parse(new TextDecoder().decode(plaintext));
  } catch {
    fail("unavailable",503);
  }
}
