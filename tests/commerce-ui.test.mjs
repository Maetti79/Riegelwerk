import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {view} from "../public/views.js";
import {internalReturn, productPrice, validQuote} from "../public/shop/commerce.js";
import {router} from "../framework/router.mjs";

const data = file => JSON.parse(readFileSync(new URL("../shop/"+file,import.meta.url)));
const routes = data("routes.json"), messages = data("messages.json"), design = data("design.json");
const product = {...data("catalog.json")[0],id:"sample",name:"Sample",price:1250,usdPrice:1800};
function page(name,overrides = {},extra = {}) {
  const state = {
    identity:{signed:true,admin:false,email:"customer@example.test"},
    currency:"USD",commerce:{checkoutEnabled:true,countries:["DE","FR"]},
    stripeMode:"live",cart:{sample:2},products:[product],orders:[],design,...overrides
  };
  return view({state,route:{name,lang:"en",params:{id:"sample"}},native:true,routes,messages,views:{en:{}},query:{},...extra}).content();
}

test("unpriced items cannot appear free or be added in a second currency", () => {
  assert.equal(productPrice({price:1250},"USD"),null);
  const html = page("product",{products:[{...product,usdPrice:null}]});
  assert.match(html,/Unavailable in this currency/);
  assert.match(html,/data-rgl-element="product.add" disabled/);
  assert.doesNotMatch(html,/data-watch=/);
  assert.doesNotMatch(page("cart",{products:[{...product,usdPrice:undefined}]}),/href="\/en\/checkout"/);
});
test("checkout distinguishes hosted preview, offline shop and merchant sales", () => {
  assert.match(page("checkout",{identity:{signed:false}}),/login\?next=checkout/);
  assert.doesNotMatch(page("checkout",{}, {native:false}),/data-form="checkout"/);
  assert.match(page("checkout",{}, {native:false}),/Purchases are unavailable here/);
  assert.doesNotMatch(page("checkout",{commerce:{checkoutEnabled:false}}),/data-form="checkout"/);
  const html = page("checkout");
  assert.match(html,/data-quote-summary/);
  assert.match(html,/name="voucher"/);
  assert.match(html,/data-place disabled/);
  assert.match(html,/data-billing-fields hidden disabled/);
  assert.ok(validQuote({currency:"USD",subtotal:3600,shipping:500,discount:1000,total:3100},"USD"));
  assert.equal(validQuote({currency:"EUR",subtotal:3600,shipping:500,discount:1000,total:3100},"USD"),false);
});
test("historic receipts use order currency and their recorded voucher settlement", () => {
  const html = page("receipt",{orders:[{id:"sample",created:"2026-03-08",status:"new",currency:"EUR",
    items:[{name:"Sample",qty:2,price:1250}],subtotal:2500,shipping:500,discount:1000,total:2000,paymentStatus:"paid"}]});
  assert.match(html,/Voucher credit/);
  assert.match(html,/20\.00/);
  assert.match(html,/€/);
  assert.doesNotMatch(html,/\$20/);
  assert.match(html,/\/api\/invoices\/sample\.pdf/);
});
test("customers get separate addresses and only approved internal return routes", () => {
  const html = page("addresses",{profile:{
    shipping:{name:"Alex",street:"Shop Street 9",city:"Berlin",postal:"10115",country:"DE"},
    billing:{name:"Sam",street:"Invoice Street 2",city:"Paris",postal:"75001",country:"FR"}}});
  assert.match(html,/name="shipping\.name"[^>]+value="Alex"/);
  assert.match(html,/name="billing\.name"[^>]+value="Sam"/);
  assert.doesNotMatch(html,/data-billing-fields hidden/);
  const match=router(routes).match;
  assert.equal(internalReturn("/en/admin",match,"en"),"admin");
  assert.equal(internalReturn("unregistered",match,"en"),"account");
  assert.equal(internalReturn("https://example.test",match,"en"),"account");
});
test("merchant policies display as text and cookie settings have a mount point", () => {
  const shop = {company:"Example Studio",legal:{terms:{en:"Line one\n\n<strong>Part two</strong>"}}};
  assert.match(page("terms",{commerce:shop}),/<p>Line one<\/p><p>&lt;strong&gt;Part two/);
  assert.match(page("cookies",{commerce:shop}),/data-rgl-cookie-preferences/);
  assert.match(page("imprint",{commerce:shop}),/Example Studio/);
});
test("all four demo policies are marked in each storefront language and operator copy wins", () => {
  for (const lang of ["de","en","fr","it","es"]) for (const name of ["imprint","terms","privacy","cookies"]) {
    const route={name,lang,params:{}};
    const sample=page(name,{}, {route});
    assert.ok(sample.includes(messages.demoPolicyLabel[lang]));
    const edited=page(name,{commerce:{legal:{[name]:{[lang]:"Published by the merchant"}}}},{route});
    assert.match(edited,/Published by the merchant/);
    assert.ok(!edited.includes(messages.demoPolicyLabel[lang]));
  }
});
test("hosted account holders can enroll and verify their own hardware keys", () => {
  const account = keys => page("account",{hostedKeys:keys},{native:false});
  assert.match(account({count:0,verified:false}),/data-act="enrollHostedKey">/);
  assert.match(account({count:1,verified:false}),/data-act="verifyHostedKey"/);
  assert.match(account({count:1,verified:false}),/data-act="enrollHostedKey" disabled/);
  assert.match(account({count:1,verified:true}),/data-act="enrollHostedKey">/);
  assert.doesNotMatch(account(undefined),/data-act="enrollHostedKey"/);
});
