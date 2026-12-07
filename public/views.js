import {shopLayout, sourceRepository} from "./shop/layout.js";
import {shopCatalog} from "./shop/catalog.js";
import {shopOrders} from "./shop/orders.js";
import {shopAdmin} from "./shop/admin.js";
import { router } from "../framework/router.mjs";
import { internationalize } from "../framework/i18n.mjs";
import {escapeHtml as esc} from "./collection.js";
export {esc};
const cats = ["light", "table", "living", "desk"];
const fontValues = {
  system: '"Inter","Helvetica Neue",Arial,sans-serif',
  serif: 'Georgia,serif',
  mono: '"JetBrains Mono",ui-monospace,monospace'
};
export function designVars(d) {
  return {
    "--rgl-brand-blue": d.accent,
    "--rgl-radius": d.radius + "px",
    "--ink": "light-dark("+d.ink+",var(--rgl-foreground))",
    "--paper": "light-dark("+d.paper+",var(--rgl-background))",
    "--surface": "light-dark("+d.surface+",var(--rgl-muted))",
    "--accent": d.accent,
    "--radius": d.radius + "px",
    "--gap": d.space + "px",
    "--gutter": d.margin + "px",
    "--pad": d.padding + "px",
    "--base": d.fontSize + "px",
    "--display": d.titleSize + "px",
    "--font": fontValues[d.font],
    "--elevation": {
      none: "none",
      soft: "0 10px 32px #16171116",
      deep: "0 18px 44px #16171133"
    }[d.shadow]
  };
}
export function view(context, componentPage) {
  const {
      state: s,
      route: r,
      routes,
      messages,
      query = {},
      management,
      baseDesign
    } = context,
    lang = r.lang || "de",
    links = router(routes),
    i18n = internationalize(messages, lang),
    t = i18n.get,
    money = i18n.money;
  const L = (n, id, l = lang) => links.link(n, l, id ? {
      id
    } : {}),
    url = (n, id) => esc(L(n, id));
  const A = (n, label, cls = "", id) => '<a class="' + cls + '" href="' + url(n, id) + '">' + label + '</a>';
  const T = (n, cls = "", id) => A(n, esc(t(n)), cls, id);
  const items = s.products || [],
    bag = Object.values(s.cart || {}).reduce((a, b) => a + b, 0),
    d = s.design;
  const formInput = (name, label, type = "text", value = "", opts = "") => '<label class="field"><span>' + esc(t(label)) + '</span><input name="' + esc(name) + '" type="' + type + '" value="' + esc(value) + '" ' + opts + '></label>';
  const select = (name, label, keys, value) => '<label class="field"><span>' + esc(t(label)) + '</span><select name="' + name + '">' + keys.map(k => '<option value="' + esc(k) + '" ' + (k === value ? "selected" : "") + '>' + esc(t(k)) + '</option>').join("") + '</select></label>';
  function infos() {
    return '<section class="wrap page narrow"><h1>' + esc(t(r.name)) + '</h1>' + context.views[lang][r.name] + '</section>';
  }
  function frameworkStory() {
    // These permalinks show the exact example presented in this release.
    const source = sourceRepository + "/blob/f84f7f5dc9b327e01ff8bc015a766aae90ceb74c/shop/";
    const product = items.find(item => item.active);
    const tryProduct = product ? A("product", esc(t("tryItem")), "under", product.id) : "";
    return '<section class="wrap framework-story" id="riegelwerk">' + context.views[lang].frameworkStory +
      '<div class="kit-actions">' + tryProduct + T("developers", "under") +
      '<a class="under" href="' + source + 'shop.rgl#L22-L38">' + esc(t("sourceShop")) + '</a><a class="under" href="' +
      source + 'views.rgl#L46-L56">' + esc(t("sourceViews")) + '</a></div></section>';
  }
  function missing() {
    return '<section class="wrap page narrow"><h1>' + t("missing") + '</h1>' + T("catalog", "btn primary") + '</section>';
  }
  const asset = path => path.startsWith("/img/") || path.startsWith("/ui/") ? (context.assetBase || "") + path : path;
  const page = {asset,context,r,s,d,query,lang,items,A,T,L,url,t,money,i18n,formInput,select,missing,cats,management,bag};
  const {wordmark,header,footer,menu} = shopLayout(page);
  const {catalog,hero,searchForm,productPage,categoryPage} = shopCatalog(page);
  const {cart,checkout,receipt,account} = shopOrders(page);
  const {manage,productForm} = shopAdmin({...page,wordmark});
  function content() {
    switch (r.name) {
      case "home":
        return hero() + catalog(true) + frameworkStory();
      case "passkey":return '<section class="wrap page narrow"><h1>Passkey</h1><p>'+t("passkeyConfirm")+'</p><button class="btn primary" data-act="confirmPasskey">'+t("confirm")+'</button></section>';
      case "developers": {
        const sample = items.find(p=>p.active);
        const inspectPath = sample ? url("product",sample.id) : url("home");
        const docs = sourceRepository + "/blob/main/docs/actions.md";
        return '<section class="wrap page narrow developer-page"><h1>' + esc(t("developers")) + '</h1>' + context.views[lang].developers +
          '<div class="kit-actions"><button type="button" class="btn primary" data-inspect-toggle data-inspect-path="' + inspectPath + '">' + t("inspectStart") + '</button></div>' +
          '<nav class="kit-actions" aria-label="' + esc(t("developers")) + '"><a class="under" href="' + docs + '#http">' + esc(t("apiGuide")) +
          '</a><a class="under" href="' + docs + '#mcp">' + esc(t("mcpGuide")) +
          '</a><a class="under" href="' + sourceRepository + '">GitHub</a></nav></section>';
      }
      case "components": return componentPage ? componentPage(lang,context.native&&s.identity.signed) :
        '<section class="wrap page" role="status"><span class="spinner"></span> ' + esc(t("loading")) + '</section>';
      case "catalog":
      case "search":
        return catalog();
      case "category":
        return cats.includes(r.params.id) ? catalog() : missing();
      case "categories":
        return categoryPage();
      case "product":
        return productPage();
      case "cart":
        return cart();
      case "checkout":
        return checkout();
      case "receipt":
        return receipt();
      case "account":
      case "register":
      case "login":
        return account();
      case "admin":
      case "editor":
        return manage();
      case "faq":
      case "imprint":
      case "privacy":
      case "terms":
        return infos();
      default:
        return missing();
    }
  }
  return {
    header,
    footer,
    content,
    searchForm,
    productForm,
    menu,
    t,
    L,
    baseDesign
  };
}
