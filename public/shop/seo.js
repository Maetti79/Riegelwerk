import {languages} from "../../framework/i18n.mjs";

const openGraphLocale = {de:"de_DE", en:"en_GB", fr:"fr_FR", it:"it_IT", es:"es_ES"};
const sections = ["home", "catalog", "categories", "faq", "developers"];
const pageTitles = {home:"heroSmall", reset:"forgotPassword"};
const defaultCategories = ["light", "table", "living", "desk"];
const slug = /^[a-z0-9][a-z0-9-]{0,59}$/;
const esc = value => String(value).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[c]);
const scriptJson = value => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,
  c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

export function seoConfig(origin = "", index = false, offers = false) {
  // A deployment supplies this value. Never infer a canonical origin from Host.
  origin = typeof origin === "string" ? origin.toLowerCase().replace(/\/$/, "") : "";
  const parts = origin.length <= 270 && /^(https?):\/\/(\[::1\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?$/.exec(origin);
  const local = parts && ["localhost", "127.0.0.1", "[::1]"].includes(parts[2]);
  if (!parts || (parts[1] !== "https" && !local) ||
      (!local && (parts[2].length > 253 || !parts[2].split(".").every(
        label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))) ||
      (parts[3] && (Number(parts[3]) < 1 || Number(parts[3]) > 65535))) origin = "";
  const enabled = value => value === true || value === "true";
  return {origin, index: Boolean(origin) && enabled(index), offers: enabled(offers)};
}

function pathFor(routes, name, lang, id = "") {
  const part = routes.find(row => row.name === name)?.paths?.[lang];
  if (typeof part !== "string" || (part.includes(":id") && !slug.test(id))) return "";
  return "/" + lang + (part ? "/" + part.replace(":id", id) : "");
}

function imagePath(value) {
  return typeof value === "string" &&
    /^\/(?:img\/[a-z0-9-]+\.webp|media\/[a-f0-9-]{32,36}\.(?:png|webp|jpeg))$/.test(value) ? value : "";
}

// The first 160 characters of a text on one line, cut at a word (as in native/seo.cpp).
function summary(text) {
  const flat = String(text).replace(/[\n\r\t]/g, " ");
  if (flat.length <= 160) return flat;
  let cut = flat.lastIndexOf(" ", 157);
  if (cut < 80) cut = 157;
  return flat.slice(0, cut) + "…";
}
function headTags(page, routes, messages, config, status) {
  const lang = languages.includes(page.route?.lang) ? page.route.lang : "de";
  const categories = page.state?.commerce?.categories?.map(category => category.id) || defaultCategories;
  const categoryLabel = id => page.state?.commerce?.categories?.find(category => category.id === id)?.labels?.[lang] || t(id);
  const defaultCurrency = page.state?.commerce?.currency === "USD" ? "USD" : "EUR";
  const selected = page.state?.currency || page.query?.currency || defaultCurrency;
  const currency = selected === "USD" ? "USD" : "EUR";
  const t = key => messages[key]?.[lang] || messages[key]?.de || key;
  const brand = page.state?.design?.brand || "Riegelwerk";
  let name = page.route?.name || "missing", id = page.route?.params?.id || "";
  const product = name === "product" ? page.state?.products?.find(p => p.id === id && p.active === true) : null;
  const pick = value => value?.[lang] || value?.en || value?.de || Object.values(value || {})[0] || "";
  const custom = name === "page" && page.state?.commerce?.page?.id === id ? page.state.commerce.page : null;
  if (status === 404 || status === 410 || (name === "product" && !product) ||
      (name === "category" && !categories.includes(id)) || (name === "page" && !custom)) name = "missing";
  const search = ["catalog", "home", "category"].includes(name) && Boolean(String(page.query?.q || "").trim());
  if (name === "catalog" && categories.includes(page.query?.category)) {
    name = "category";
    id = page.query.category;
  }
  const pageNo = ["category","catalog"].includes(name) && Number.isSafeInteger(page.state?.listing?.page)
    ? Math.max(1,page.state.listing.page) : 1;
  const alternateOrder = pageNo > 1 && ["low","high","nameSort"].includes(page.query?.sort);
  const eligible = status >= 200 && status < 300 && !search && !alternateOrder && (sections.includes(name) || name === "category" || name === "product" || name === "page");
  const link = (n, l = lang, item = "") => {
    const path = pathFor(routes, n, l, item);
    return config.origin && path ? config.origin + path : "";
  };
  let caption = name === "product" ? [product.name,product.kind?.[lang]].filter(Boolean).join(" – ") :
    name === "category" ? categoryLabel(id) : name === "page" ? pick(custom.title) :
    name === "home" && pick(page.state?.commerce?.content?.footerLine) ? pick(page.state.commerce.content.footerLine) :
    t(pageTitles[name] || name);
  if (pageNo > 1) caption += " · " + t("seoPage").replace("{page}", String(pageNo));
  const title = caption + " · " + brand;
  const tags = [];
  const tag = (name, attrs = {}, text = "") => tags.push({name, attrs, text});
  const meta = (name, content) => tag("meta", {name, content});
  const property = (key, content) => tag("meta", {property:key, content});
  tag("title", {}, title);
  meta("robots", config.index && eligible ? "index,follow" : "noindex,nofollow");
  if (!eligible) return tags;

  const descriptionKey = {home:"heroText", catalog:"seoCatalog", categories:"seoCategories",
    category:"seoCategory", faq:"seoFaq", developers:"developerIntro"}[name];
  const categoryIntro = name === "category" ? pick(page.state?.commerce?.categories?.find(c => c.id === id)?.descriptions) : "";
  const description = name === "product" ? product.description?.[lang] || product.name :
    name === "page" ? summary(pick(custom.body)) : categoryIntro ? summary(categoryIntro) :
    t(descriptionKey).replace("{category}", categoryLabel(id));
  meta("description", description);
  const canonical = l => {
    const url = link(name, l, id);
    if (!url) return "";
    const params = new URLSearchParams();
    if (pageNo > 1) params.set("page", String(pageNo));
    if (currency !== defaultCurrency) params.set("currency", currency);
    return params.size ? url + "?" + params : url;
  };
  const url = canonical(lang);
  const image = name === "product" ? imagePath(product.image) : "/img/hero.webp";
  const media = config.origin && image ? config.origin + image : "";
  const imageAlt = name === "product" ? caption : t("heroPhotoAlt");
  if (url) {
    tag("link", {rel:"canonical", href:url});
    for (const l of [...languages, "x-default"])
      tag("link", {rel:"alternate", hreflang:l, href:canonical(l === "x-default" ? "de" : l)});
    property("og:url", url);
  }
  property("og:type", name === "product" ? "product" : "website");
  property("og:title", title);
  property("og:description", description);
  property("og:site_name", brand);
  property("og:locale", openGraphLocale[lang]);
  for (const l of languages) if (l !== lang) property("og:locale:alternate", openGraphLocale[l]);
  meta("twitter:card", media ? "summary_large_image" : "summary");
  meta("twitter:title", title);
  meta("twitter:description", description);
  if (media) {
    property("og:image", media);
    property("og:image:alt", imageAlt);
    meta("twitter:image", media);
    meta("twitter:image:alt", imageAlt);
  }

  const graph = [];
  const pageType = ["catalog", "category", "categories"].includes(name) ? "CollectionPage" : "WebPage";
  const webPage = {"@type":pageType, name:caption, inLanguage:lang, description};
  if (url) Object.assign(webPage, {"@id":url + "#webpage", url, isPartOf:{"@id":config.origin + "/#website"}});
  graph.push(webPage);
  if (name === "home") {
    const website = {"@type":"WebSite", name:brand, inLanguage:languages};
    const organization = {"@type":"Organization", name:brand};
    if (url) {
      Object.assign(website, {"@id":config.origin + "/#website", url:config.origin + "/", publisher:{"@id":config.origin + "/#organization"}});
      Object.assign(organization, {"@id":config.origin + "/#organization", url:config.origin + "/",
        logo:config.origin + (imagePath(page.state.design.logo) || "/ui/riegelwerk-mark.svg")});
    }
    graph.push(website, organization);
  }
  if (url && name !== "home") {
    const parts = [];
    function crumb(label, href) {
      parts.push({"@type":"ListItem", position:parts.length + 1, name:label, item:href});
    }
    crumb(t("home"), link("home"));
    if (name === "category" || name === "product") crumb(t("catalog"), link("catalog"));
    if (name === "product" && categories.includes(product.category))
      crumb(categoryLabel(product.category), link("category", lang, product.category));
    crumb(name === "product" ? product.name : caption, url);
    webPage.breadcrumb = {"@id":url + "#breadcrumbs"};
    graph.push({"@type":"BreadcrumbList", "@id":url + "#breadcrumbs", itemListElement:parts});
  }
  if (name === "product") {
    const item = {"@type":"Product", name:product.name, description, productID:id,
      category:categoryLabel(product.category), material:product.material?.[lang], size:product.size};
    if (url) {
      item["@id"] = link("product", "de", id) + "#product";
      item.url = url;
      webPage.mainEntity = {"@id":item["@id"]};
    }
    if (media) item.image = media;
    const price = currency === "USD" ? product.usdPrice : product.price;
    if (config.offers && Number.isSafeInteger(price) && price >= 0) {
      const decimal = Math.floor(price / 100) + "." + String(price % 100).padStart(2, "0");
      item.offers = {"@type":"Offer", price:decimal, priceCurrency:currency};
      if (url) item.offers.url = url;
      property("product:price:amount", decimal);
      property("product:price:currency", currency);
    }
    graph.push(item);
  }
  tag("script", {type:"application/ld+json"}, scriptJson({"@context":"https://schema.org", "@graph":graph}));
  return tags;
}

export function seoHead(page, routes, messages, config = seoConfig(), status = 200, nonce = "") {
  return headTags(page, routes, messages, config, status).map(({name, attrs, text}) => {
    if (name === "script" && nonce) attrs.nonce = nonce;
    const attributes = Object.entries(attrs).map(([k, v]) => " " + k + '="' + esc(v) + '"').join("");
    const start = "<" + name + " data-rgl-seo" + attributes + ">";
    return name === "title" ? start + esc(text) + "</title>" : name === "script" ? start + text + "</script>" : start;
  }).join("");
}

let previousHead;
export function updateShopHead(page, routes, messages, config = seoConfig(), status = 200) {
  const rows = headTags(page, routes, messages, config, status);
  const signature = JSON.stringify(rows);
  if (signature === previousHead) return;
  const nodes = [...document.head.querySelectorAll("[data-rgl-seo]")];
  const initial = previousHead === undefined;
  previousHead = signature;
  // SSR already describes the first page. Avoid recreating its head on hydration.
  if (initial && rows.length === nodes.length && rows.every(({name, attrs, text}, i) => {
    const node = nodes[i];
    return node.localName === name &&
      Object.entries(attrs).every(([key, val]) => node.getAttribute(key) === val) &&
      (name !== "title" || node.textContent === text);
  })) return;
  const nonce = document.querySelector("script[nonce]")?.nonce;
  const fragment = document.createDocumentFragment();
  for (const {name, attrs, text} of rows) {
    const el = document.createElement(name);
    el.setAttribute("data-rgl-seo", "");
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (name === "script" && nonce) el.nonce = nonce;
    if (text) el.textContent = text;
    fragment.append(el);
  }
  for (const node of nodes) node.remove();
  document.head.append(fragment);
}

export function seoRobots(config) {
  // Allow crawlers to see the noindex directive when a shop opts out.
  const rules = "User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /mcp\n";
  return rules + (config.index ? "Sitemap: " + config.origin + "/sitemap.xml\n" : "");
}

export function seoSitemap(routes, products, config, part = 0, categories = defaultCategories) {
  if (!config.index || !Number.isSafeInteger(part) || part < 0) return "";
  const paths = sections.map(name => [name, ""]);
  const active = [...new Set(products.filter(p => p.active === true && slug.test(p.id)).map(p => p.id))].sort();
  for (const id of categories) paths.push(["category", id]);
  for (const id of active) paths.push(["product", id]);
  // Each entry yields five URLs, each carrying all its language alternates.
  const pageSize = 2000, pages = Math.ceil(paths.length / pageSize);
  if (part > pages || (pages === 1 && part)) return "";
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  const ns = ' xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
  if (!part && pages > 1) {
    return xml + "<sitemapindex" + ns + ">" + Array.from({length:pages}, (_, i) =>
      "<sitemap><loc>" + esc(config.origin + "/sitemap.xml?p=" + (i + 1)) + "</loc></sitemap>").join("") + "</sitemapindex>";
  }
  const selected = paths.slice(Math.max(part - 1, 0) * pageSize, (part || 1) * pageSize);
  let body = "";
  for (const [name,id] of selected) {
    const urls = languages.map(lang => pathFor(routes, name, lang, id));
    if (urls.some(p => !p)) continue;
    const links = urls.map((path,i) => [languages[i],esc(config.origin + path)]);
    const alternates = [...links, ["x-default",links[0][1]]].map(([l,u]) =>
      '<xhtml:link rel="alternate" hreflang="' + l + '" href="' + u + '"/>').join("");
    for (const [,u] of links) body += "<url><loc>" + u + "</loc>" + alternates + "</url>";
  }
  return xml + "<urlset" + ns + ' xmlns:xhtml="http://www.w3.org/1999/xhtml">' + body + "</urlset>";
}
