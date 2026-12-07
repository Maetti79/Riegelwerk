import {escapeHtml as esc} from "../collection.js";
import {icon} from "../icons.js";

export function shopAdmin({context, r, s, d, management, items, A, T, t, lang, cats, money, formInput, select, wordmark}) {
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
    return '<form data-form="product" class="stack">' + formInput("id", "id", "text", p.id, p.id ? 'readonly' : 'required pattern="[a-z0-9][a-z0-9-]*"') + formInput("name", "productName", "text", p.name, "required") + '<div class="fields-two">' + select("category", "category", cats, p.category) + formInput("price", "price", "number", (p.price / 100).toFixed(2), 'required step=".01" min=".01"') + '</div>' + ["kind", "material", "description"].map(k => '<fieldset><legend>' + t(k) + '</legend><div class="fields-two">' + ["de", "en"].map(l => '<label class="field">' + l.toUpperCase() + '<textarea required name="' + k + '_' + l + '">' + esc(p[k][l]) + '</textarea></label>').join("") + '</div></fieldset>').join("") + '<div class="fields-two">' + formInput("size", "size", "text", p.size, "required") + formInput("rank", "rank", "number", p.rank, 'min="0" max="10000" required') + '</div>' + uploadBox("image", p.image) + '<label class="checkbox"><input name="active" type="checkbox" ' + (p.active ? "checked" : "") + '>' + t("active") + '</label><button class="btn primary" data-wa-element="product.save">' + t("save") + '</button></form>';
  }
  function uploadBox(name, value) {
    return '<div class="upload-box"><span>' + t(name) + '</span><input type="hidden" name="' + name + '" value="' + esc(value) + '"><img data-upload-preview src="' + esc(value || "/img/arc.webp") + '" alt="" ' + (!value ? "hidden" : "") + '><label class="upload-control">' + icon("upload") + t("upload") + '<input type="file" accept="image/png,image/webp,image/jpeg" data-upload="' + name + '"></label><small>' + t("uploadHint") + '</small>' + (name === "logo" ? '<button type="button" class="text-btn" data-act="clearlogo">' + t("logoReset") + '</button>' : "") + '</div>';
  }
  function editor() {
    const group = (key, html) => '<fieldset><legend>' + t(key) + '</legend>' + html + '</fieldset>';
    return '<form data-form="design" class="editor-form stack">' + group("brandDesign", formInput("brand", "brand", "text", d.brand, "required maxlength=28") + uploadBox("logo", d.logo)) + group("colors", '<div class="fields-two">' + ["accent", "ink", "paper", "surface"].map(k => formInput(k, k, "color", d[k])).join("") + '</div>') + group("type", select("font", "font", ["system", "serif", "mono"], d.font) + '<div class="fields-two">' + formInput("fontSize", "fontSize", "number", d.fontSize, 'min=14 max=22') + formInput("titleSize", "titleSize", "number", d.titleSize, 'min=44 max=110') + '</div>') + group("spacing", '<div class="fields-two">' + [["radius", 0, 32], ["space", 8, 32], ["margin", 12, 86], ["padding", 8, 40]].map(([k, a, b]) => formInput(k, k, "number", d[k], "min=" + a + " max=" + b)).join("") + '</div>' + select("shadow", "shadow", ["none", "soft", "deep"], d.shadow)) + group("fit", select("header", "header", ["sticky", "fixed", "normal"], d.header) + select("footer", "footer", ["normal", "sticky", "fixed"], d.footer || "normal") + select("side", "side", ["auto", "expanded", "rail", "drawer"], d.side)) + '<div class="actions"><button type="button" class="btn" data-act="reset">' + t("reset") + '</button><button class="btn primary" data-wa-element="design.save">' + t("palette") + '</button></div></form>';
  }
  function manage() {
    if (!s.identity.admin) return '<section class="page wrap"><h1>' + t(r.name) + '</h1><p>' + t("noAccess") + '</p>' + T("account", "btn") + '</section>';
    const g = management;
    let body = "";
    if (r.name === "editor") {
      body = '<p><button class="btn" type="button" data-inspect-toggle>' + t("inspector") + '</button></p><div class="editor-grid">' + editor() + '<div class="preview-panel"><div class="eyebrow">' + t("preview") + '</div><div class="sample panel"><div class="preview-brand" data-preview-brand>' + wordmark() + '</div><img src="/img/ripple.webp" alt=""><h2>Ripple</h2><p>' + t("table") + '</p><span class="btn primary">' + t("add") + '</span></div></div></div>';
    } else if (!g) body = '<div class="stack"><span class="spinner"></span>' + t("loading") + '</div>';else {
      body = '<div class="section-title"><h2>' + t("products") + '</h2><button class="btn primary" data-act="new">' + icon("plus") + t("newProduct") + '</button></div><div class="admin-list">' + g.products.map(p => '<div class="admin-row"><img src="' + esc(p.image) + '" alt=""><div class="grow"><b>' + esc(p.name) + '</b><small>' + esc(p.kind[lang]) + (p.active ? "" : " · " + t("unavailable")) + '</small></div><b>' + money(p.price) + '</b><button class="icon-button" aria-label="' + t("edit") + ' ' + esc(p.name) + '" data-edit="' + esc(p.id) + '">' + icon("edit") + '</button></div>').join("") + '</div><h2 class="related-title">' + t("orders") + '</h2>' + (g.orders.length ? g.orders.map(o => '<div class="admin-order"><b>' + esc(o.id) + '</b><span>' + esc(o.name) + ' · ' + money(o.total) + '</span><label>' + t("status") + ' <select data-status="' + esc(o.id) + '">' + ["new", "prepared", "complete"].map(k => '<option value="' + k + '" ' + (o.status === k ? "selected" : "") + '>' + t(k) + '</option>').join("") + '</select></label></div>').join("") : '<p>' + t("noOrders") + '</p>');
    }
    if(r.name==="admin" && g) body+='<div class="actions export-actions"><button class="btn" data-act="catalogExport">'+icon("file")+esc(t("catalogExport"))+'</button><span data-export-status role="status"></span></div>';
    return '<div class="wrap admin-wrap">' + adminMenu() + '<section class="admin-content"><h1>' + t(r.name) + '</h1>' + body + '</section></div>';
  }
  return {manage, productForm};
}
