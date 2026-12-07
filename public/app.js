import {updateShopHead} from "./shop/seo.js";
import {installUI, startTour, toast} from "./riegelwerk.js";
import {installInspector} from "./inspector.js";
import {passkeyClient} from "./passkeys.js";
import { view, designVars } from "./views.js";
import { router } from "../framework/router.mjs";
import { channel, busyGuard, openWindow } from "../framework/client.js";
const ctx = JSON.parse(document.querySelector("#initial-state").textContent);
if (ctx.uiContext) {
  try {
    const resource = await fetch(ctx.uiContext);
    if (!resource.ok) throw Error("UI context unavailable");
    Object.assign(ctx, await resource.json());
  } catch {
    const notice = document.querySelector("#notice");
    notice.hidden = false;
    notice.textContent = document.documentElement.lang === "de" ?
      "Die Oberfläche konnte nicht geladen werden. Bitte lade die Seite erneut." :
      "The interface could not be loaded. Please reload the page.";
    throw Error("UI context unavailable");
  }
}
const routing = router(ctx.routes),
  root = document.querySelector("#shop"),
  dialog = document.querySelector("#window"),
  notice = document.querySelector("#notice");
let ui = view(ctx),
  checkoutKey = crypto.randomUUID(),
  adminEpoch = 0, manager = null, managerLang = "";
