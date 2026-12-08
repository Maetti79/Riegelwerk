import {escapeHtml as esc} from "../collection.js";
import {icon} from "../icons.js";

const locales = ["de", "en", "fr", "it", "es"];

export function productInput(form) {
  const values = Object.fromEntries(new FormData(form));
  const result = {
    id: values.id, name: values.name, category: values.category, size: values.size,
    image: values.image, rank: Number(values.rank), active: form.elements.active.checked,
    price: Math.round(Number(values.price) * 100)
  };
  if (values.usdPrice?.trim()) result.usdPrice = Math.round(Number(values.usdPrice) * 100);
  // Native shop: inventory, tax class, further currencies and digital delivery.
  if (form.elements.type) {
    result.type = values.type;
    result.stock = values.stock?.trim() ? Number(values.stock) : null;
    if (values.taxClass) result.taxClass = values.taxClass;
    const prices = {};
    for (const [key, value] of Object.entries(values))
      if (key.startsWith("prices_")) prices[key.slice(7)] = value.trim() ? Math.round(Number(value) * 100) : null;
    if (Object.keys(prices).length) result.prices = prices;
    result.download = values.download || null;
  }
  for (const field of ["kind", "material", "description"]) {
    result[field] = {};
    for (const locale of locales) {
      const value = values[field + "_" + locale]?.trim();
      if (value) result[field][locale] = value;
    }
  }
  return result;
}

// Admin-only labels for the native inventory fields, in de, en, fr, it, es.
const inventoryLabels = {
  delivery:["Lager & Lieferung","Stock & delivery","Stock et livraison","Magazzino e consegna","Existencias y entrega"],
  type:["Produktart","Product type","Type de produit","Tipo di prodotto","Tipo de producto"],
  physical:["Physisch (Versand)","Physical (shipped)","Physique (expédié)","Fisico (spedito)","Físico (envío)"],
  digital:["Digital (Download)","Digital (download)","Numérique (téléchargement)","Digitale (download)","Digital (descarga)"],
  stock:["Lagerbestand (leer = unbegrenzt)","Stock (empty = unlimited)","Stock (vide = illimité)","Scorte (vuoto = illimitate)","Existencias (vacío = ilimitado)"],
  taxClass:["Steuerklasse","Tax class","Catégorie de TVA","Aliquota IVA","Tipo de IVA"],
  file:["Download-Datei","Download file","Fichier à télécharger","File da scaricare","Archivo descargable"],
  noFile:["Keine Datei","No file","Aucun fichier","Nessun file","Ningún archivo"],
  chooseFile:["Datei hochladen (max. 64 MiB)","Upload file (max. 64 MiB)","Téléverser (64 Mio max.)","Carica file (max 64 MiB)","Subir archivo (máx. 64 MiB)"],
};
export const inventoryLabel = (key, lang) => inventoryLabels[key]?.[locales.indexOf(lang)] || inventoryLabels[key]?.[1] || key;

