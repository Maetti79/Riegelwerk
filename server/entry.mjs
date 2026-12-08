import {handleShopAuth, readShopSession, resetMailReady, shopSessionActive} from "./shop-passwords.mjs";
import {deviceProof, hostedKeyAction, keyOrigin} from "./hosted-passkeys.mjs";
import {seoConfig, seoHead, seoRobots, seoSitemap} from "./seo.mjs";
import {elementInspector, elementRpc} from "./elements.mjs";
import { accessIdentity } from "./access.mjs";
import { applicationJobs } from "./extensions.mjs";
import { componentPage } from "../public/components.js";
import { assetResponse } from "./public-assets.mjs";
import { compile, runtime } from "../framework/language.mjs";
import { httpContext } from "../framework/http.mjs";
import {languages, preferredLanguage} from "../framework/i18n.mjs";
import { router, pageHeaders } from "../framework/router.mjs";
import { resolveWatch } from "../framework/watch.mjs";
import { files, fail } from "../framework/storage.mjs";
import { readBytes } from "../framework/network.mjs";
import {pageAccess} from "./page-data.mjs";
import { makeShop, reapGuestCarts } from "./shop.mjs";
import { view, esc, designVars } from "../public/views.js";
import { icon } from "../public/icons.js";
import { assets, assetVersion, shopViews, uiContextPath, shopSource, jobSource, jobRegistry, viewSource, httpSource, catalogSeed, designDefault, shopRoutes, shopMessages } from "./assets.generated.mjs";
const compiled = compile(shopSource),
  routes = router(shopRoutes),
  peers = new Set();
const compiledJobs = compile(jobSource);
export function shopJobs(env) { return applicationJobs(env,compiledJobs,jobRegistry); }
const viewProgram = compile(viewSource),
  httpProgram = compile(httpSource);
const inspectElement = elementInspector([
  {path:"shop/views.rgl", lines:viewSource.split(/\r?\n/), program:viewProgram},
  {path:"shop/shop.rgl", lines:shopSource.split(/\r?\n/), program:compiled}
], shopMessages);
const adminActions = new Map([
  ["admin.dashboard","dashboard"],["admin.customers","customers"],["admin.customer","customerDetail"],
  ["admin.order","orderDetail"],["admin.products","adminProducts"]
]);
const actions = new Set(["state", "cart", "checkout", "register", "admin", "product", "design", "orderStatus", "exportCatalog", "jobStatus", "dashboard", "customers", "orderDetail", "customerDetail", "adminProducts", "demo.voucher", "checkout.quote", "profile.addresses"]);
export const hostedActionNames = () => [...actions];
export const hostedApiAliases = () => [...adminActions.keys()];
const commerceMethods = new Map([["demo.voucher","demoVoucher"],["checkout.quote","quote"],["profile.addresses","addresses"]]);
const json = (value, status = 200) => Response.json(value, {
  status,
  headers: {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff"
  }
});
function safely(error) {
  return {
    error: error.code || "internal",
    status: error.status || 500
  };
}
async function actionBody(req) {
  const maxBytes = 65536;
  if (Number(req.headers.get("content-length")) > maxBytes) fail("form", 413);
  const reader = req.body?.getReader();
  if (!reader) fail("form", 400);
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (value.byteLength > maxBytes - length) {
        void reader.cancel().catch(() => {});
        fail("form", 413);
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const msg = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes.subarray(0, length)));
    if (msg && typeof msg === "object" && !Array.isArray(msg)) return msg;
  } catch {}
  fail("form", 400);
}
const authPrefix = "/api/v1/actions/";
const credentialActions = new Set(["account.register", "account.login", "account.logout", "account.recovery.rotate", "password.reset.request", "password.reset.complete"]);

