import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {seoConfig, seoHead, seoRobots, seoSitemap} from "../server/seo.mjs";

const data = file => JSON.parse(readFileSync(new URL("../shop/" + file + ".json", import.meta.url)));
const routes = data("routes"), messages = data("messages"), products = data("catalog");
const cfg = seoConfig("https://store.example.test", "true", "true");
function page(name, lang = "de", id = "", query = {}) {
  return {route:{name, lang, params:{id}}, state:{design:data("design"), products}, query};
}
function graph(html) {
  return JSON.parse(html.match(/<script[^>]+type="application\/ld\+json"[^>]*>(.*?)<\/script>/s)[1])["@graph"];
}

test("localized product metadata matches the catalog and keeps JSON-LD inert", () => {
  const view = page("product", "en", "arc");
  view.state.products = [{...products[0], name:"Arc < 2 & 3", price:305}];
  const html = seoHead(view, routes, messages, cfg, 200, "response-nonce");
  assert.match(html, /Arc &lt; 2 &amp; 3 – Table lamp/);
  assert.match(html, /rel="canonical" href="https:\/\/store.example.test\/en\/object\/arc"/);
  assert.match(html, /hreflang="x-default" href="https:\/\/store.example.test\/de\/objekt\/arc"/);
  assert.match(html, /name="description" content="A quiet silhouette/);
  assert.match(html, /type="application\/ld\+json" nonce="response-nonce"/);
  const items = graph(html), product = items.find(row => row["@type"] === "Product");
  assert.equal(product.name, view.state.products[0].name);
  assert.equal(product.image, cfg.origin + "/img/arc.webp");
  assert.deepEqual(product.offers, {"@type":"Offer", price:"3.05", priceCurrency:"EUR", url:cfg.origin+"/en/object/arc"});
  assert.deepEqual(items.find(row => row["@type"] === "BreadcrumbList").itemListElement.map(row => row.name),
    ["Home", "Collection", "Lighting", product.name]);
  assert.ok(!product.aggregateRating && !product.review && !product.offers.availability);
});

test("private, missing and internal search pages expose no personal metadata", () => {
  for (const [name,id,status] of [["admin","",403],["receipt","private-order",200],["search","",200],
                                  ["product","unknown",404],["category","missing",404],["checkout","",200]]) {
    const html = seoHead(page(name,"en",id), routes, messages, cfg, status);
    assert.match(html, /noindex,nofollow/);
    assert.doesNotMatch(html, /canonical|application\/ld\+json|private-order/);
  }
  const recovery = seoHead(page("reset","de"), routes, messages, cfg);
  assert.match(recovery, /Passwort vergessen\? · Riegelwerk/);
  assert.match(recovery, /noindex,nofollow/);
  const filtered = seoHead(page("catalog","en","",{category:"desk",sort:"low",view:"table"}), routes, messages, cfg);
  assert.match(filtered, /rel="canonical" href="https:\/\/store.example.test\/en\/category\/desk"/);
  assert.doesNotMatch(filtered, /view=|sort=/);
  const search = seoHead(page("catalog","en","",{q:"personal-query"}), routes, messages, cfg);
  assert.match(search, /noindex/);
  assert.doesNotMatch(search, /personal-query|canonical/);
  const demo = seoConfig(cfg.origin);
  const html = seoHead(page("product","de","arc"), routes, messages, demo);
  assert.match(html, /noindex,nofollow/);
  assert.ok(!graph(html).find(row => row["@type"] === "Product").offers);
  assert.equal(seoSitemap(routes, products, demo), "");
  assert.doesNotMatch(seoRobots(demo), /Sitemap:/);
});

test("catalog pagination uses the server-clamped page in every language", () => {
  const view = page("category", "de", "desk", {page:"9999",view:"table"});
  view.state.listing = {page:3, pages:3};
  let html = seoHead(view, routes, messages, cfg);
  assert.match(html, /Schreibtisch · Seite 3 · Riegelwerk/);
  assert.match(html, /rel="canonical" href="https:\/\/store.example.test\/de\/kategorie\/desk\?page=3"/);
  assert.match(html, /hreflang="en" href="https:\/\/store.example.test\/en\/category\/desk\?page=3"/);
  view.query.sort = "low";
  html = seoHead(view, routes, messages, cfg);
  assert.match(html, /noindex/);
  assert.doesNotMatch(html, /canonical/);
});

test("public sitemap contains every active product in all five languages and supports shards", () => {
  const rows = Array.from({length:250}, (_,i) => ({id:"p-"+i,active:true}));
  const xml = seoSitemap(routes, [...rows,{id:"hidden",active:false}], cfg);
  assert.equal((xml.match(/<url>/g) || []).length, 1295);
  assert.match(xml, /\/en\/object\/p-249/);
  assert.match(xml, /hreflang="de"/);
  assert.doesNotMatch(xml, /hidden|\/admin|\/checkout|\/account|\/search/);
  assert.match(seoRobots(cfg), /Sitemap: https:\/\/store.example.test\/sitemap.xml/);
  const large = Array.from({length:1992}, (_,i) => ({active:true,id:"p-"+i}));
  assert.match(seoSitemap(routes,large,cfg), /<sitemapindex[\s\S]*sitemap.xml\?p=2/);
  assert.equal((seoSitemap(routes,large,cfg,2).match(/<url>/g) || []).length, 5);
  assert.equal(seoSitemap(routes,large,cfg,3), "");
});

test("canonical origins require an explicit origin and indexing opt-in", () => {
  for (const origin of ["https://shop.example/path", "http://shop.example", "https://x.example:65536",
                       "https://x.example?name=a","https://user@x.example","//x.example","https://a..b","https://x.example:0"]) {
    assert.equal(seoConfig(origin,"true").index,false);
    assert.equal(seoConfig(origin,"true").origin,"");
  }
  assert.equal(seoConfig("http://[::1]:8080/","true").origin,"http://[::1]:8080");
  assert.equal(seoConfig("HTTPS://SHOP.EXAMPLE/","true").origin,"https://shop.example");
  assert.equal(seoConfig(cfg.origin,"false","true").index,false);
  assert.equal(seoConfig(cfg.origin, true, true).offers,true);
});


test("Spanish page metadata matches the selected USD offer and all language variants", () => {
  const view = page("product","es","arc",{currency:"USD"});
  view.state.currency = "USD";
  let html = seoHead(view,routes,messages,cfg);
  assert.match(html,/Lámpara de mesa/);
  assert.match(html,/property="og:locale" content="es_ES"/);
  assert.match(html,/hreflang="it" href="https:\/\/store.example.test\/it\/oggetto\/arc\?currency=USD"/);
  assert.equal(graph(html).find(row=>row["@type"]==="Product").offers.priceCurrency,"USD");
  view.state.products=[{...products[0],usdPrice:null}];
  html=seoHead(view,routes,messages,cfg);
  assert.ok(!graph(html).find(row=>row["@type"]==="Product").offers);
});
