import { componentPage } from "./components.js";
import { icon, brandMark } from "./icons.js";
import { router } from "../framework/router.mjs";
import { internationalize } from "../framework/i18n.mjs";
export const esc = x => String(x ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
})[c]);
const cats = ["light", "table", "living", "desk"];
const fontValues = {
  system: '"Inter","Helvetica Neue",Arial,sans-serif',
  serif: 'Georgia,serif',
  mono: 'ui-monospace,monospace'
};
export function designVars(d) {
  return {
    "--ink": d.ink,
    "--paper": d.paper,
    "--surface": d.surface,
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
export function view(context) {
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
  const ico = (name, label, act) => '<button type="button" class="icon-button" aria-label="' + esc(t(label)) + '" title="' + esc(t(label)) + '" data-act="' + act + '">' + icon(name) + '</button>';
  const formInput = (name, label, type = "text", value = "", opts = "") => '<label class="field"><span>' + esc(t(label)) + '</span><input name="' + esc(name) + '" type="' + type + '" value="' + esc(value) + '" ' + opts + '></label>';
  const select = (name, label, keys, value) => '<label class="field"><span>' + esc(t(label)) + '</span><select name="' + name + '">' + keys.map(k => '<option value="' + esc(k) + '" ' + (k === value ? "selected" : "") + '>' + esc(t(k)) + '</option>').join("") + '</select></label>';
  const wordmark = () => '<span class="wordmark">' + (d.logo ? '<img class="custom-logo" src="' + esc(d.logo) + '" alt="">' : brandMark()) + esc(d.brand) + '</span>';
  const linksNav = () => T("catalog") + T("categories") + A("faq", t("service")) + T("components");
  function switchLang() {
    const other = lang === "de" ? "en" : "de",
      dest = r.name === "missing" ? "/" + other : L(r.name, r.params?.id, other);
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v)).toString();
    return '<a class="lang" hreflang="' + other + '" aria-label="' + t("mobileLang") + '" href="' + esc(dest + (qs ? "?" + qs : "")) + '"><b>' + lang.toUpperCase() + '</b><span>/</span>' + other.toUpperCase() + '</a>';
  }
  function header() {
    if (r.header === "hidden") return "";
    return '<header class="site-header" data-mode="' + (r.header === "compact" ? "sticky" : esc(["normal", "fixed", "sticky"].includes(r.header) ? r.header : d.header)) + '"><div class="wrap header-inner">' + A("home", wordmark(), "brand") + '<nav class="head-links" aria-label="' + t("pageNav") + '">' + (r.header === "compact" ? T("catalog") : linksNav()) + '</nav><div class="head-tools">' + switchLang() + '<span class="tool-divider"></span>' + ico("search", "search", "search") + '<a class="icon-button account-link" href="' + url("account") + '" aria-label="' + t("account") + '">' + icon("user") + '</a><a class="bag" href="' + url("cart") + '" aria-label="' + t("cart") + ' (' + bag + ')">' + icon("bag") + '<span data-bind="cart.count">' + bag + '</span></a><span class="mobile-menu">' + ico("menu", "menu", "menu") + '</span></div></div></header>';
  }
  function footer() {
    return '<footer class="footer" data-mode="' + esc(d.footer || "normal") + '"><div class="wrap footer-grid"><div>' + A("home", wordmark(), "brand") + '<p>' + t("footerLine") + '</p></div><div class="footer-links">' + T("catalog") + T("categories") + T("faq") + T("account") + '</div><div class="footer-links">' + T("imprint") + T("terms") + T("privacy") + (s.identity.admin ? T("admin") : "") + '</div></div></footer>';
  }
  function card(p) {
    return '<article class="card"><a href="' + url("product", p.id) + '" class="product-image"><img src="' + esc(p.image) + '" alt="' + esc(p.name + " · " + p.kind[lang]) + '" loading="lazy"></a><div class="card-info"><div><a class="card-name" href="' + url("product", p.id) + '">' + esc(p.name) + '</a><div class="muted small">' + esc(p.kind[lang]) + '</div></div><span class="price">' + money(p.price) + '</span></div></article>';
  }
  function productSet() {
    let list = items.slice();
    const cat = r.name === "category" ? r.params.id : query.category;
    if (cat && cats.includes(cat)) list = list.filter(p => p.category === cat);
    if (query.q) {
      const q = query.q.trim().toLocaleLowerCase(lang);
      list = list.filter(p => [p.name, p.kind[lang], p.material[lang], t(p.category)].some(v => v.toLocaleLowerCase(lang).includes(q)));
    }
    if (query.sort === "low") list.sort((a, b) => a.price - b.price);
    if (query.sort === "high") list.sort((a, b) => b.price - a.price);
    if (query.sort === "nameSort") list.sort((a, b) => a.name.localeCompare(b.name, lang));
    return list;
  }
  function catalog(home = false) {
    const list = productSet(),
      active = r.name === "category" ? r.params.id : query.category;
    const chip = k => {
      const u = new URL(L(r.name === "home" ? "home" : r.name === "search" ? "search" : "catalog"), "https://shop.local");
      if (k) u.searchParams.set("category", k);
      if (query.view==="table")u.searchParams.set("view","table");
      if (query.sort) u.searchParams.set("sort", query.sort);
      if (query.q) u.searchParams.set("q", query.q);
      return '<a href="' + esc(u.pathname + u.search + (home ? "#collection" : "")) + '" class="chip ' + ((active || "") === (k || "") ? "selected" : "") + '">' + esc(t(k || "all")) + '</a>';
    };
    const table=query.view==="table";
    const viewLink=(mode,label,symbol)=>{const u=new URLSearchParams(query);u.set("view",mode);return '<a class="chip '+((table?"table":"cards")===mode?"selected":"")+'" href="'+esc(L(r.name,r.params?.id)+"?"+u.toString()+(home?"#collection":""))+'">'+icon(symbol)+esc(t(label))+'</a>';};
    const switcher='<div class="kit-actions view-choice">'+viewLink("cards","cards","grid")+viewLink("table","tableView","tableView")+'</div>';
    const result=table?'<div class="wa-table-wrap"><table class="wa-table"><thead><tr>'+["name","category","material","price"].map(k=>'<th scope="col">'+esc(t(k))+'</th>').join("")+'</tr></thead><tbody>'+list.map(p=>'<tr><th scope="row">'+A("product",esc(p.name),"under",p.id)+'</th><td>'+esc(t(p.category))+'</td><td>'+esc(p.material[lang])+'</td><td>'+money(p.price)+'</td></tr>').join("")+'</tbody></table></div>':'<div class="product-grid">'+list.map(card).join("")+'</div>';
    const heading = home ? t("curated") : r.name === "category" ? t(r.params.id) : t(r.name);
    return '<section class="collection wrap" id="collection"><div class="section-title"><' + (home ? "h2" : "h1") + '>' + esc(heading) + '</' + (home ? "h2" : "h1") + '><span class="count">' + t(list.length === 1 ? "oneObject" : "objects", {
      n: list.length
    }) + '</span></div>' + (r.name === "search" ? searchForm() : "") + '<div class="filter-row"><div class="chips">' + ["", ...cats].map(chip).join("") + '</div><label class="sort">' + icon("sliders") + '<span>' + t("sort") + '</span><select aria-label="' + t("sort") + '" data-sort>' + ["featured", "low", "high", "nameSort"].map(k => '<option ' + (query.sort === k ? "selected" : "") + ' value="' + k + '">' + esc(t(k)) + '</option>').join("") + '</select></label>'+switcher+'</div>'+result + (!list.length ? '<div class="empty"><p>' + t("noResults") + '</p>' + T("catalog", "btn") + '</div>' : "") + '</section>';
  }
  function hero() {
    return '<section class="hero wrap">' + context.views[lang].hero + '<div class="hero-photo"><img fetchpriority="high" src="/img/hero.webp" alt="' + esc(lang === "de" ? "Chromleuchte und blauer Keramikbecher im Seitenlicht" : "Chrome lamp and blue ceramic cup in side light") + '">' + (items.some(p => p.id === "arc") ? A("product", '<span class="dot"></span> Arc <span class="photo-sep">/</span> ' + esc(items.find(p => p.id === "arc").kind[lang]), "photo-tag", "arc") : "") + '</div></section>';
  }
  function searchForm() {
    return '<form data-form="search" class="search-form">' + icon("search") + '<input name="q" aria-label="' + t("search") + '" value="' + esc(query.q || "") + '" placeholder="' + t("searchPrompt") + '"><button class="btn">' + t("searchGo") + '</button></form>';
  }
  function productPage() {
    const p = items.find(p => p.id === r.params.id);
    if (!p) return missing();
    return '<div class="wrap page"><div class="crumb">' + T("catalog") + ' / ' + A("category", esc(t(p.category)), "", p.category) + '</div><div class="detail-grid"><img class="detail-picture" src="' + esc(p.image) + '" alt="' + esc(p.name) + '"><div class="detail-copy"><div class="eyebrow">' + esc(p.kind[lang]) + '</div><h1>' + esc(p.name) + '</h1><div class="detail-price" data-bind="product.price" data-watch="' + esc(p.id) + '">' + money(p.price) + '</div><p>' + esc(p.description[lang]) + '</p><form data-form="add" data-id="' + esc(p.id) + '" class="add-row"><label>' + t("qty") + ' <input type="number" min="1" max="99" name="qty" value="1" required></label><button class="btn primary">' + icon("bag") + t("add") + '</button></form><dl class="spec"><dt>' + t("material") + '</dt><dd>' + esc(p.material[lang]) + '</dd><dt>' + t("size") + '</dt><dd>' + esc(p.size) + '</dd></dl></div></div><h2 class="related-title">' + t("more") + '</h2><div class="product-grid">' + items.filter(x => x.id !== p.id).slice(0, 3).map(card).join("") + '</div></div>';
  }
  function categoryPage() {
    return '<section class="page wrap"><h1>' + t("categories") + '</h1><div class="cat-grid">' + cats.map(c => {
      const group = items.filter(p => p.category === c);
      return A("category", (group[0] ? '<img src="' + esc(group[0].image) + '" alt="">' : icon(c)) + '<div><h2>' + esc(t(c)) + '</h2><span>' + t(group.length === 1 ? "oneObject" : "objects", {
        n: group.length
      }) + '</span></div>', "category-card", c);
    }).join("") + '</div></section>';
  }
  function cartRows() {
    return Object.entries(s.cart).map(([id, qty]) => ({
      id,
      qty,
      p: items.find(x => x.id === id)
    }));
  }
  function total() {
    return cartRows().reduce((n, x) => n + (x.p?.price || 0) * x.qty, 0);
  }
  function summary() {
    return '<aside class="panel summary"><h2>' + t("checkoutSummary") + '</h2>' + cartRows().map(({
      p,
      qty
    }) => '<div class="receipt-line"><span>' + esc(p?.name || t("unavailable")) + ' × ' + qty + '</span><b>' + money((p?.price || 0) * qty) + '</b></div>').join("") + '<div class="total"><b>' + t("sum") + '</b><b>' + money(total()) + '</b></div></aside>';
  }
  function cart() {
    const rows = cartRows();
    return '<section class="wrap page"><h1>' + t("cart") + '</h1>' + (!rows.length ? '<div class="empty">' + icon("bag") + '<h2>' + t("empty") + '</h2>' + A("catalog", t("shopAgain"), "btn primary") + '</div>' : '<div class="split"><div>' + rows.map(({
      p,
      id,
      qty
    }) => '<div class="cart-row">' + (p ? '<img src="' + esc(p.image) + '" alt="">' : "") + '<div class="grow">' + (p ? A("product", esc(p.name), "card-name", p.id) : t("unavailable")) + '<p>' + esc(p?.kind[lang] || "") + '</p><button class="text-btn" data-qty="0" data-id="' + esc(id) + '">' + t("remove") + '</button></div><div class="stepper"><button aria-label="' + t("minus") + '" data-id="' + esc(id) + '" data-qty="' + (qty - 1) + '">−</button><span>' + qty + '</span><button aria-label="' + t("plus") + '" data-id="' + esc(id) + '" data-qty="' + (qty + 1) + '" ' + (qty >= 99 ? "disabled" : "") + '>+</button></div><b>' + money((p?.price || 0) * qty) + '</b></div>').join("") + '</div><div>' + summary() + A("checkout", t("continue"), "btn primary full") + '</div></div>') + '</section>';
  }
  function checkout() {
    if (!cartRows().length) return cart();
    if (!s.identity.signed) return '<section class="wrap page narrow"><h1>'+t("checkout")+'</h1><p>'+t("checkoutLogin")+'</p><a class="btn primary" href="'+L("login")+'?next=checkout">'+t("login")+'</a> <a class="btn" href="'+L("register")+'?next=checkout">'+t("register")+'</a></section>';
    return '<section class="wrap page"><h1>' + t("checkout") + '</h1><div class="split"><form class="stack" data-form="checkout"><h2>' + t("delivery") + '</h2>' + formInput("name", "name", "text", s.profile?.name || "", 'required autocomplete="name"') + formInput("email", "email", "email", s.identity.email || "", 'required autocomplete="email"') + formInput("street", "street", "text", "", 'required autocomplete="street-address"') + '<div class="fields-two">' + formInput("postal", "postal", "text", "", 'required autocomplete="postal-code"') + formInput("city", "city", "text", "", 'required autocomplete="address-level2"') + '</div>' + select("country", "country", ["DE", "AT", "NL"], "DE") + '<div class="panel"><b>' + t("payment") + '</b><p>' + t("demoMethod") + '</p><small>' + t("demoNote") + '</small></div><label class="checkbox"><input type="checkbox" required name="terms">' + t("accept") + '</label>' + T("terms", "under") + '<button class="btn primary">' + t("demoPay") + '</button></form>' + summary() + '</div></section>';
  }
  const orderCard = o => '<div class="order-card">' + A("receipt", esc(o.id), "card-name", o.id) + '<span>' + i18n.date(o.created) + '</span><span>' + esc(t(o.status)) + '</span><b>' + money(o.total) + '</b></div>';
  function receipt() {
    const o = s.orders.find(x => x.id === r.params.id);
    const invoice=context.native&&o?'<div class="kit-actions"><a class="btn" download href="/api/invoices/'+esc(o.id)+'.pdf">'+t("invoicePdf")+'</a><button class="btn" data-invoice="'+esc(o.id)+'">'+t("emailInvoice")+'</button></div>':"";
    if (!o) return missing();
    return '<section class="wrap page narrow"><div class="eyebrow">' + t("receipt") + '</div><h1>' + t("thanks") + '</h1><section class="panel"><h2>' + esc(o.id) + '</h2><p>' + i18n.date(o.created) + ' · ' + t(o.status) + '</p>' + o.items.map(x => '<div class="receipt-line"><span>' + esc(x.name) + ' × ' + x.qty + '</span>' + money(x.price * x.qty) + '</div>').join("") + '<div class="total"><b>' + t("sum") + '</b><b>' + money(o.total) + '</b></div><p>' + t("demoNote") + '</p>'+invoice+'' + A("account", t("goAccount"), "btn") + '</section></section>';
  }
  function account() {
    const authLink = '<a class="btn primary" target="_top" href="/signin-with-chatgpt?return_to=' + encodeURIComponent(L(query.next==="checkout"?"checkout":r.name === "register" ? "register" : "account")) + '">' + t("authGo") + '</a>';
    let body = "";
    if (r.name === "register" && s.identity.signed) body = '<p>' + t("signupInfo") + '</p><form data-form="register" class="stack">' + formInput("name", "name", "text", s.profile?.name || "", 'required minlength="2" autocomplete="name"') + '<p>' + esc(s.identity.email) + '</p><button class="btn primary">' + t("saveProfile") + '</button></form>';else if (!s.identity.signed) body = '<p>' + t("authInfo") + '</p>' + authLink + ' ' + (r.name === "register" ? T("login", "btn") : T("register", "btn"));else body = '<p>' + t("signed") + ' <b>' + esc(s.identity.email) + '</b></p>' + (s.profile ? '<h2>' + esc(s.profile.name) + '</h2>' : A("register", t("accountNew"), "btn primary")) + ' <a class="btn" target="_top" href="/signout-with-chatgpt?return_to=' + encodeURIComponent(L("home")) + '">' + t("signout") + '</a>';
    if(context.native && !s.identity.signed){
      const signup=r.name==="register";
      body='<form data-form="'+(signup?"signup":"login")+'" class="stack">'+(signup?formInput("name","name","text","","required minlength=2 maxlength=100 autocomplete=name"):"")+formInput("email","email","email","","required autocomplete=email")+formInput("password","password","password","",signup?'required minlength=12 autocomplete=new-password':'required autocomplete=current-password')+'<button class="btn primary">'+t(signup?"register":"login")+'</button></form><p>'+'<a class="under" href="'+L(signup?"login":"register")+(context.query?.next==="checkout"?"?next=checkout":"")+'">'+t(signup?"login":"register")+'</a>'+'</p>';
    }else if(context.native && s.identity.signed && r.name!=="register"){
      body='<p>'+esc(s.identity.email)+'</p><h2>'+esc(s.profile?.name)+'</h2>'+T("register","btn")+' <button class="btn" data-act="logout">'+t("signout")+'</button>';
    }
    if(context.native&&s.identity.signed&&r.name==="account")body+='<form class="stack" data-form="passkey"><h3>'+t("addPasskey")+'</h3>'+formInput("password","password","password","","required autocomplete=current-password")+'<button class="btn">'+t("addPasskey")+'</button></form>';
    return '<section class="wrap page narrow"><h1>' + t(r.name) + '</h1><div class="panel">' + body + (s.identity.admin ? '<p>' + T("admin", "under") + ' · ' + T("editor", "under") + '</p>' : "") + '</div>' + (r.name === "account" ? '<h2 class="related-title">' + t("orders") + '</h2>' + (s.orders.map(orderCard).join("") || '<p>' + t("noOrders") + '</p>') : "") + '</section>';
  }
  function infos() {
    return '<section class="wrap page narrow"><h1>' + esc(t(r.name)) + '</h1>' + context.views[lang][r.name] + '</section>';
  }
  function missing() {
    return '<section class="wrap page narrow"><h1>' + t("missing") + '</h1>' + T("catalog", "btn primary") + '</section>';
  }
  function adminMenu() {
    const source = context.native ? '<a href="https://github.com/Maetti79/WebAssembler" target="_blank" rel="noopener">' : '<a href="/download/webassembler.zip" download>';
    return '<aside class="side-panel" data-mode="' + esc(d.side) + '"><button class="side-toggle btn" data-act="side">' + icon("menu") + t("designMenu") + '</button><nav>' + A("admin", icon("box") + '<span>' + t("admin") + '</span>', r.name === "admin" ? "current" : "") + A("editor", icon("sliders") + '<span>' + t("editor") + '</span>', r.name === "editor" ? "current" : "") + source + icon("file") + '<span>' + t("source") + '</span></a></nav></aside>';
  }
  function productForm(p) {
    p = p || {
      id: "",
      name: "",
      category: "living",
      price: 1000,
      kind: {
        de: "",
        en: ""
      },
      material: {
        de: "",
        en: ""
      },
      description: {
        de: "",
        en: ""
      },
      size: "",
      image: "/img/fold.webp",
      rank: items.length,
      active: true
    };
    return '<form data-form="product" class="stack">' + formInput("id", "id", "text", p.id, p.id ? 'readonly' : 'required pattern="[a-z0-9][a-z0-9-]*"') + formInput("name", "productName", "text", p.name, "required") + '<div class="fields-two">' + select("category", "category", cats, p.category) + formInput("price", "price", "number", (p.price / 100).toFixed(2), 'required step=".01" min=".01"') + '</div>' + ["kind", "material", "description"].map(k => '<fieldset><legend>' + t(k) + '</legend><div class="fields-two">' + ["de", "en"].map(l => '<label class="field">' + l.toUpperCase() + '<textarea required name="' + k + '_' + l + '">' + esc(p[k][l]) + '</textarea></label>').join("") + '</div></fieldset>').join("") + '<div class="fields-two">' + formInput("size", "size", "text", p.size, "required") + formInput("rank", "rank", "number", p.rank, 'min="0" max="10000" required') + '</div>' + uploadBox("image", p.image) + '<label class="checkbox"><input name="active" type="checkbox" ' + (p.active ? "checked" : "") + '>' + t("active") + '</label><button class="btn primary">' + t("save") + '</button></form>';
  }
  function uploadBox(name, value) {
    return '<div class="upload-box"><span>' + t(name) + '</span><input type="hidden" name="' + name + '" value="' + esc(value) + '"><img data-upload-preview src="' + esc(value || "/img/arc.webp") + '" alt="" ' + (!value ? "hidden" : "") + '><label class="upload-control">' + icon("upload") + t("upload") + '<input type="file" accept="image/png,image/webp,image/jpeg" data-upload="' + name + '"></label><small>' + t("uploadHint") + '</small>' + (name === "logo" ? '<button type="button" class="text-btn" data-act="clearlogo">' + t("logoReset") + '</button>' : "") + '</div>';
  }
  function editor() {
    const group = (key, html) => '<fieldset><legend>' + t(key) + '</legend>' + html + '</fieldset>';
    return '<form data-form="design" class="editor-form stack">' + group("brandDesign", formInput("brand", "brand", "text", d.brand, "required maxlength=28") + uploadBox("logo", d.logo)) + group("colors", '<div class="fields-two">' + ["accent", "ink", "paper", "surface"].map(k => formInput(k, k, "color", d[k])).join("") + '</div>') + group("type", select("font", "font", ["system", "serif", "mono"], d.font) + '<div class="fields-two">' + formInput("fontSize", "fontSize", "number", d.fontSize, 'min=14 max=22') + formInput("titleSize", "titleSize", "number", d.titleSize, 'min=44 max=110') + '</div>') + group("spacing", '<div class="fields-two">' + [["radius", 0, 32], ["space", 8, 32], ["margin", 12, 86], ["padding", 8, 40]].map(([k, a, b]) => formInput(k, k, "number", d[k], "min=" + a + " max=" + b)).join("") + '</div>' + select("shadow", "shadow", ["none", "soft", "deep"], d.shadow)) + group("fit", select("header", "header", ["sticky", "fixed", "normal"], d.header) + select("footer", "footer", ["normal", "sticky", "fixed"], d.footer || "normal") + select("side", "side", ["auto", "expanded", "rail", "drawer"], d.side)) + '<div class="actions"><button type="button" class="btn" data-act="reset">' + t("reset") + '</button><button class="btn primary">' + t("palette") + '</button></div></form>';
  }
  function manage() {
    if (!s.identity.admin) return '<section class="page wrap"><h1>' + t(r.name) + '</h1><p>' + t("noAccess") + '</p>' + T("account", "btn") + '</section>';
    const g = management;
    let body = "";
    if (r.name === "editor") {
      body = '<div class="editor-grid">' + editor() + '<div class="preview-panel"><div class="eyebrow">' + t("preview") + '</div><div class="sample panel"><div class="preview-brand" data-preview-brand>' + wordmark() + '</div><img src="/img/ripple.webp" alt=""><h2>Ripple</h2><p>' + t("table") + '</p><span class="btn primary">' + t("add") + '</span></div></div></div>';
    } else if (!g) body = '<div class="stack"><span class="spinner"></span>' + t("loading") + '</div>';else {
      body = '<div class="section-title"><h2>' + t("products") + '</h2><button class="btn primary" data-act="new">' + icon("plus") + t("newProduct") + '</button></div><div class="admin-list">' + g.products.map(p => '<div class="admin-row"><img src="' + esc(p.image) + '" alt=""><div class="grow"><b>' + esc(p.name) + '</b><small>' + esc(p.kind[lang]) + (p.active ? "" : " · " + t("unavailable")) + '</small></div><b>' + money(p.price) + '</b><button class="icon-button" aria-label="' + t("edit") + ' ' + esc(p.name) + '" data-edit="' + esc(p.id) + '">' + icon("edit") + '</button></div>').join("") + '</div><h2 class="related-title">' + t("orders") + '</h2>' + (g.orders.length ? g.orders.map(o => '<div class="admin-order"><b>' + esc(o.id) + '</b><span>' + esc(o.name) + ' · ' + money(o.total) + '</span><label>' + t("status") + ' <select data-status="' + esc(o.id) + '">' + ["new", "prepared", "complete"].map(k => '<option value="' + k + '" ' + (o.status === k ? "selected" : "") + '>' + t(k) + '</option>').join("") + '</select></label></div>').join("") : '<p>' + t("noOrders") + '</p>');
    }
    if(r.name==="admin" && g) body+='<div class="actions export-actions"><button class="btn" data-act="catalogExport">'+icon("file")+esc(t("catalogExport"))+'</button><span data-export-status role="status"></span></div>';
    return '<div class="wrap admin-wrap">' + adminMenu() + '<section class="admin-content"><h1>' + t(r.name) + '</h1>' + body + '</section></div>';
  }
  function content() {
    switch (r.name) {
      case "home":
        return hero() + catalog(true);
      case "passkey":return '<section class="wrap page narrow"><h1>Passkey</h1><p>'+t("passkeyConfirm")+'</p><button class="btn primary" data-act="confirmPasskey">'+t("confirm")+'</button></section>';
      case "components": return componentPage(lang,context.native&&s.identity.signed);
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
    menu: () => '<nav class="drawer-menu">' + linksNav() + T("search") + T("account") + T("cart") + (s.identity.admin ? T("admin") + T("editor") : "") + switchLang() + '</nav>',
    t,
    L,
    baseDesign
  };
}