const menuLabels = {
  overview:["Übersicht","Overview","Vue d’ensemble","Panoramica","Resumen"],
  statistics:["Statistiken","Statistics","Statistiques","Statistiche","Estadísticas"],
  sales:["Verkauf","Sales","Ventes","Vendite","Ventas"],
  invoices:["Rechnungen","Invoices","Factures","Fatture","Facturas"],
  vouchers:["Gutscheine","Vouchers","Chèques-cadeaux","Buoni regalo","Vales de regalo"],
  assortment:["Sortiment","Catalog","Catalogue","Catalogo","Catálogo"],
  products:["Produkte","Products","Produits","Prodotti","Productos"],
  images:["Produktbilder","Product images","Images des produits","Immagini dei prodotti","Imágenes de productos"],
  settings:["Einstellungen","Settings","Paramètres","Impostazioni","Ajustes"],
  business:["Händlerdaten","Merchant details","Informations du vendeur","Dati del venditore","Datos del vendedor"],
  delivery:["Versand und Steuern","Shipping and tax","Livraison et taxes","Spedizione e imposte","Envíos e impuestos"],
  runtime:["Zahlung, E-Mail und Server","Payments, email and server","Paiements, e-mail et serveur","Pagamenti, e-mail e server","Pagos, correo y servidor"],
  legal:["Rechtstexte","Legal pages","Pages juridiques","Pagine legali","Páginas legales"],
  content:["Shop-Texte","Shop texts","Textes de la boutique","Testi del negozio","Textos de la tienda"],
  messages:["Nachrichten","Messages","Messages","Messaggi","Mensajes"]
};
const menuGroups = [
  ["overview",[["admin","overview","overview","grid"],["admin","statistics","statistics","tableView"]]],
  ["sales",[["admin","orders","orders","bag"],["admin","customers","dashCustomers","user"],["admin","invoices","invoices","file"],["merchant","vouchers","vouchers","file"],["merchant","messages","messages","user"],["merchant","outbox","mailOutbox","file"]]],
  ["assortment",[["admin","products","products","box"],["merchant","categories","categories","grid"],["admin","images","images","upload"]]],
  ["settings",[["merchant","shop","shopIdentity","edit"],["merchant","business","business","user"],["merchant","delivery","delivery","box"],["merchant","runtime","runtime","sliders"],["merchant","content","content","edit"],["merchant","legal","legal","file"],["merchant","pages","pages","file"],["merchant","emails","mailTemplates","edit"],["merchant","invoiceTemplate","invoiceTemplate","file"],["merchant","apiKeys","apiKeys","sliders"],["editor","","editor","edit"]]]
];

