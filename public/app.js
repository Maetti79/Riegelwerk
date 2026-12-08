import {updateShopHead} from "./shop/seo.js";
import {installUI, startTour, toast} from "./riegelwerk.js";
import {installInspector} from "./inspector.js";
import {checkoutMode, commerceText, internalReturn, passkeyReturnHint, quoteRows, validQuote} from "./shop/commerce.js";
import {productInput} from "./shop/admin.js";
import {installConsent, rememberLanguage} from "./shop/consent.js";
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
    notice.textContent = commerceText(document.documentElement.lang,"loadingFailure");
    throw Error("UI context unavailable");
  }
}
const routing = router(ctx.routes),
  root = document.querySelector("#shop"),
  dialog = document.querySelector("#window"),
  notice = document.querySelector("#notice");
function returnRoute() {
  const hint = ctx.query.next || (["admin","merchant","editor","addresses"].includes(ctx.route.name) ? ctx.route.name : "account");
  return internalReturn(hint,routing.match,ctx.route.lang);
}
let ui = view(ctx),
  checkoutKey = crypto.randomUUID(),
  adminEpoch = 0, manager = null, managerLang = "";
const guard = busyGuard(document.querySelector("#loading"));
function notify(msg, error = false) {
  toast(notice, msg, error ? "danger" : "ok");
}
function message(e) {
  const code = e?.message || "network";
  if (["voucher","voucherInvalid","invalidVoucher","voucherUnavailable","voucherCurrency","voucherExpired"].includes(code)) return commerceText(ctx.route.lang,"voucherInvalid");
  if (["shippingCountry","countryUnavailable"].includes(code)) return commerceText(ctx.route.lang,"checkoutCountry");
  if (code==="checkoutClosed" || code==="merchantIncomplete") return commerceText(ctx.route.lang,"setup");
  if (code==="quoteChanged") return commerceText(ctx.route.lang,"quoteChanged");
  if (["tokenInvalid","orderState","nothingToRefund","outOfStock","scope","keyLimit","stepUp","stepUpCanceled"].includes(code)) return commerceText(ctx.route.lang,code);
  if (["passkeyDirect","passkeyHttps","passkeyPolicy","passkeyUnsupported","passkeyIncomplete","passkeyDuplicate"].includes(code)) return ui.t(code);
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
    credentials:"badCredentials",recoveryInvalid:"recoveryInvalid",accountExists:"accountExists",busy:"tryLater",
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
    lang: ctx.route.lang,
    currency: ui.currency
  } : null);
}
function sessionValue(key) {
  try { return sessionStorage.getItem(key) || ""; } catch { return ""; }
}
function rememberSession(key,value) {
  try {
    if (value) sessionStorage.setItem(key,value); else sessionStorage.removeItem(key);
    return true;
  } catch { return false; }
}
let exportJob=ctx.state.identity?.admin ? sessionValue("rgl-catalog-export") : "", exportBusy=false;
let passkeyTicket="";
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
      exportJob=await call("exportCatalog",{key:crypto.randomUUID()});rememberSession("rgl-catalog-export",exportJob);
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
  const tip = key => commerceText(ctx.route.lang,key);
  const steps=[
    [".hero",ui.t("home"),tip("tourHome")],
    [".search-form",ui.t("search"),tip("tourSearch")],
    [".filter-row",ui.t("catalog"),tip("tourCatalog")],
    [".add-row",ui.t("add"),tip("tourAdd")],
    [".bag",ui.t("cart"),tip("tourCart")],
    [".footer",ui.t("faq"),tip("tourFooter")]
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
const passkeyModule = () => import("./passkeys.js");
function mountAccountKeys() {
  if (ctx.route.name === "account") {
    void passkeyModule().then(({mountPasskeyControls}) => mountPasskeyControls(root, ui.t)).catch(failure);
  }
}
function mountShopReset() {
  const page = root.querySelector("[data-shop-reset]");
  if (!page) return;
  const hasToken = location.hash.length > 1;
  page.querySelector("[data-reset-options]").hidden = hasToken;
  page.querySelector('[data-form="shopResetToken"]').hidden = !hasToken;
}
function showRecoveryBackup(code, destination, title) {
  const box = document.createElement("dialog");
  box.className = "window recovery-backup";
  box.setAttribute("aria-labelledby","recovery-title");
  box.innerHTML = ui.recoveryBackup(title);
  const field = box.querySelector("input");
  field.value = code;
  const dispose = () => {
    field.value = "";
    box.close();
    box.remove();
    removeEventListener("pagehide",dispose);
  };
  box.addEventListener("cancel", event => event.preventDefault());
  box.querySelector("[data-code-saved]").addEventListener("click", () => {
    dispose();
    location.assign(destination);
  }, {once:true});
  addEventListener("pagehide",dispose,{once:true});
  document.body.append(box);
  box.showModal();
  field.select();
}
function shopAuthURL(name, requireKey = false) {
  const hint = passkeyReturnHint(ctx.query.next || returnRoute(),routing.match,ctx.route.lang,ui.L);
  const target = name || (requireKey ? "account" : hint);
  const path = target.startsWith("/") ? target : ui.L(target);
  const params = new URLSearchParams();
  if ((requireKey || name === "login") && hint !== "account") params.set("next",hint);
  if (ui.currency === "USD") params.set("currency","USD");
  return path + (params.size ? "?" + params : "");
}
async function postAccountAction(name, input) {
  const res = await fetch("/api/v1/actions/" + name,{
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(input), cache:"no-store"
  });
  const reply = await res.json();
  if (!res.ok) throw Object.assign(Error(reply.error),{reference:reply.reference});
  return reply.value;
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
  mountShopReset();
  mountAccountKeys();
  mountDemo();
  void mountAdmin();
  installConsent(ctx.route.lang);
  void mountCheckout();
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
    if (dialog.open || ["editor","merchant","checkout","addresses"].includes(ctx.route.name) || document.activeElement?.matches("input,textarea,select")) return;
    try {
      await refresh();
      await loadAdmin();
    } catch (e) {
      failure(e);
    }
  }
});
// Account actions change session state and are accepted over HTTP only.
async function accountCall(name, input) {
  const res = await fetch("/api/v1/actions/" + name, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(input)});
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(Error(body.error || "network"), {reference:body.reference});
  return body.value;
}
// Sensitive back-office actions need a password confirmation from the last ten
// minutes. The server answers "stepUp"; ask once, confirm over HTTP and retry.
function confirmPassword() {
  return new Promise((resolve, reject) => {
    const box = document.createElement("dialog");
    box.className = "rgl-stepup";
    const form = document.createElement("form");
    form.method = "dialog";
    form.className = "stack";
    const title = Object.assign(document.createElement("h2"), {textContent: ui.t("stepUpTitle")});
    const text = Object.assign(document.createElement("p"), {textContent: ui.t("stepUpText")});
    const label = Object.assign(document.createElement("label"), {className: "field"});
    const input = Object.assign(document.createElement("input"), {name: "password", type: "password", required: true, autocomplete: "current-password"});
    label.append(Object.assign(document.createElement("span"), {textContent: ui.t("password")}), input);
    const error = Object.assign(document.createElement("p"), {className: "inline-error", hidden: true});
    error.setAttribute("role", "alert");
    const actions = Object.assign(document.createElement("div"), {className: "kit-actions"});
    const ok = Object.assign(document.createElement("button"), {className: "btn primary", value: "ok", textContent: ui.t("stepUpConfirm")});
    const cancel = Object.assign(document.createElement("button"), {className: "btn", value: "cancel", textContent: ui.t("cancel"), formNoValidate: true});
    actions.append(ok, cancel);
    form.append(title, text, label, error, actions);
    box.append(form);
    let confirmed = false;
    form.addEventListener("submit", async event => {
      if (event.submitter === cancel) return;
      event.preventDefault();
      ok.disabled = true;
      try {
        await accountCall("account.confirm", {password: input.value});
        confirmed = true;
        box.close();
      } catch (err) {
        error.textContent = message(err);
        error.hidden = false;
        input.select();
      } finally { ok.disabled = false; }
    });
    box.addEventListener("close", () => {
      box.remove();
      if (confirmed) resolve(); else reject(Error("stepUpCanceled"));
    });
    document.body.append(box);
    box.showModal();
    input.focus();
  });
}
async function call(name, input, retried = false) {
  let response;
  try {
    response = await wire.call(ctx.native ? (ctx.actionNames[name] || name) : name, input);
  } catch (error) {
    if (error.message !== "stepUp" || retried || !ctx.native) throw error;
    await confirmPassword();
    return call(name, input, true);
  }
  apply(response.commands);
  return response.value;
}
let renderedPath = location.pathname + location.search, navEpoch = 0, refreshEpoch = 0, pendingNavigation;
async function pageSnapshot(url, signal) {
  const response = await fetch("/api/page" + url.pathname + url.search, {cache:"no-store", signal});
  if (!response.ok && ![401,403,404].includes(response.status)) throw Error("network");
  const denied = response.status === 401 || response.status === 403;
  const json = response.headers.get("Content-Type")?.includes("application/json");
  // The document route owns sign-in and passkey redirects, including at a hosting gateway.
  if (response.status === 401 || (!json && (denied || response.redirected))) return {status: response.status};
  const result = await response.json();
  if (denied && !result?.state) return {status: response.status};
  if (!result?.state || result.status !== response.status) throw Error("network");
  return result;
}
async function refresh() {
  const epoch = ++refreshEpoch, nav = navEpoch;
  if (ctx.scoped) {
    if (pendingNavigation) return;
    const result = await pageSnapshot(new URL(location.href));
    if (epoch !== refreshEpoch || nav !== navEpoch) return;
    if (!result.state) {
      if (result.status !== 403 || ctx.status !== 403) location.replace(location.href);
      return;
    }
    ctx.state = result.state;
    ctx.status = result.status;
  } else ctx.state = await call("state");
  wire.watch(ctx.state.revision);
  render();
}
async function mountAdmin() {
  const epoch = ++adminEpoch;
  const mount = root.querySelector("[data-admin-mount], [data-merchant-mount]");
  if (ctx.state.identity.admin && ["admin","editor","merchant"].includes(ctx.route.name) && !document.querySelector("link[data-admin-style]")) {
    const style = document.createElement("link");
    style.rel = "stylesheet"; style.href = ctx.assetBase + "/ui/shop/dashboard.css";
    style.dataset.adminStyle = ""; document.head.append(style);
  }
  if (!mount || !ctx.state.identity.admin || !["admin","merchant"].includes(ctx.route.name)) {
    manager?.close(); manager = null; managerLang = ""; return;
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
    lang: ["de","en","fr","it","es"].includes(location.pathname.split("/")[1]) ? location.pathname.split("/")[1] : "de",
    params: {}
  };
  ctx.query = Object.fromEntries(new URLSearchParams(location.search));
  if (!ctx.scoped) ctx.status = page ? 200 : 404;
  rememberLanguage(ctx.route.lang);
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
        if (!result.state) {
          if (push) location.assign(url.href);
          else location.replace(url.href);
          return;
        }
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
let activeQuote, quoteVersion = 0;
function quoteInput(form) {
  const input = {currency:ui.currency, voucher:form.elements.voucher.value.trim()};
  if (form.elements.country) input.country = form.elements.country.value;
  return input;
}
function submitLabel(quote) {
  if (!ctx.native) return ui.t("demoPay");
  if (quote?.discount > 0 && quote.total === 0) return commerceText(ctx.route.lang,"paidVoucher");
  return checkoutMode(ctx) === "live" ? commerceText(ctx.route.lang,"pay") : ui.t(ctx.state.stripeMode?"stripeContinue":"demoPay");
}
function invalidateQuote(form, pending = false) {
  activeQuote = undefined;
  ++quoteVersion;
  form.querySelector("[data-place]").disabled = true;
  form.querySelector("[data-quote]").disabled = pending;
  const summary = root.querySelector("[data-quote-summary]");
  if (summary) summary.textContent = commerceText(ctx.route.lang,pending ? "quotePending":"review");
}
async function requestQuote(form) {
  invalidateQuote(form,true);
  const version = quoteVersion, input = quoteInput(form);
  try {
    const quote = await call("checkout.quote",input);
    if (version !== quoteVersion || !form.isConnected) return;
    if (!validQuote(quote,input.currency)) throw Error("quoteChanged");
    activeQuote = {input,quote,form};
    const output = root.querySelector("[data-quote-summary]");
    output.innerHTML = quoteRows(quote,ctx.route.lang,ui.money);
    const button = form.querySelector("[data-place]");
    button.textContent = submitLabel(quote);
    button.disabled = false;
    form.querySelector("[data-error]")?.remove();
  } catch (error) {
    if (version === quoteVersion && form.isConnected) {
      invalidateQuote(form);
      failure(error);
    }
  } finally {
    if (version === quoteVersion && form.isConnected) form.querySelector("[data-quote]").disabled = false;
  }
}
async function useDemoVoucher(button) {
  const form = button.form;
  const balance = form.querySelector("[data-demo-balance]");
  const currency = ui.currency;
  button.disabled = true;
  balance.textContent = "";
  invalidateQuote(form,true);
  const version = quoteVersion;
  try {
    const voucher = await call("demo.voucher",{currency});
    if (version !== quoteVersion || !form.isConnected) return;
    if (voucher?.currency !== currency || typeof voucher.code !== "string" || !voucher.code.trim() || voucher.code.length > 80 ||
        !Number.isSafeInteger(voucher.remaining) || voucher.remaining < 0) throw Error("voucherInvalid");
    form.elements.voucher.value = voucher.remaining ? voucher.code : "";
    balance.textContent = voucher.remaining ? commerceText(ctx.route.lang,"demoBalance") + " · " + ui.money(voucher.remaining,currency) :
      commerceText(ctx.route.lang,"demoSpent");
    await requestQuote(form);
  } catch (error) {
    if (version === quoteVersion && form.isConnected) {
      invalidateQuote(form);
      failure(error);
    }
  } finally {
    button.disabled = false;
  }
}
async function mountCheckout() {
  const form = root.querySelector("form[data-form=checkout]");
  if (form) await requestQuote(form);
  else { ++quoteVersion; activeQuote = undefined; }
}
function addressValues(values,prefix) {
  const address = {};
  for (const key of ["name","street","city","postal","country"]) {
    address[key] = (values[prefix + key] || "").trim();
  }
  address.country = address.country.toUpperCase();
  return address;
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
  if (b.hasAttribute("data-demo-voucher")) return void useDemoVoucher(b);
  if (b.hasAttribute("data-quote")) return void requestQuote(b.closest("form"));
  if(b.dataset.invoice)return run(async()=>{await call("invoice.email",{id:b.dataset.invoice});notify(ui.t("emailQueued"));});
  switch (b.dataset.act) {
    case "enrollHostedKey":
    case "verifyHostedKey":
      return run(async () => {
        if (ctx.native || !ctx.state.identity.signed || !ctx.state.hostedKeys) return;
        const {hostedKey} = await import("./shop/hosted-keys.js");
        await hostedKey(b.dataset.act === "enrollHostedKey" ? "register" : "verify");
        await refresh();
        if (ctx.state.hostedKeys?.verified) {
          const next = passkeyReturnHint(ctx.query.next, routing.match, ctx.route.lang, ui.L);
          if (next !== "account") {
            const path = next.startsWith("/") ? next : ui.L(next);
            await navigate(path + (ctx.query.currency === "USD" ? "?currency=USD" : ""));
          }
        }
        notify(ui.t("saved"));
      });
    case "confirmPasskey": return run(async () => {
      const ticket = location.hash.slice(1);
      const {passkeyClient} = await passkeyModule();
      await passkeyClient().confirm(ticket);
      if ((passkeyTicket || sessionValue("rgl-passkey-ticket")) === ticket) {
        await passkeyClient().complete(ticket);
        passkeyTicket = "";
        rememberSession("rgl-passkey-ticket","");
        location.assign(ui.L(returnRoute()));
      } else notify(ui.t("passkeyDone"));
    });
    case "menu":
      return modal("menu", ui.menu());
    case "search":
      return modal("search", ui.searchForm());
    case "verifyResend": return run(async()=>{
      await accountCall("account.verify.resend",{lang:ctx.route.lang});
      notify(ui.t("verifySent"));
    });
    case "verifyEmail": return run(async()=>{
      // The token travels in the fragment, so it never reaches server logs or referrers.
      await accountCall("account.verify",{token:location.hash.slice(1)});
      history.replaceState(history.state,"",location.pathname);
      b.closest("section").querySelector("[data-verify-status]").textContent = ui.t("verifyDone");
      b.remove();
      if (ctx.state.identity?.signed) await refresh();
    });
    case "logout": return run(async()=>{
      const res=await fetch("/api/v1/actions/account.logout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
      if(!res.ok)throw Error("network");location.assign(ui.L("home"));
    });
    case "catalogExport": return exportCatalog();
    case "new":
      return modal("newProduct", ui.productForm(), true);
    case "side":
      b.setAttribute("aria-expanded",String(b.closest(".side-panel").classList.toggle("open")));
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
  const checkout = e.target.closest("form[data-form=checkout]");
  if (checkout && e.target.name === "voucher") {
    const balance = checkout.querySelector("[data-demo-balance]");
    if (balance) balance.textContent = "";
    invalidateQuote(checkout);
  }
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
  if (el.matches("[data-currency]")) {
    const value = el.value;
    const offered = ctx.native && Array.isArray(ctx.state.commerce?.currencies) ? ctx.state.commerce.currencies : ["EUR","USD"];
    if (!offered.includes(value)) return;
    return run(async () => {
      if (ctx.native) {
        try {
          await call("commerce.currency",{currency:value});
          const url = new URL(location.href);
          if (url.searchParams.has("currency")) url.searchParams.set("currency",value);
          url.searchParams.delete("page");
          if (url.pathname + url.search !== location.pathname + location.search) await navigate(url.pathname + url.search + url.hash);
          else await refresh();
        } catch (error) { el.value = ui.currency; throw error; }
      } else {
        const url = new URL(location.href);
        url.searchParams.set("currency",value);
        url.searchParams.delete("page");
        await navigate(url.pathname+url.search+url.hash);
      }
    });
  }
  if (el.matches("[data-billing-toggle]")) {
    const fields = el.form.querySelector("[data-billing-fields]");
    fields.hidden = fields.disabled = el.checked;
    return;
  }
  if (el.form?.dataset.form === "checkout" && el.name === "country") return void requestQuote(el.form);
  if (el.matches("[data-sort]")) {
    const u = new URL(location.href);
    u.searchParams.set("sort", el.value);
    u.searchParams.delete("page");
    navigate(u.pathname + u.search + (ctx.route.name === "home" ? "#collection" : ""));
    return;
  }
  if (el.matches("[data-product-type]")) {
    el.closest("[data-delivery]").querySelector("[data-download-box]").hidden = el.value !== "digital";
    return;
  }
  if (el.matches("[data-download-upload]")) {
    // Digital product files go up in base64 chunks through the same actions
    // that an MCP agent uses: file.start, file.append, file.finish.
    const file = el.files[0], box = el.closest("[data-download-box]");
    if (!file) return;
    return run(async () => {
      const progress = box.querySelector("[data-download-progress]");
      const started = await call("file.start", {name: file.name, size: file.size});
      progress.hidden = false;
      for (let seq = 0, offset = 0; offset < file.size; seq++, offset += started.chunkSize) {
        const bytes = new Uint8Array(await file.slice(offset, offset + started.chunkSize).arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        await call("file.append", {id: started.id, seq, data: btoa(binary)});
        progress.value = Math.min(1, (offset + bytes.length) / file.size);
      }
      await call("file.finish", {id: started.id});
      box.querySelector("input[name=download]").value = started.id;
      box.querySelector("[data-download-name]").textContent = file.name;
      notify(commerceText(ctx.route.lang,"fileUploaded"));
    });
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
    for (const key of ["view","sort","category","currency"]) if (ctx.query[key]) params.set(key,ctx.query[key]);
    if (ctx.route.name === "category") params.set("category",ctx.route.params.id);
    if (v.q?.trim()) params.set("q",v.q.trim());
    navigate(ui.L("search") + "?" + params);
    return;
  }
  return run(async () => {
    if(mode==="passkey"){
      const {passkeyClient} = await passkeyModule();
      await passkeyClient().enroll(v.password);f.reset();notify(ui.t("saved"));return;
    }
    const shopAuth = !ctx.native && ctx.state.shopAuth === true;
    if (shopAuth && mode === "shopRecoveryRotate") {
      const result = await postAccountAction("account.recovery.rotate",{password:v.password});
      if (typeof result?.recoveryCode !== "string" || !result.recoveryCode) throw Error("internal");
      f.reset();
      showRecoveryBackup(result.recoveryCode,shopAuthURL("account"),"recoveryCode");
      return;
    }
    if (shopAuth && mode === "shopResetMail") {
      await postAccountAction("password.reset.request",{email:v.email,lang:ctx.route.lang});
      const sent = document.createElement("p");
      sent.setAttribute("role","status");
      sent.textContent = ui.t("resetSent");
      f.replaceWith(sent);
      return;
    }
    if (shopAuth && (mode === "shopResetCode" || mode === "shopResetToken")) {
      const proof = mode === "shopResetCode" ? {email:v.email,recoveryCode:v.recoveryCode.trim()} : {token:location.hash.slice(1)};
      let result;
      try {
        result = await postAccountAction("password.reset.complete",{...proof,password:v.password});
      } catch (error) {
        if (error.message === "credentials") error.message = "recoveryInvalid";
        throw error;
      }
      f.reset();
      history.replaceState(history.state,"",location.pathname + location.search);
      const destination = shopAuthURL("login");
      const canShowNotice = rememberSession("rgl-password-changed","1");
      if (typeof result?.recoveryCode === "string" && result.recoveryCode) {
        showRecoveryBackup(result.recoveryCode,destination,"passwordChanged");
      } else if (canShowNotice) location.replace(destination);
      else {
        const status = document.createElement("p");
        status.setAttribute("role","status");
        status.textContent = ui.t("resetDone");
        const login = Object.assign(document.createElement("a"),{className:"btn primary",href:destination,target:"_self",textContent:ui.t("login")});
        root.querySelector("[data-shop-reset] .account-panel").replaceChildren(status,login);
      }
      return;
    }
    if ((ctx.native || shopAuth) && (mode === "signup" || mode === "login")) {
      const result = await postAccountAction(mode === "signup" ? "account.register" : "account.login",v);
      if (shopAuth) {
        if (result?.signed !== true) throw Error("internal");
        const destination = shopAuthURL(null,Boolean(result.keyRequired || result.ownerSetup));
        f.reset();
        if (mode === "signup") {
          if (typeof result.recoveryCode !== "string" || !result.recoveryCode) throw Error("internal");
          showRecoveryBackup(result.recoveryCode,destination,"recoveryTitle");
        } else location.assign(destination);
        return;
      }
      if (result.requiresPasskey) {
        passkeyTicket = result.ticket;
        const next = returnRoute();
        const dest = ui.L("passkey") + (next !== "account" ? "?next="+next : "") + "#" + result.ticket;
        if (rememberSession("rgl-passkey-ticket",result.ticket)) location.assign(dest);
        else await navigate(dest);
        return;
      }
      location.assign(ui.L(returnRoute()));
      return;
    }
    if (mode === "add") {
      const id = f.dataset.id;
      if(ctx.native){ctx.state.cart=await call("basket.add",{id,qty:Number(v.qty),key:crypto.randomUUID()});render();}
      else await qty(id, Math.min(99, (ctx.state.cart[id] || 0) + Number(v.qty)));
      notify(ui.t("added"));
    } else if (mode === "checkout") {
      const current = quoteInput(f);
      if (!activeQuote || activeQuote.form !== f || JSON.stringify(current) !== JSON.stringify(activeQuote.input)) {
        await requestQuote(f);
        return;
      }
      const order = {currency:current.currency,lang:ctx.route.lang,voucher:current.voucher,
        expectedTotal:activeQuote.quote.total,terms:f.elements.terms.checked,key:checkoutKey};
      if (ctx.native) {
        const shipping = addressValues(v,"");
        const billing = f.elements.sameBilling.checked ? shipping : addressValues(v,"billing.");
        Object.assign(order,shipping,{email:v.email,billing});
      } else {
        order.demo = true;
      }
      let answer;
      try {
        answer = await call("checkout",order);
      } catch (error) {
        if (["cartChanged","quoteChanged","voucherInvalid"].includes(error.message)) await requestQuote(f);
        throw error;
      }
      checkoutKey = crypto.randomUUID();
      if (!ctx.scoped) await refresh();
      await navigate(ui.L("receipt", answer.id));
      if (ctx.native && answer.paymentRequired) await payOrder(answer.id);
    } else if (mode === "addresses") {
      const shipping = addressValues(v,"shipping.");
      const billing = f.elements.sameBilling.checked ? shipping : addressValues(v,"billing.");
      await call("profile.addresses",{billing,shipping});
      await navigate(ui.L("account"));
      notify(ui.t("saved"));
    } else if (mode === "register") {
      await call("register", {
        name: v.name
      });
      if (!ctx.scoped) await refresh();
      await navigate(ui.L("account"));
      notify(ui.t("saved"));
    } else if (mode === "product") {
      await call("product", productInput(f));
      dialog.close();
      await refresh();
      await loadAdmin();
      notify(ui.t("saved"));
    } else if (mode === "resetRequest") {
      await call("password.reset.request", {email: v.email, lang: ctx.route.lang});
      f.replaceWith(Object.assign(document.createElement("p"), {className:"rgl-inline-note", textContent:ui.t("resetSent")}));
    } else if (mode === "resetComplete") {
      await call("password.reset.complete", {token: location.hash.slice(1), password: v.password});
      history.replaceState(history.state,"",location.pathname);
      const done = document.createElement("p");
      done.className = "rgl-inline-note";
      done.textContent = ui.t("resetDone");
      const login = Object.assign(document.createElement("a"), {className:"btn primary", href:ui.L("login"), textContent:ui.t("login")});
      f.replaceWith(done, login);
    } else if (mode === "contact") {
      await call("contact.send", {name: v.name, email: v.email, message: v.message, website: v.website || "", lang: ctx.route.lang});
      f.reset();
      notify(ui.t("contactSent"));
    } else if (mode === "design") {
      await call("design", theme(f));
      await refresh();
      notify(ui.t("saved"));
    }
  });
});
addEventListener("popstate", () => navigate(location.href, false));
syncLocation();
if (ctx.native) render();
else {
  mountShopReset();
  mountAccountKeys();
  mountDemo();
  void mountAdmin();
  installConsent(ctx.route.lang);
  void mountCheckout();
}
addEventListener("hashchange",mountShopReset);
if (ctx.state.shopAuth === true && ctx.route.name === "login" && sessionValue("rgl-password-changed")) {
  rememberSession("rgl-password-changed","");
  notify(ui.t("resetDone"));
}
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