// A platform identity can authorize the owner's first device. The shop session identifies all shoppers.
export async function resolveShopPrincipal(env, req, provider, shopAuth) {
  if (!shopAuth) return provider;
  const session = await readShopSession(env, req);
  if (!session) return null;
  const ownerProof = Boolean(provider?.id && provider.id === session.id && provider.email &&
    provider.email.trim().toLowerCase() === session.email.toLowerCase());
  return {...session, ownerProof};
}
function ident(req, principal) {
  const cookie = req.headers.get("cookie") || "";
  const current = /(?:^|; *)rgl_guest=([a-f0-9-]{36})(?:;|$)/.exec(cookie);
  const match = current || /(?:^|; *)wa_guest=([a-f0-9-]{36})(?:;|$)/.exec(cookie);
  return {
    id: principal?.id || "",
    email: principal?.email || "",
    expires: principal?.expires || null,
    ...(principal?.shopSession ? {shopSession:principal.shopSession, ownerProof:principal.ownerProof === true} : {}),
    guest: match?.[1] || crypto.randomUUID(),
    source: req.headers.get("CF-Connecting-IP") || "local",
    fresh: !current
  };
}
function checkOrigin(req) {
  const h = req.headers.get("origin");
  if (h && h !== new URL(req.url).origin) fail("origin", 403);
}
function cookies(headers, who, lang, req) {
  if (who.fresh) headers.append("Set-Cookie", "rgl_guest=" + who.guest + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000" + (new URL(req.url).protocol === "https:" ? "; Secure" : ""));
  const remember = /(?:^|;\s*)rgl_preferences=v1\.allow(?:;|$)/.test(req.headers.get("cookie") || "");
  if (lang && remember) headers.append("Set-Cookie", "rgl_lang=" + lang + "; Path=/; SameSite=Lax; Max-Age=15552000" + (new URL(req.url).protocol === "https:" ? "; Secure" : ""));
}
async function instance(env, who, queue = shopJobs(env)) {
  if (who.shopSession && !(await shopSessionActive(env, who))) fail("login",401);
  return makeShop(env, who, compiled, catalogSeed, designDefault, queue);
}
function hub(env) {
  const binding = env.RGL_LIVE ?? env.WA_LIVE;
  return binding?.get(binding.idFromName("catalog"));
}
async function notify(env, revision, listeners) {
  if (!listeners && (env.RGL_LIVE ?? env.WA_LIVE)) {
    const response = await hub(env).fetch("https://hub.internal/revision", {method:"POST", body:JSON.stringify(revision)});
    if (!response.ok) throw Error("Live hub unavailable");
    return;
  }
  await Promise.all([...(listeners || peers)].map(send => send({revision})));
}
async function invokeAction(env, who, name, input, onJobs, listeners) {
  if (!actions.has(name)) fail("missing", 404);
  const queue = shopJobs(env);
  let jobsUsed = false;
  const shop = await instance(env, who, {
    async enqueue(...args) {
      const id = await queue.enqueue(...args);
      jobsUsed = true;
      return id;
    },
    async get(id) {
      const job = await queue.get(id);
      if (job?.state === "queued" || job?.state === "running") jobsUsed = true;
      return job;
    }
  });
  const method = name === "checkout" && input?.demo === true ? "demoOrder" : (commerceMethods.get(name) ?? name);
  const value = await shop.call(method, ["state", "admin"].includes(name) ? [] : [input]);
  if (jobsUsed) {
    const work = queue.drain();
    if (onJobs) onJobs(work);
    else await work;
  }
  if (["product", "design"].includes(name)) {
    const revision = await shop.revision();
    await notify(env, revision, listeners).catch(e => console.error("Live revision:", e.message));
  }
  return {
    value,
    commands: shop.commands
  };
}
function checkLiveCapacity(who, listeners) {
  const source = who.source || "local";
  if (listeners.size >= 256 || [...listeners].filter(item => item.source === source).length >= 12)
    fail("busy", 429);
}
export function attachLive(env, who, send, subscribe, close, onJobs, listeners = peers) {
  let field = null,
    lastValue;
  const source = who.source || "local";
  let timer, closed = false;
  function cleanup() {
    closed = true;
    clearTimeout(timer);
    listeners.delete(broadcast);
  }
  function stop() {
    if (!closed) {
      cleanup();
      close();
    }
  }
  function armTimer() {
    clearTimeout(timer);
    const ttl = who.expires ? Math.max(0, who.expires - Date.now()) : Infinity;
    timer = setTimeout(stop, Math.min(120000, ttl));
    timer.unref?.();
  }
  function expired() {
    if (who.expires && who.expires <= Date.now()) stop();
    return closed;
  }
  async function push(revision) {
    if (expired()) return;
    if (field) {
      const cmd = await resolveWatch(await instance(env, who), field);
      if (cmd && cmd.value !== lastValue) {
        lastValue = cmd.value;
        send({
          type: "commands",
          commands: [cmd]
        });
      }
    }
    if (revision !== undefined) send({
      type: "revision",
      revision
    });
  }
  const broadcast = m => push(m.revision).catch(stop);
  broadcast.source = source;
  listeners.add(broadcast);
  armTimer();
  let chain = Promise.resolve(),
    backlog = 0;
  subscribe(raw => {
    if (expired()) return;
    if (typeof raw !== "string" || raw.length > 65536 || backlog >= 24) {
      stop();
      return;
    }
    armTimer();
    backlog++;
    chain = chain.then(async () => {
      if (expired()) return;
      let m;
      try {
        m = JSON.parse(raw);
        if (m.type === "sync") return push(await (await instance(env, who)).revision());
        if (m.type === "watch") {
          field = m.field;
          lastValue = undefined;
          return push();
        }
        if (m.type !== "action" || !Number.isSafeInteger(m.seq)) fail("form");
        let background;
        const result = await invokeAction(env, who, m.name, m.input, work => {
          background = work;
          onJobs?.(work);
        }, listeners);
        send({type: "result", seq: m.seq, result});
        await background?.catch(error => console.error("Job runner:", error.message));
      } catch (e) {
        if (!e.code) console.error("Live action failed", e.message);
        send({
          type: "result",
          seq: m?.seq,
          error: safely(e).error
        });
      }
    }).catch(stop).finally(() => backlog--);
  });
  return cleanup;
}
export function localLive(env, req, send, subscribe, close, principal = null) {
  checkOrigin(req);
  const who = ident(req, principal);
  if(who.id)who.deviceProof=deviceProof(req,who.shopSession);
  checkLiveCapacity(who, peers);
  return attachLive(env, who, send, subscribe, close);
}
const assetBase = "/v/" + assetVersion;
function html(page, nonce) {
  const uiContext = assetBase + uiContextPath;
  const context = {...page, assetBase, routes:shopRoutes, views:shopViews, messages:shopMessages, baseDesign:designDefault};
  const v = view(context, componentPage),
    state = JSON.stringify({...page, assetBase, uiContext}).replace(/</g, "\\u003c"),
    head = seoHead(page, shopRoutes, shopMessages, page.seo, page.status, nonce);
  const styles = Object.entries(designVars(context.state.design)).map(([k, x]) => k + ":" + x).join(";");
  return '<!doctype html><html lang="' + context.route.lang + '" style="' + esc(styles) + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="' + esc(context.state.design.paper) + '">' + head + '<link rel="preload" as="fetch" crossorigin href="' + uiContext + '"><link rel="icon" href="/v/' + assetVersion + '/ui/riegelwerk-mark.svg"><link rel="stylesheet" href="/v/' + assetVersion + '/ui/framework.css?v=' + assetVersion + '"><link rel="stylesheet" href="/v/' + assetVersion + '/ui/shop.css?v=' + assetVersion + '"><link rel="stylesheet" href="/v/' + assetVersion + '/ui/riegelwerk.css"><script nonce="' + nonce + '" src="/v/' + assetVersion + '/ui/theme.js"></script></head><body><a class="skip" href="#main">' + v.t("skip") + '</a><div id="shop">' + v.header() + '<main id="main" tabindex="-1">' + v.content() + '</main>' + v.footer() + '</div><dialog class="window" id="window"><header><h2 data-window-title></h2><button class="icon-button" data-window-close aria-label="' + v.t("close") + '">' + icon("close") + '</button></header><div class="window-body" data-window-body></div></dialog><div class="notice" role="status" id="notice" hidden></div><div class="loading-overlay" id="loading" role="status" aria-label="' + v.t("loading") + '" hidden><span class="spinner"></span></div><script type="application/json" id="initial-state">' + state + '</script><script nonce="' + nonce + '" type="module" src="/v/' + assetVersion + '/ui/app.js?v=' + assetVersion + '"></script></body></html>';
}
export function upgradeLive(env, who, ctx, listeners = peers) {
  try {
    checkLiveCapacity(who, listeners);
  } catch (error) {
    return json({error: safely(error).error}, safely(error).status);
  }
  const pair = new WebSocketPair();
  const server = pair[1];
  server.accept();
  const cleanup = attachLive(env, who,
    message => server.send(JSON.stringify(message)),
    handler => server.addEventListener("message", event => handler(event.data)),
    () => server.close(1008), ctx?.waitUntil?.bind(ctx), listeners);
  server.addEventListener("close", cleanup);
  server.addEventListener("error", cleanup);
  return new Response(null, {status:101, webSocket:pair[0]});
}
export async function workerFetch(req, env, ctx) {
  try {
    return await serveRequest(req, env, ctx, await accessIdentity(req, env));
  } catch (e) {
    return json({error: safely(e).error}, safely(e).status);
  }
}
export async function serveRequest(req, env, ctx, principal, siteSeo) {
  try {
    const url = new URL(req.url);
    const versioned = url.pathname.startsWith(assetBase + "/");
    const path = versioned ? url.pathname.slice(assetBase.length) : url.pathname;
    if (Object.hasOwn(assets, path) && (req.method === "GET" || req.method === "HEAD"))
      return assetResponse(req, path, assets[path], versioned || path === uiContextPath);
    if (versioned) return json({error:"missing"}, 404);
    const seo = siteSeo || seoConfig((env.RGL_SEO_ORIGIN ?? env.WA_SEO_ORIGIN) || (env.RGL_PUBLIC_ORIGIN ?? env.WA_PUBLIC_ORIGIN), env.RGL_SEO_INDEX ?? env.WA_SEO_INDEX, env.RGL_SEO_OFFERS ?? env.WA_SEO_OFFERS);
    if ((req.method === "GET" || req.method === "HEAD") && (path === "/robots.txt" || path === "/sitemap.xml")) {
      let body, type;
      if (path === "/robots.txt") { body = seoRobots(seo); type = "text/plain"; }
      else {
        if (!seo.index) return json({error:"missing"},404);
        const part = url.searchParams.get("p");
        if (url.search && (url.searchParams.size !== 1 || !/^[1-9][0-9]*$/.test(part || ""))) return json({error:"missing"},404);
        await instance(env,{id:null,email:"",guest:"",source:""});
        const rows = await env.DB.prepare("SELECT id FROM products WHERE json_extract(data,'$.active')=1 ORDER BY id").bind().all();
        body = seoSitemap(shopRoutes,rows.results.map(p=>({id:p.id,active:true})),seo,Number(part||0));
        if (!body) return json({error:"missing"},404);
        type = "application/xml";
      }
      return new Response(req.method === "HEAD" ? null : body,{headers:{"Content-Type":type+"; charset=utf-8","Cache-Control":"no-cache","X-Content-Type-Options":"nosniff"}});
    }
    const shopAuth = siteSeo?.shopAuth === true || env.RGL_SHOP_AUTH === "password";
    const who = ident(req, await resolveShopPrincipal(env, req, principal, shopAuth));
    if (who.id) who.deviceProof = await deviceProof(req,who.shopSession);
    const passkeyOrigin=keyOrigin(siteSeo?.origin || env.RGL_PUBLIC_ORIGIN || env.WA_PUBLIC_ORIGIN || env.RGL_SEO_ORIGIN);
    const trustedKeys=passkeyOrigin===url.origin ? passkeyOrigin : "";
    if (shopAuth && path.startsWith(authPrefix) && credentialActions.has(path.slice(authPrefix.length))) {
      if (req.method !== "POST") return json({error:"method"},405);
      const sender = req.headers.get("Origin");
      if (!trustedKeys || (sender && sender !== trustedKeys) || req.headers.get("Sec-Fetch-Site") === "cross-site")
        fail("origin",403);
      if (req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") fail("form",415);
      return await handleShopAuth(env,req,path.slice(authPrefix.length),await actionBody(req),{origin:trustedKeys,platformPrincipal:principal,guest:who.guest,waitUntil:ctx?.waitUntil?.bind(ctx)});
    }
    if(path.startsWith("/api/account/keys/")) {
      if(req.method!=="POST")return json({error:"method"},405);
      const parts=path.split("/");
      if(parts.length!==6)return json({error:"missing"},404);
      return await hostedKeyAction(env,who,req,trustedKeys,parts[4],parts[5],await actionBody(req));
    }
    if (path === "/" && req.method === "GET") {
      const cookie = req.headers.get("cookie") || "";
      const preferences = /(?:^|;\s*)rgl_preferences=v1\.allow(?:;|$)/.test(cookie);
      const saved = preferences && (/(?:^|;\s*)rgl_lang=([a-z]{2})(?:;|$)/.exec(cookie)?.[1] ||
        /(?:^|;\s*)wa_lang=([a-z]{2})(?:;|$)/.exec(cookie)?.[1]);
      const lang = languages.includes(saved) ? saved : preferredLanguage(req.headers.get("Accept-Language"));
      return new Response(null, {
        status: 302,
        headers: {
          Location: "/" + lang + url.search,
          "Cache-Control": "private, no-store",
          "Vary": "Accept-Language, Cookie"
        }
      });
    }
    if (url.pathname === "/mcp" || url.pathname === "/api/v1/actions/element.inspect" ||
        url.pathname === "/api/v1/actions/element.list") {
      if (req.method !== "POST") return new Response(null,{status:405,headers:{Allow:"POST"}});
      checkOrigin(req);
      const body = await actionBody(req);
      if (url.pathname === "/mcp") {
        const result = elementRpc(body, inspectElement);
        return result ? json(result) : new Response(null,{status:202});
      }
      return json({value:inspectElement(url.pathname.split("/").pop(),body),commands:[]});
    }
    if (path === "/live") {
      checkOrigin(req);
      if ((req.headers.get("upgrade") || "").toLowerCase() !== "websocket") return json({
        error: "upgrade"
      }, 426);
      if (env.RGL_LIVE ?? env.WA_LIVE) {
        return hub(env).fetch("https://hub.internal/connect", {headers:{
          Upgrade:"websocket", "rgl-session":encodeURIComponent(JSON.stringify(who))
        }});
      }
      return upgradeLive(env, who, ctx);
    }
    if (path.startsWith("/media/") && req.method === "GET") {
      const name = path.slice(7);
      if (!/^[a-f0-9-]{36}\.(png|jpeg|webp)$/.test(name)) fail("missing", 404);
      const f = await files(env.BUCKET).read(name);
      if (!f) fail("missing", 404);
      return new Response(f.body, {
        headers: {
          "Content-Type": f.httpMetadata.contentType,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public,max-age=31536000,immutable"
        }
      });
    }
    if(path.startsWith("/api/exports/") && req.method==="GET") {
      const id=path.slice("/api/exports/".length);
      if(!/^[a-f0-9-]{36}$/.test(id))fail("missing",404);
      const shop=await instance(env,who);
      if(!shop.admin)fail("adminOnly",403);
      const job=await shopJobs(env).get(id);
      if(job?.state!=="done"||job.name!=="catalog.export")fail("missing",404);
      const object=await files(env.BUCKET).read(job.result.path);
      if(!object)fail("missing",404);
      return new Response(object.body,{headers:{"Content-Type":"application/zip","Content-Disposition":'attachment; filename="riegelwerk-catalog.zip"',"Cache-Control":"private, no-store"}});
    }
    if (path === "/api/revision" && req.method === "GET") return json({
      revision: await (await instance(env, who)).revision()
    });
    const snapshot = req.method === "GET" && path.startsWith("/api/page/") && languages.includes(path.split("/")[3]);
    if (path.startsWith("/api/") && !snapshot) {
      if (req.method !== "POST") return json({
        error: "method"
      }, 405);
      checkOrigin(req);
      const operation = path.startsWith("/api/v1/actions/") ? adminActions.get(path.slice("/api/v1/actions/".length)) : null;
      if (operation) {
        const input = await actionBody(req);
        if (!input || typeof input !== "object" || Array.isArray(input)) fail("form", 400);
        return json(await invokeAction(env, who, operation, input, ctx?.waitUntil?.bind(ctx)));
      }
      if (path === "/api/action") {
        const {name, input} = await actionBody(req);
        const result = await invokeAction(env, who, name, input, ctx?.waitUntil?.bind(ctx));
        const res=json({result});
        cookies(res.headers, who, null, req);
        return res;
      }
      if (path === "/api/upload") {
        if (Number(req.headers.get("content-length")) > 2200000) fail("image", 413);
        const shop = await instance(env, who);
        if (!shop.admin) fail("adminOnly", 403);
        const contentType = req.headers.get("content-type") || "";
        if (!/^multipart\/form-data\s*;/i.test(contentType)) fail("image",415);
        let uploadBytes;
        try { uploadBytes = await readBytes(req.body,2200000); }
        catch { fail("image",413); }
        let data;
        try { data = await new Response(uploadBytes,{headers:{"Content-Type":contentType}}).formData(); }
        catch { fail("image",400); }
        return json({
          path: await shop.call("upload", [data.get("file")])
        });
      }
      return json({
        error: "missing"
      }, 404);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return json({
      error: "method"
    }, 405);
    const pagePath = snapshot ? path.slice("/api/page".length) : path;
    const route = routes.match(pagePath) || {
      name:"missing", lang:languages.includes(pagePath.split("/")[1]) ? pagePath.split("/")[1] : "de", params:{},
      headers:{"Cache-Control":"private, no-store"}
    };
    if (!snapshot && !who.id && pageAccess(route.name,false,false) === 401) {
      // The target comes from a matched route, never from a client-supplied return URL.
      const login = routes.link("login",route.lang) + "?next=" + encodeURIComponent(routes.link(route.name,route.lang));
      return new Response(null,{status:302, headers:{"Location":login, "Cache-Control":"private, no-store", "Vary":"Cookie"}});
    }
    const shop = await instance(env,who);
    const query = Object.fromEntries(url.searchParams);
    if (!shop.unlocked && ["receipt","checkout","addresses","register",...(shop.role?["admin","editor","merchant"]:[])].includes(route.name)) {
      if(snapshot)return json({error:"passkeyPending"},403);
      const next = route.name === "receipt" ? routes.link(route.name,route.lang,route.params) : route.name;
      const params = new URLSearchParams({next});
      if (query.currency === "USD") params.set("currency", "USD");
      return new Response(null,{status:303,headers:{Location:routes.link("account",route.lang)+"?"+params,"Cache-Control":"private, no-store"}});
    }
    const page = await shop.page(route,query,shopMessages);
    if (shopAuth) {
      page.state.shopAuth = true;
      page.state.resetMail = resetMailReady(env);
    } else if (siteSeo?.chatgptAuth === true) page.state.chatgptAuth = true;
    if(route.name==="account" && passkeyOrigin){
      page.state.passkeyOrigin=passkeyOrigin;
      if (who.id && trustedKeys) {
        page.state.hostedKeys = {...shop.keys};
        if (shopAuth) page.state.recoveryAllowed = shop.unlocked;
        if (shopAuth && shop.role && !shop.keys.count) {
          page.state.hostedKeys.ownerSetup = !who.ownerProof;
          if (!who.ownerProof && siteSeo?.ownerSignIn === true)
            page.state.hostedKeys.setupURL = "/signin-with-chatgpt?return_to=" + encodeURIComponent(routes.link("account",route.lang));
        }
      }
    }
    const state = page.state;
    let status = page.status;
    if (snapshot) {
      const out = json(page,status);
      cookies(out.headers,who,null,req);
      return out;
    }
    // The hosting edge reads the document nonce when it inserts its detection script.
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
    const headers = pageHeaders(route, {
      "Content-Security-Policy": "default-src 'self'; script-src 'self' 'nonce-" + nonce + "'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'self'"
    });
    const http = httpContext(req, headers, status);
    const vm = runtime(httpProgram, {
      http: http.operations
    });
    await vm.invoke(await vm.object("PageHeaders", []), "apply", [route.name, route.lang]);
    status = http.status;
    cookies(headers, who, route.lang, req);
    headers.set("Cache-Control", "private, no-store");
    return new Response(req.method === "HEAD" ? null : html({
      seo, status, route, state, query, scoped:true, management:null
    }, nonce), {
      status,
      headers
    });
  } catch (e) {
    if (!e.code) console.error("Request failed", e.message);
    const error = safely(e);
    return json({
      error: error.error
    }, error.status);
  }
}
export default {
  fetch: workerFetch,
  scheduled(event,env,ctx){ctx.waitUntil(Promise.all([shopJobs(env).drain(), reapGuestCarts(env.DB)]));}
};