export function shopAdmin({context,r,s,d,items,T,L,t,lang,cats,formInput,select,wordmark}) {
  const available = menuGroups.flatMap(([,links]) => links).filter(([route,key]) =>
    route === r.name && (context.native || (route !== "merchant" && key !== "invoices")));
  const active = available.find(([,key]) => key === context.query?.section) || available[0];
  const section = active?.[1] || "";
  const label = key => menuLabels[key]?.[locales.indexOf(lang)] || t(key);
  function adminMenu() {
    const groups = menuGroups.map(([group,links]) => {
      const entries = links.filter(([route,key]) => context.native || (route !== "merchant" && key !== "invoices"));
      const items = entries.map(([route,key,title,glyph]) => {
        const active = r.name === route && section === key;
        const href = L(route) + (key && key !== "overview" ? "?section=" + key : "");
        return '<a href="' + esc(href) + '" title="' + esc(label(title)) + '" aria-label="' + esc(label(title)) + '"' +
          (active ? ' class="current" aria-current="page"' : '') + '>' + icon(glyph) + '<span>' + esc(label(title)) + '</span></a>';
      });
      return '<div class="rgl-admin-group" role="group" aria-label="'+esc(label(group))+'"><p aria-hidden="true">'+
        esc(label(group))+'</p>'+items.join('')+'</div>';
    });
    return '<aside class="side-panel rgl-admin-side" data-mode="' + esc(d.side) + '"><button class="side-toggle btn" data-act="side" aria-controls="rgl-admin-navigation" aria-expanded="false">' +
      icon("menu") + esc(t("admin")) + '</button><nav id="rgl-admin-navigation" aria-label="' + esc(t("admin")) + '">' + groups.join("") + '</nav></aside>';
  }
  function productForm(p) {
    const options = s.commerce?.categories || cats.map(id => ({id,labels:{[lang]:t(id)}}));
    p = p || {id:"", name:"", category: options[0]?.id || "living", price:1000, rank:items.length, image:"/img/fold.webp", active:true};
    const category = '<label class="field"><span>' + esc(t("category")) + '</span><select name="category" required>' +
      options.map(({id, labels}) => '<option value="' + esc(id) + '" ' + (id === p.category ? 'selected' : '') + '>' + esc(labels?.[lang] || labels?.en || id) + '</option>').join("") + '</select></label>';
    function price(name, currency, required) {
      const amount = Number.isSafeInteger(p[name]) ? (p[name] / 100).toFixed(2) : "";
      return '<label class="field"><span>' + esc(t("dashUnitPrice")) + ' · ' + currency +
        '</span><input type="number" step=".01" min=".01" max="100000" name="' + name + '" value="' +
        amount + '" ' + (required ? 'required' : '') + '></label>';
    }
    const fields = ["kind","material","description"].map(key => '<fieldset><legend>' + esc(t(key)) + '</legend><div class="fields-two">' +
      locales.map(l => '<label class="field"><span>' + l.toUpperCase() + '</span><textarea lang="' + l + '" name="' + key + '_' + l + '" maxlength="1200" ' +
        (["de","en"].includes(l) ? 'required' : '') + '>' + esc(p[key]?.[l]) + '</textarea></label>').join("") + '</div></fieldset>').join("");
    return '<form data-form="product" class="stack">' + formInput("id","id","text",p.id,p.id ? 'readonly' : 'required maxlength="60" pattern="[a-z0-9][a-z0-9\\-]*"') +
      formInput("name","productName","text",p.name,'required maxlength="75"') + category + '<div class="fields-two">' +
      price("price","EUR",true) + (context.native ? price("usdPrice","USD",false) : '') + '</div>' + (context.native ? delivery(p) : '') + fields +
      '<div class="fields-two">' + formInput("size","size","text",p.size,'required maxlength="65"') + formInput("rank","rank","number",p.rank,'min="0" max="10000" required') + '</div>' +
      uploadBox("image",p.image) + '<label class="checkbox"><input name="active" type="checkbox" ' + (p.active ? 'checked' : '') + '>' + esc(t("active")) +
      '</label><button class="btn primary" data-rgl-element="product.save">' + esc(t("save")) + '</button></form>';
  }
  function delivery(p) {
    const L = key => esc(inventoryLabel(key, lang));
    const further = (s.commerce?.currencies || []).filter(code => code !== "EUR" && code !== "USD");
    const extra = further.map(code => {
      const amount = Number.isSafeInteger(p.prices?.[code]) ? (p.prices[code] / 100).toFixed(2) : "";
      return '<label class="field"><span>' + esc(t("dashUnitPrice")) + ' · ' + code + '</span><input type="number" step=".01" min=".01" max="100000" name="prices_' +
        code + '" value="' + amount + '"></label>';
    }).join("");
    const classes = s.commerce?.taxClasses || [];
    const taxSelect = classes.length > 1 ? '<label class="field"><span>' + L("taxClass") + '</span><select name="taxClass">' +
      classes.map(c => '<option value="' + esc(c.id) + '"' + ((p.taxClass || classes[0].id) === c.id ? ' selected' : '') + '>' +
        esc((c.labels?.[lang] || c.labels?.en || c.id) + ' · ' + (c.rateBps / 100).toLocaleString(lang) + ' %') + '</option>').join("") + '</select></label>' : '';
    const type = p.type || "physical";
    return '<fieldset data-delivery><legend>' + L("delivery") + '</legend>' + (extra ? '<div class="fields-two">' + extra + '</div>' : '') +
      '<div class="fields-two"><label class="field"><span>' + L("type") + '</span><select name="type" data-product-type>' +
      ["physical","digital"].map(k => '<option value="' + k + '"' + (type === k ? ' selected' : '') + '>' + L(k) + '</option>').join("") +
      '</select></label><label class="field"><span>' + L("stock") + '</span><input type="number" name="stock" min="0" max="1000000" step="1" value="' +
      (Number.isSafeInteger(p.stock) ? p.stock : "") + '"></label>' + taxSelect + '</div>' +
      '<div class="upload-box" data-download-box' + (type === "digital" ? '' : ' hidden') + '><span>' + L("file") + '</span><input type="hidden" name="download" value="' +
      esc(p.download || "") + '"><output data-download-name>' + esc(p.download ? p.download.slice(0, 8) + "…" : inventoryLabel("noFile", lang)) +
      '</output><label class="upload-control">' + icon("upload") + L("chooseFile") + '<input type="file" data-download-upload></label><progress data-download-progress max="1" value="0" hidden></progress></div></fieldset>';
  }
  function uploadBox(name, value) {
    return '<div class="upload-box"><span>' + t(name) + '</span><input type="hidden" name="' + name + '" value="' + esc(value) + '"><img data-upload-preview src="' + esc(value || "/img/arc.webp") + '" alt="" ' + (!value ? "hidden" : "") + '><label class="upload-control">' + icon("upload") + t("upload") + '<input type="file" accept="image/png,image/webp,image/jpeg" data-upload="' + name + '"></label><small>' + t("uploadHint") + '</small>' + (name === "logo" ? '<button type="button" class="text-btn" data-act="clearlogo">' + t("logoReset") + '</button>' : "") + '</div>';
  }
  function editor() {
    const group = (key, html) => '<fieldset><legend>' + t(key) + '</legend>' + html + '</fieldset>';
    return '<form data-form="design" class="editor-form stack">' + group("brandDesign", formInput("brand", "brand", "text", d.brand, "required maxlength=28") + uploadBox("logo", d.logo)) + group("colors", '<div class="fields-two">' + ["accent", "ink", "paper", "surface"].map(k => formInput(k, k, "color", d[k])).join("") + '</div>') + group("type", select("font", "font", ["system", "serif", "mono"], d.font) + '<div class="fields-two">' + formInput("fontSize", "fontSize", "number", d.fontSize, 'min=14 max=22') + formInput("titleSize", "titleSize", "number", d.titleSize, 'min=44 max=110') + '</div>') + group("spacing", '<div class="fields-two">' + [["radius", 0, 32], ["space", 8, 32], ["margin", 12, 86], ["padding", 8, 40]].map(([k, a, b]) => formInput(k, k, "number", d[k], "min=" + a + " max=" + b)).join("") + '</div>' + select("shadow", "shadow", ["none", "soft", "deep"], d.shadow)) + group("fit", select("header", "header", ["sticky", "fixed", "normal"], d.header) + select("footer", "footer", ["normal", "sticky", "fixed"], d.footer || "normal") + select("side", "side", ["auto", "expanded", "rail", "drawer"], d.side)) + '<div class="actions"><button type="button" class="btn" data-act="reset">' + t("reset") + '</button><button class="btn primary" data-rgl-element="design.save">' + t("palette") + '</button></div></form>';
  }
  function manage() {
    if (!s.identity.admin) return '<section class="page wrap"><h1>' + t(r.name) + '</h1><p>' + t("noAccess") + '</p>' + T("account", "btn") + '</section>';
    let body = "";
    if (r.name === "editor") {
      body = '<div class="editor-grid">' + editor() + '<div class="preview-panel"><div class="eyebrow">' + t("preview") + '</div><div class="sample panel"><div class="preview-brand" data-preview-brand>' + wordmark() + '</div><img src="/img/ripple.webp" alt=""><h2>Ripple</h2><p>' + t("table") + '</p><span class="btn primary">' + t("add") + '</span></div></div></div>';
    } else if (r.name === "merchant") {
      body = context.native ? '<div data-merchant-mount aria-busy="true"><p role="status">' + esc(t("loading")) + '</p></div>' :
        '<p>' + esc(t("noAccess")) + '</p>';
    } else {
      const inventory = '<details class="rgl-admin-inventory" data-admin-inventory' +
        (["products","images"].includes(section) ? ' open' : '') + '><summary>' + esc(label(section === "images" ? "images" : "products")) +
        '</summary><div data-products-host></div></details>';
      const orders = ["overview","statistics","orders","invoices"].includes(section) ? '<div data-orders-host><p role="status">' + esc(t("loading")) + '</p></div>' : '';
      const customers = ["overview","customers"].includes(section) ? '<div data-customers-host></div>' : '';
      const showProducts = ["overview","products","images"].includes(section);
      body = '<div data-admin-mount data-section="' + esc(section) + '" aria-busy="true">' + orders + customers + '</div>' +
        (showProducts ? inventory + '<div class="actions export-actions"><button class="btn" data-act="new">' + icon("plus") + esc(t("newProduct")) +
        '</button><button class="btn" data-act="catalogExport">' + icon("file") + esc(t("catalogExport")) + '</button><span data-export-status role="status"></span></div>' : '');
    }
    const heading = active ? label(active[2]) : t(r.name);
    return '<div class="wrap admin-wrap">' + adminMenu() + '<section class="admin-content"><h1>' + esc(heading) + '</h1>' + body + '</section></div>';
  }
  return {manage, productForm};
}
