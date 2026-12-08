import {shopLayout, sourceRepository} from "./shop/layout.js";
import {shopCatalog} from "./shop/catalog.js";
import {shopOrders} from "./shop/orders.js";
import {contactPage, customPage, legalPage, recoveryPage, storefrontCurrency} from "./shop/commerce.js";
import {shopAdmin} from "./shop/admin.js";
import { router } from "../framework/router.mjs";
import { internationalize } from "../framework/i18n.mjs";
import {escapeHtml as esc} from "./collection.js";
export {esc};
const defaultCategories = ["light", "table", "living", "desk"];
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
    currency = storefrontCurrency(s, query, context.native),
    categories = Array.isArray(s.commerce?.categories) ? s.commerce.categories : [],
    cats = categories.length ? categories.map(category => category.id) : defaultCategories,
    // Shop texts the merchant edited replace the built-in message of the same key.
    edited = s.commerce?.content || {},
    t = key => (typeof edited[key]?.[lang] === "string" && edited[key][lang].trim()) || i18n.get(key),
    categoryLabel = id => categories.find(category => category.id === id)?.labels?.[lang] || t(id),
    money = (cents, code = currency) => i18n.money(cents, code);
  const L = (n, id, l = lang) => links.link(n, l, id ? {
      id
    } : {}),
    priceLink = (n, id) => {
      const path = L(n, id);
      return !context.native && currency === "USD" ? path + "?currency=USD" : path;
    },
    url = (n, id) => esc(priceLink(n, id));
  const A = (n, label, cls = "", id) => '<a class="' + cls + '" href="' + url(n, id) + '">' + label + '</a>';
  const T = (n, cls = "", id) => A(n, esc(t(n)), cls, id);
  const items = s.products || [],
    bag = Object.values(s.cart || {}).reduce((a, b) => a + b, 0),
    d = s.design;
  const formInput = (name, label, type = "text", value = "", opts = "") => '<label class="field"><span>' + esc(t(label)) + '</span><input name="' + esc(name) + '" type="' + type + '" value="' + esc(value) + '" ' + opts + '></label>';
  const select = (name, label, keys, value) => '<label class="field"><span>' + esc(t(label)) + '</span><select name="' + name + '">' + keys.map(k => '<option value="' + esc(k) + '" ' + (k === value ? "selected" : "") + '>' + esc(t(k)) + '</option>').join("") + '</select></label>';
  function infos() {
    return '<section class="wrap page narrow"><h1>' + esc(t(r.name)) + '</h1>' + (context.views[lang] || context.views.en || {})[r.name] + '</section>';
  }
  function missing() {
    return '<section class="wrap page narrow"><h1>' + t("missing") + '</h1>' + T("catalog", "btn primary") + '</section>';
  }
  const asset = path => path.startsWith("/img/") || path.startsWith("/ui/") ? (context.assetBase || "") + path : path;
  const page = {asset,context,r,s,d,query,lang,items,A,T,L,url,t,money,i18n,formInput,select,missing,cats,categoryLabel,management,bag,currency,priceLink,matchRoute:links.match};
  const {wordmark,header,footer,menu} = shopLayout(page);
  const {catalog,hero,searchForm,productPage,categoryPage} = shopCatalog(page);
  const {cart,checkout,receipt,account,addresses,passwordReset,recoveryBackup} = shopOrders(page);
  const {manage,productForm} = shopAdmin({...page,wordmark});
  function content() {
    switch (r.name) {
      case "home":
        return hero() + catalog(true);
      case "passkey":return '<section class="wrap page narrow"><h1>Passkey</h1><p>'+t("passkeyConfirm")+'</p><button class="btn primary" data-act="confirmPasskey">'+t("confirm")+'</button></section>';
      case "developers": {
        const sample = items.find(p=>p.active);
        const inspectPath = sample ? url("product",sample.id) : url("home");
        const docs = sourceRepository + "/blob/main/docs/actions.md";
        return '<section class="wrap page narrow developer-page"><h1>' + esc(t("developers")) + '</h1>' + (context.views[lang] || context.views.en || {}).developers +
          '<div class="kit-actions"><button type="button" class="btn primary" data-inspect-toggle data-inspect-path="' + inspectPath + '">' + t("inspectStart") + '</button></div>' +
          '<nav class="kit-actions" aria-label="' + esc(t("developers")) + '"><a class="under" href="' + docs + '#http">' + esc(t("apiGuide")) +
          '</a><a class="under" href="' + docs + '#mcp">' + esc(t("mcpGuide")) +
          '</a>' + T("components","under") + '<a class="under" href="' + sourceRepository + '">GitHub</a></nav></section>';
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
      case "addresses":
        return addresses();
      case "reset":
        // Native shop: email link. Hosted shop: recovery code.
        if (context.native) return recoveryPage({r,t});
        return s.shopAuth === true ? passwordReset() : missing();
      case "account":
      case "register":
      case "login":
        return account();
      case "merchant":
      case "admin":
      case "editor":
        return s.identity.signed ? manage() : account(r.name);
      case "faq":
        return infos();
      case "contact":
        return contactPage({r,s,lang,t,native:context.native});
      case "verify":
        return context.native ? recoveryPage({r,t}) : missing();
      case "page":
        return s.commerce?.page && s.commerce.page.id === r.params.id ? customPage({s,lang}) : missing();
      case "imprint":
      case "privacy":
      case "terms":
      case "cookies":
        return legalPage(page);
      default:
        return missing();
    }
  }
  return {
    header,
    footer,
    content,
    searchForm,
    recoveryBackup,
    productForm,
    menu,
    t,
    money,
    currency,
    L,
    baseDesign
  };
}