const guard = busyGuard(document.querySelector("#loading"));
function notify(msg, error = false) {
  toast(notice, msg, error ? "danger" : "ok");
}
function message(e) {
  const code = e?.message || "network";
  if (code.startsWith("field.")) {
    const key = code.slice(6);
    return ui.t("errField", {
      field: ui.t(key === "key" ? "checkout" : key)
    });
  }
  return ui.t({
    paymentUnavailable:"stripeUnavailable", paymentPending:"stripeState_pending", paymentAmount:"stripeAmount",
    image: "errImage",
    login: "errLogin",
    mailUnavailable:"mailUnavailable",mailUnverified:"mailUnverified",passkeyFailed:"securityFailure",passkeyPending:"securityFailure",passkeyUnavailable:"featureUnavailable",mediaFormat:"mediaFormat",recordingLimit:"recordingLimit",
    credentials:"badCredentials",accountExists:"accountExists",busy:"tryLater",
    adminOnly: "noAccess",
    emptyCart: "errEmpty",
    cartChanged: "errCart",
    unavailable: "unavailable",
    network: "errNetwork",
    reconnect: "errNetwork",
    form: "invalidForm",
    missing: "missing"
  }[code] || "errGeneric");
}
let reporting=false;
async function unexpected(){
  if(reporting)return;reporting=true;
  let reference;
  try{if(ctx.native){const r=await fetch("/api/client-error",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});if(r.ok)reference=(await r.json()).reference;}}catch{}
  failure(Object.assign(Error("internal"),{reference}));
  setTimeout(()=>{reporting=false;},2000);
}
addEventListener("error",event=>{if(event.target===window)void unexpected();});
addEventListener("unhandledrejection",event=>{event.preventDefault();void unexpected();});
function failure(e) {
  const msg = message(e) + (e?.reference ? " · " + ui.t("reference") + " " + e.reference : "");
  notify(msg, true);
  const form = (dialog.open ? dialog : root).querySelector('form:focus-within') || (dialog.open ? dialog : root).querySelector('form');
  if (form) {
    let node = form.querySelector("[data-error]");
    if (!node) {
      node = document.createElement("p");
      node.dataset.error = "";
      node.className = "inline-error";
      node.setAttribute("role", "alert");
      form.append(node);
    }
    node.textContent = msg;
  }
}
function variables(d) {
  for (const [k, v] of Object.entries(designVars(d))) document.documentElement.style.setProperty(k, v);
  const c = d.accent.slice(1).match(/../g).map(x => parseInt(x, 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  document.documentElement.style.setProperty("--on-accent", .2126 * c[0] + .7152 * c[1] + .0722 * c[2] > .18 ? "#121212" : "#fff");
}
function watches() {
  const node = document.querySelector("[data-watch]");
  wire.watchField(node ? {
    target: "product.price",
    model: "product",
    field: "price",
    id: node.dataset.watch,
    lang: ctx.route.lang
  } : null);
}
let exportJob=sessionStorage.getItem("rgl-catalog-export")||"", exportBusy=false;
function exportNotice(text,ready=false){
  const node=document.querySelector("[data-export-status]");if(!node)return;
  if(!ready){node.textContent=ui.t(text);return;}
  const link=document.createElement("a");link.className="under";link.href="/api/exports/"+encodeURIComponent(exportJob);link.download="riegelwerk-catalog.zip";link.textContent=ui.t("archiveReady");node.replaceChildren(link);
}
async function exportCatalog(start=true){
  if(exportBusy)return;exportBusy=true;
  try{
    const prior=exportJob && await call("jobStatus",{id:exportJob});
    if(start && (!prior || ["done","failed"].includes(prior.state))){
      exportJob=await call("exportCatalog",{key:crypto.randomUUID()});sessionStorage.setItem("rgl-catalog-export",exportJob);
    }else if(!prior)return;
    exportNotice("workingExport");
    for(let i=0;i<35 && ctx.route.name==="admin";i++){
      const job=await call("jobStatus",{id:exportJob});
      if(job?.state==="done"){exportNotice("archiveReady",true);return;}
      if(!job || job.state==="failed"){exportNotice("jobFailed");return;}
      await new Promise(resolve=>setTimeout(resolve,750));
    }
    exportNotice("jobPending");
  }catch(e){failure(e);}finally{exportBusy=false;}
}
const refreshInspector = installInspector({language:()=>ctx.route.lang, translate:key=>ui.t(key), report:msg=>notify(msg,true),navigate,home:()=>routing.link("home",ctx.route.lang)});
installUI();
let closeShopTour;
document.addEventListener("click", event => {
  const trigger=event.target.closest("[data-shop-tour]");
  if (!trigger) return;
  const l=(de,en)=>ctx.route.lang==="de"?de:en;
  const steps=[
    [".hero",l("Startseite","Home"),l("Hier kommst du direkt zur Kollektion und zu den vorgestellten Produkten.","Open the collection or a featured product from here.")],
    [".search-form",ui.t("search"),l("Suche nach Produktname, Material oder Kategorie.","Search by product, material or category.")],
    [".filter-row",ui.t("catalog"),l("Filtere nach Kategorie, sortiere nach Preis und wechsle zwischen Karten und Tabelle.","Filter by category, sort by price and switch between cards and table.")],
    [".add-row",ui.t("add"),l("Wähle die Menge für den Warenkorb.","Choose the quantity to add to your basket.")],
    [".bag",ui.t("cart"),l("Öffne den Warenkorb. Vor der Bestellung meldest du dich an oder registrierst dich.","Open your basket. Sign in or register before placing an order.")],
    [".footer",ui.t("components"),l("Im Footer findest du die Komponenten-Testseite und die rechtlichen Informationen.","Find the component test page and the legal information in the footer.")]
  ];
  closeShopTour=startTour(steps.map(([selector,title,text])=>({target:root.querySelector(selector),title,text})),ctx.route.lang,trigger);
});
let componentKit, loadingKit;
let unmountDemo = () => {};
function mountDemo() {
  if (ctx.route.name !== "components") return;
  if (componentKit) {
    unmountDemo = componentKit.mountComponents(root, notify, ctx.native && ctx.state.identity.signed ? call : null);
  } else if (!loadingKit) {
    loadingKit = import("./components.js").then(kit => {
      componentKit = kit;
      if (ctx.route.name === "components") render();
    }).catch(error => {
      loadingKit = undefined;
      if (ctx.route.name === "components") failure(error);
    });
  }
}
function render() {
  closeShopTour?.();
  unmountDemo();
  ui = view(ctx, componentKit?.componentPage);
  refreshInspector();
  document.documentElement.lang = ctx.route.lang;
  updateShopHead(ctx,ctx.routes,ctx.messages,ctx.seo,ctx.status || 200);
  variables(ctx.state.design);
  root.innerHTML = ui.header() + '<main id="main" tabindex="-1">' + ui.content() + '</main>' + ui.footer();
  installUI();
  mountDemo();
  void mountAdmin();
  document.querySelector(".skip").textContent = ui.t("skip");
  dialog.querySelector("[data-window-close]").setAttribute("aria-label", ui.t("close"));
  document.querySelector("#loading").setAttribute("aria-label", ui.t("loading"));
  watches();
  if(exportJob && ctx.route.name==="admin" && ctx.management) void exportCatalog(false);
}
function apply(commands = []) {
  for (const c of commands) {
    if (c.op === "text") {
      for (const node of document.querySelectorAll("[data-bind]")) if (node.dataset.bind === c.target) node.textContent = String(c.value);
    } else if (c.op === "visible") {
      for (const node of document.querySelectorAll("[data-bind]")) if (node.dataset.bind === c.target) node.hidden = !c.value;
    } else if (c.op === "open" && ["menu", "search"].includes(c.target)) {
      modal(c.target, c.target === "menu" ? ui.menu() : ui.searchForm());
    } else if (c.op === "go" && routing.match(c.path)) navigate(c.path);else if (c.op === "close" && dialog.open) dialog.close();
  }
}
const wire = channel({
  onCommands: apply,
  onChange: async () => {
    if (dialog.open || ctx.route.name === "editor" || document.activeElement?.matches("input,textarea,select")) return;
    try {
      await refresh();
      await loadAdmin();
    } catch (e) {
      failure(e);
    }
  }
});
async function call(name, input) {
  const response = await wire.call(ctx.native ? (ctx.actionNames[name] || name) : name, input);
  apply(response.commands);
  return response.value;
}
let renderedPath = location.pathname + location.search, navEpoch = 0, refreshEpoch = 0, pendingNavigation;
async function pageSnapshot(url, signal) {
  const response = await fetch("/api/page" + url.pathname + url.search, {cache:"no-store", signal});
  if (!response.ok && response.status !== 404 && response.status !== 403) throw Error("network");
  const result = await response.json();
  if (!result.state || result.status !== response.status) throw Error("network");
  return result;
}
async function refresh() {
  const epoch = ++refreshEpoch, nav = navEpoch;
  if (ctx.scoped) {
    if (pendingNavigation) return;
    const result = await pageSnapshot(new URL(location.href));
    if (epoch !== refreshEpoch || nav !== navEpoch) return;
    ctx.state = result.state;
    ctx.status = result.status;
  } else ctx.state = await call("state");
  wire.watch(ctx.state.revision);
  render();
}
async function mountAdmin() {
  const epoch = ++adminEpoch;
  const mount = root.querySelector("[data-admin-mount]");
  if (!mount || !ctx.state.identity.admin || ctx.route.name !== "admin") {
    manager?.close(); manager = null; managerLang = ""; return;
  }
  if (!document.querySelector("link[data-admin-style]")) {
    const style = document.createElement("link");
    style.rel = "stylesheet"; style.href = ctx.assetBase + "/ui/shop/dashboard.css";
    style.dataset.adminStyle = ""; document.head.append(style);
  }
  try {
    const {management} = await import("./shop/management.js");
    if (epoch !== adminEpoch || !mount.isConnected) return;
    if (!manager || managerLang !== ctx.route.lang) {
      manager?.close(); managerLang = ctx.route.lang;
      manager = management({ctx,call,modal,dialog,t:(key,values)=>ui.t(key,values),notify,failure,run});
    }
    manager.attach(mount);
  } catch(e) { if (epoch === adminEpoch) failure(e); }
}
async function loadAdmin() {
  if (manager) await manager.refresh();
  else await mountAdmin();
}
function syncLocation() {
  const page = routing.match(location.pathname);
  ctx.route = page || {
    name: "missing",
    lang: location.pathname.startsWith("/en") ? "en" : "de",
    params: {}
  };
  ctx.query = Object.fromEntries(new URLSearchParams(location.search));
  if (!ctx.scoped) ctx.status = page ? 200 : 404;
  document.cookie = "rgl_lang=" + ctx.route.lang + "; Path=/; Max-Age=31536000; SameSite=Lax";
  ctx.management = null;
}
async function navigate(path, push = true) {
  if (dialog.open) dialog.close();
  const url = new URL(path, location.href);
  const target = url.pathname + url.search;
  if (ctx.scoped) {
    const epoch = ++navEpoch;
    pendingNavigation?.abort();
    pendingNavigation = undefined;
    if (target !== renderedPath) {
      const controller = new AbortController();
      pendingNavigation = controller;
      try {
        const result = await pageSnapshot(url, controller.signal);
        if (epoch !== navEpoch) return;
        ctx.state = result.state;
        ctx.status = result.status;
        wire.watch(ctx.state.revision);
      } catch (e) {
        if (epoch === navEpoch) {
          if (!push) location.reload();
          else failure(e);
        }
        return;
      } finally {
        if (epoch === navEpoch) pendingNavigation = undefined;
      }
    }
  }
  if (push) history.pushState(null, "", url);
  renderedPath = target;
  syncLocation();
  render();
  const anchor = document.getElementById(location.hash.slice(1));
  if (anchor) requestAnimationFrame(() => anchor.scrollIntoView()); else {
    window.scrollTo(0, 0);
    document.querySelector("#main")?.focus({
      preventScroll: true
    });
  }
}
function modal(title, html, move = false) {
  const box = document.createElement("div");
  box.innerHTML = html;
  openWindow(dialog, {
    title: ui.t(title),
    body: box,
    move
  });
  dialog.querySelector('input:not([type="hidden"]):not([readonly])')?.focus();
}
function asObject(form) {
  return Object.fromEntries(new FormData(form));
}
function theme(form) {
  const obj = asObject(form);
  for (const k of ["fontSize", "titleSize", "radius", "space", "margin", "padding"]) obj[k] = Number(obj[k]);
  return obj;
}
function run(task) {
  return guard(async () => {
    try {
      await task();
    } catch (e) {
      failure(e);
    }
  });
}
async function payOrder(id) {
  const result = await call("order.pay", {id});
  if (result.url) {
    const checkout = new URL(result.url);
    if (checkout.origin !== "https://checkout.stripe.com") throw Error("paymentUnavailable");
    location.assign(checkout.href);
    return;
  }
  await refresh();
  if (result.status !== "paid") notify(ui.t("stripeState_" + result.status));
}
async function qty(id, q) {
  ctx.state.cart = await call("cart", {
    id,
    qty: q
  });
  render();
}
document.addEventListener("click", e => {
  if (e.target === dialog) {
    const b = dialog.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dialog.close();
    return;
  }
  const a = e.target.closest("a[href]");
  if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0 && !a.target && !a.hasAttribute("download")) {
    const u = new URL(a.href);
    if (u.origin === location.origin && routing.match(u.pathname)) {
      e.preventDefault();
      navigate(u.pathname + u.search + u.hash);
      return;
    }
  }
  const b = e.target.closest("button");
  if (!b) return;
  if (b.hasAttribute("data-qty")) return run(() => qty(b.dataset.id, Number(b.dataset.qty)));
  if (b.hasAttribute("data-edit")) return modal("edit", ui.productForm(ctx.management.products.find(p => p.id === b.dataset.edit)), true);
  if (b.dataset.payOrder) return run(() => payOrder(b.dataset.payOrder));
  if (b.hasAttribute("data-payment-refresh")) return run(refresh);
  if(b.dataset.invoice)return run(async()=>{await call("invoice.email",{id:b.dataset.invoice});notify(ui.t("emailQueued"));});
  switch (b.dataset.act) {
    case "confirmPasskey":return run(async()=>{const ticket=location.hash.slice(1);await passkeyClient().confirm(ticket);
      if(sessionStorage.getItem("rgl-passkey-ticket")===ticket){await passkeyClient().complete(ticket);sessionStorage.removeItem("rgl-passkey-ticket");location.assign(ui.L(ctx.query.next==="checkout"?"checkout":"account"));}
      else notify(ui.t("passkeyDone"));});
    case "menu":
      return modal("menu", ui.menu());
    case "search":
      return modal("search", ui.searchForm());
    case "logout": return run(async()=>{
      const res=await fetch("/api/v1/actions/account.logout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
      if(!res.ok)throw Error("network");location.assign(ui.L("home"));
    });
    case "catalogExport": return exportCatalog();
    case "new":
      return modal("newProduct", ui.productForm(), true);
    case "side":
      b.closest(".side-panel").classList.toggle("open");
      return;
    case "clearlogo":
      {
        const f = b.closest("form");
        f.elements.logo.value = "";
        f.querySelector("[data-upload-preview]").hidden = true;
        return;
      }
    case "reset":
      {
        const form = b.closest("form");
        for (const [k, v] of Object.entries(ctx.baseDesign)) if (form.elements[k]) form.elements[k].value = v;
        const pic = form.querySelector("[data-upload-preview]");
        pic.hidden = true;
        variables(ctx.baseDesign);
        return;
      }
  }
});
document.addEventListener("input", e => {
  const f = e.target.closest('[data-form="design"]');
  if (f && f.checkValidity()) {
    const d = theme(f);
    variables(d);
    const brand = root.querySelector("[data-preview-brand]");
    if (brand) {
      brand.textContent = d.brand;
      if (d.logo) {
        const img = document.createElement("img");
        img.className = "custom-logo";
        img.src = d.logo;
        brand.prepend(img);
      }
    }
  }
});
document.addEventListener("change", e => {
  const el = e.target;
  if (el.matches("[data-sort]")) {
    const u = new URL(location.href);
    u.searchParams.set("sort", el.value);
    u.searchParams.delete("page");
    navigate(u.pathname + u.search + (ctx.route.name === "home" ? "#collection" : ""));
    return;
  }
  if (el.matches("[data-upload]")) {
    const file = el.files[0];
    if (!file) return;
    return run(async () => {
      if (file.size > 2097152) throw Error("image");
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch("/api/upload", {
        method: "POST",
        body: fd
      });
      const data = await res.json();
      if (!res.ok) throw Object.assign(Error(data.error),{reference:data.reference});
      const group = el.closest(".upload-box");
      group.querySelector("input[type=hidden]").value = data.path;
      const img = group.querySelector("img");
      img.src = data.path;
      img.hidden = false;
      notify(ui.t("uploadDone"));
    });
  }
});
for(const kind of ["dragover","dragleave","drop"])document.addEventListener(kind,event=>{
  const box=event.target.closest(".upload-box");const input=box?.querySelector("input[data-upload]");
  if(!input)return;event.preventDefault();box.classList.toggle("over",kind==="dragover");
  if(kind==="drop"&&event.dataTransfer.files.length===1){input.files=event.dataTransfer.files;input.dispatchEvent(new Event("change",{bubbles:true}));}
});
document.addEventListener("invalid", e => {
  if (e.target.matches("input,select,textarea")) e.target.setCustomValidity(ui.t("invalidForm"));
}, true);
document.addEventListener("input", e => {
  if (e.target.matches("input,select,textarea")) e.target.setCustomValidity("");
}, true);
document.addEventListener("submit", e => {
  const f = e.target.closest("form[data-form]");
  if (!f) return;
  e.preventDefault();
  const mode = f.dataset.form,
    v = asObject(f);
  if (mode === "search") {
    const params = new URLSearchParams();
    for (const key of ["view","sort","category"]) if (ctx.query[key]) params.set(key,ctx.query[key]);
    if (ctx.route.name === "category") params.set("category",ctx.route.params.id);
    if (v.q?.trim()) params.set("q",v.q.trim());
    navigate(ui.L("search") + "?" + params);
    return;
  }
  return run(async () => {
    if(mode==="passkey"){await passkeyClient().enroll(v.password);f.reset();notify(ui.t("saved"));return;}
    if(ctx.native && (mode==="signup" || mode==="login")){
      const res=await fetch("/api/v1/actions/"+(mode==="signup"?"account.register":"account.login"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(v)});
      if(!res.ok){const err=await res.json();throw Object.assign(Error(err.error),{reference:err.reference});}const result=(await res.json()).value;if(result.requiresPasskey){sessionStorage.setItem("rgl-passkey-ticket",result.ticket);location.assign(ui.L("passkey")+(ctx.query.next==="checkout"?"?next=checkout":"")+"#"+result.ticket);return;}
      location.assign(ui.L(ctx.query.next==="checkout"?"checkout":"account"));return;
    }
    if (mode === "add") {
      const id = f.dataset.id;
      if(ctx.native){ctx.state.cart=await call("basket.add",{id,qty:Number(v.qty),key:crypto.randomUUID()});render();}
      else await qty(id, Math.min(99, (ctx.state.cart[id] || 0) + Number(v.qty)));
      notify(ui.t("added"));
    } else if (mode === "checkout") {
      const answer = await call("checkout", {
        ...v,
        terms: f.elements.terms.checked,
        key: checkoutKey
      });
      if (!ctx.scoped) await refresh();
      await navigate(ui.L("receipt", answer.id));
      checkoutKey = crypto.randomUUID();
      if (answer.paymentRequired) await payOrder(answer.id);
    } else if (mode === "register") {
      await call("register", {
        name: v.name
      });
      if (!ctx.scoped) await refresh();
      await navigate(ui.L("account"));
      notify(ui.t("saved"));
    } else if (mode === "product") {
      const obj = {
        ...v,
        rank: Number(v.rank),
        price: Math.round(Number(v.price) * 100),
        active: f.elements.active.checked
      };
      for (const k of ["kind", "description", "material"]) {
        obj[k] = {
          de: v[k + "_de"],
          en: v[k + "_en"]
        };
        delete obj[k + "_de"];
        delete obj[k + "_en"];
      }
      await call("product", obj);
      dialog.close();
      await refresh();
      await loadAdmin();
      notify(ui.t("saved"));
    } else if (mode === "design") {
      await call("design", theme(f));
      await refresh();
      notify(ui.t("saved"));
    }
  });
});
addEventListener("popstate", () => navigate(location.href, false));
syncLocation();
if(ctx.native)render();else {mountDemo();void mountAdmin();}
wire.watch(ctx.state.revision);
variables(ctx.state.design);
watches();
loadAdmin();

if (ctx.native && ctx.route.name === "receipt" && ctx.query.payment === "return") {
  const order = ctx.route.params.id;
  void (async () => {
    for (const delay of [1000, 2000, 4000, 8000]) {
      await new Promise(resolve => setTimeout(resolve, delay));
      if (ctx.route.name !== "receipt" || ctx.route.params.id !== order ||
          ctx.state.orders.find(item => item.id === order)?.paymentStatus !== "pending") break;
      try { await refresh(); } catch { break; }
    }
  })();
}
