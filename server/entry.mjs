import {elementInspector, elementRpc} from "./elements.mjs";
import { accessIdentity } from "./access.mjs";
import { applicationJobs } from "./extensions.mjs";
import { internationalize } from "../framework/i18n.mjs";
import { components, renderComponent } from "../framework/components.mjs";
import { compile, runtime } from "../framework/language.mjs";
import { httpContext } from "../framework/http.mjs";
import { router, pageHeaders } from "../framework/router.mjs";
import { resolveWatch } from "../framework/watch.mjs";
import { files, fail } from "../framework/storage.mjs";
import { makeShop, reapGuestCarts } from "./shop.mjs";
import { view, esc, designVars } from "../public/views.js";
import { icon } from "../public/icons.js";
import { assets, assetVersion, shopSource, jobSource, jobRegistry, viewSource, httpSource, catalogSeed, designDefault, shopRoutes, shopMessages } from "./assets.generated.mjs";
const compiled = compile(shopSource),
  routes = router(shopRoutes),
  peers = new Set();
const compiledJobs = compile(jobSource);
export function shopJobs(env) { return applicationJobs(env,compiledJobs,jobRegistry); }
const viewProgram = compile(viewSource),
  httpProgram = compile(httpSource);
const inspectElement = elementInspector([
  {path:"shop/views.wa", lines:viewSource.split(/\r?\n/), program:viewProgram},
  {path:"shop/shop.wa", lines:shopSource.split(/\r?\n/), program:compiled}
], shopMessages);
let cachedViews;
function contentViews() {
  if (!cachedViews) cachedViews = (async () => {
    const result = {};
    for (const lang of ["de", "en"]) {
      const vm = runtime(viewProgram, {
        ui: components(),
        i18n: {
          text: internationalize(shopMessages, lang).get
        }
      });
      const pages = {};
      for (const [target, cls, args] of [["hero", "HeroCopy", []], ["faq", "ServicePage", []], ["developers", "DeveloperPage", [false]], ["frameworkStory", "FrameworkStory", [false]], ...["imprint", "terms", "privacy"].map(name => [name, "InfoPage", [name]])]) {
        pages[target] = renderComponent(await vm.invoke(await vm.object(cls, []), "show", args));
      }
      result[lang] = pages;
    }
    return result;
  })();
  return cachedViews;
}
const actions = new Set(["state", "cart", "checkout", "register", "admin", "product", "design", "orderStatus", "exportCatalog", "jobStatus"]);
const json = (value, status = 200) => Response.json(value, {
  status,
  headers: {
    "Cache-Control": "no-store",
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
function ident(req, principal) {
  const cookie = req.headers.get("cookie") || "";
  const match = /(?:^|; *)wa_guest=([a-f0-9-]{36})(?:;|$)/.exec(cookie);
  return {
    id: principal?.id || "",
    email: principal?.email || "",
    expires: principal?.expires || null,
    guest: match?.[1] || crypto.randomUUID(),
    source: req.headers.get("CF-Connecting-IP") || "local",
    fresh: !match
  };
}
function checkOrigin(req) {
  const h = req.headers.get("origin");
  if (h && h !== new URL(req.url).origin) fail("origin", 403);
}
function cookies(headers, who, lang, req) {
  if (who.fresh) headers.append("Set-Cookie", "wa_guest=" + who.guest + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000" + (new URL(req.url).protocol === "https:" ? "; Secure" : ""));
  if (lang) headers.append("Set-Cookie", "wa_lang=" + lang + "; Path=/; SameSite=Lax; Max-Age=31536000");
}
async function instance(env, who, queue = shopJobs(env)) {
  return makeShop(env, who, compiled, catalogSeed, designDefault, queue);
}
function hub(env) {
  return env.WA_LIVE.get(env.WA_LIVE.idFromName("catalog"));
}
async function notify(env, revision, listeners) {
  if (!listeners && env.WA_LIVE) {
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
  const value = await shop.call(name, ["state", "admin"].includes(name) ? [] : [input]);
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
  checkLiveCapacity(who, peers);
  return attachLive(env, who, send, subscribe, close);
}
function html(context, nonce) {
  const v = view(context),
    state = JSON.stringify(context).replace(/</g, "\\u003c"),
    title = v.t(context.route.name === "home" ? "heroSmall" : context.route.name) + " · " + context.state.design.brand;
  const styles = Object.entries(designVars(context.state.design)).map(([k, x]) => k + ":" + x).join(";");
  return '<!doctype html><html lang="' + context.route.lang + '" style="' + esc(styles) + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="' + esc(context.state.design.paper) + '"><title>' + esc(title) + '</title><link rel="icon" href="/v/' + assetVersion + '/ui/weba-mark.svg"><link rel="stylesheet" href="/v/' + assetVersion + '/ui/framework.css?v=' + assetVersion + '"><link rel="stylesheet" href="/v/' + assetVersion + '/ui/shop.css?v=' + assetVersion + '"><link rel="stylesheet" href="/v/' + assetVersion + '/ui/webassembler.css"><script nonce="' + nonce + '" src="/v/' + assetVersion + '/ui/theme.js"></script></head><body><a class="skip" href="#main">' + v.t("skip") + '</a><div id="shop">' + v.header() + '<main id="main" tabindex="-1">' + v.content() + '</main>' + v.footer() + '</div><dialog class="window" id="window"><header><h2 data-window-title></h2><button class="icon-button" data-window-close aria-label="' + v.t("close") + '">' + icon("close") + '</button></header><div class="window-body" data-window-body></div></dialog><div class="notice" role="status" id="notice" hidden></div><div class="loading-overlay" id="loading" role="status" aria-label="' + v.t("loading") + '" hidden><span class="spinner"></span></div><script type="application/json" id="initial-state">' + state + '</script><script nonce="' + nonce + '" type="module" src="/v/' + assetVersion + '/ui/app.js?v=' + assetVersion + '"></script></body></html>';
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
export async function serveRequest(req, env, ctx, principal) {
  try {
    const url = new URL(req.url),
      path = url.pathname.startsWith("/v/"+assetVersion+"/") ? url.pathname.slice(("/v/"+assetVersion).length) : url.pathname,
      who = ident(req, principal);
    if (req.method === "GET" && Object.hasOwn(assets, path)) {
      const [type, data] = assets[path];
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      return new Response(bytes, {
        headers: {
          "Content-Type": type,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": path.startsWith("/img/") ? "public, max-age=86400" : "no-cache",
          ...(path.startsWith("/download/") ? {
            "Content-Disposition": 'attachment; filename="webassembler.zip"'
          } : {})
        }
      });
    }
    if (path === "/" && req.method === "GET") {
      const saved = /(?:^|; *)wa_lang=(de|en)(?:;|$)/.exec(req.headers.get("cookie") || "")?.[1];
      const lang = saved || ((req.headers.get("Accept-Language") || "").toLowerCase().startsWith("en") ? "en" : "de");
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
      if (env.WA_LIVE) {
        return hub(env).fetch("https://hub.internal/connect", {headers:{
          Upgrade:"websocket", "wa-session":encodeURIComponent(JSON.stringify(who))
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
      return new Response(object.body,{headers:{"Content-Type":"application/zip","Content-Disposition":'attachment; filename="webassembler-catalog.zip"',"Cache-Control":"private, no-store"}});
    }
    if (path === "/api/revision" && req.method === "GET") return json({
      revision: await (await instance(env, who)).revision()
    });
    if (path.startsWith("/api/")) {
      if (req.method !== "POST") return json({
        error: "method"
      }, 405);
      checkOrigin(req);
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
        const data = await req.formData();
        return json({
          path: await shop.call("upload", [data.get("file")])
        });
      }
      return json({
        error: "missing"
      }, 404);
    }
    if (req.method !== "GET") return json({
      error: "method"
    }, 405);
    const route = routes.match(path) || {
      name: "missing",
      lang: path.startsWith("/en") ? "en" : "de",
      params: {},
      headers: {
        "Cache-Control": "no-store"
      }
    };
    const shop = await instance(env, who);
    const state = await shop.call("state");
    let status = route.name === "missing" ? 404 : 200;
    if (route.name === "product" && !state.products.some(p => p.id === route.params.id) || route.name === "receipt" && !state.orders.some(o => o.id === route.params.id) || route.name === "category" && !["light", "table", "living", "desk"].includes(route.params.id)) status = 404;
    if (["admin", "editor"].includes(route.name) && !state.identity.admin) status = 403;
    const management = route.name === "admin" && state.identity.admin ? await shop.call("admin") : null;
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
    return new Response(html({
      route,
      views: await contentViews(),
      routes: shopRoutes,
      messages: shopMessages,
      state,
      baseDesign: designDefault,
      query: Object.fromEntries(url.searchParams),
      management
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
