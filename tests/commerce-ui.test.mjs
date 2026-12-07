import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {view} from "../public/views.js";
import {commerceText, internalReturn, productPrice, validQuote} from "../public/shop/commerce.js";
import {router} from "../framework/router.mjs";

const data = file => JSON.parse(readFileSync(new URL("../shop/"+file,import.meta.url)));
const routes = data("routes.json"), messages = data("messages.json"), design = data("design.json");
const product = {...data("catalog.json")[0],id:"sample",name:"Sample",price:1250,usdPrice:1800};
function screen(name,overrides = {},extra = {}) {
  const state = {
    identity:{signed:true,admin:false,email:"customer@example.test"},
    currency:"USD",commerce:{checkoutEnabled:true,countries:["DE","FR"]},
    stripeMode:"live",cart:{sample:2},products:[product],orders:[],design,...overrides
  };
  return view({state,route:{name,lang:"en",params:{id:"sample"}},native:true,routes,messages,views:{en:{}},query:{},...extra});
}
function page(name,overrides,extra) {
  return screen(name,overrides,extra).content();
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
test("hosted demo checkout needs a customer and never requests personal or card details", () => {
  const state = {commerce:{demoCheckout:true}};
  const guest = page("checkout",{...state,identity:{signed:false}},{native:false});
  assert.match(guest,/login\?next=checkout&amp;currency=USD/);
  assert.doesNotMatch(guest,/data-form="checkout"|data-demo-voucher/);
  assert.doesNotMatch(page("checkout",{...state,cart:{}},{native:false}),/data-form="checkout"/);
  for (const lang of ["de","en","fr","it","es"]) {
    const html = page("checkout",state,{native:false,route:{name:"checkout",lang,params:{}}});
    assert.match(html,/data-form="checkout"/);
    assert.match(html,/data-quote-summary/);
    assert.match(html,/data-demo-voucher/);
    assert.match(html,/data-place disabled/);
    assert.match(html,/name="terms" required/);
    assert.doesNotMatch(html,/name="(?:email|name|street|country|billing\.name)"|stripe/i);
    assert.ok(html.includes(commerceText(lang,"useDemoVoucher")));
    assert.ok(html.includes(commerceText(lang,"demoConsent")));
    assert.ok(html.includes(messages.demoPay[lang]));
  }
});
test("hosted sign-in keeps the checkout and its currency for new and returning customers", () => {
  for (const name of ["login","register"]) {
    const html = page(name,{identity:{signed:false},currency:"EUR"},{
      native:false,route:{name,lang:"en",params:{}},query:{next:"checkout",currency:"USD"}});
    assert.ok(html.includes("/signin-with-chatgpt?return_to=" + encodeURIComponent("/en/checkout?currency=USD")));
    const other = name === "login" ? "register" : "login";
    assert.ok(html.includes("/en/"+other+"?currency=USD&amp;next=checkout"));
  }
});
test("only native demo mode offers demo credit, alongside normal voucher and address controls", () => {
  const demo = page("checkout",{stripeMode:null});
  assert.match(demo,/data-demo-voucher/);
  assert.match(demo,/name="email"/);
  assert.match(demo,/name="street"/);
  for (const stripeMode of ["test","live"]) {
    const html = page("checkout",{stripeMode});
    assert.match(html,/name="voucher"/);
    assert.doesNotMatch(html,/data-demo-voucher/);
  }
});
test("hosted receipts show simulation and original currency, with no external payment retry", () => {
  const order = {id:"sample",created:"2026-03-08",status:"new",currency:"USD",paymentStatus:"demo",
    items:[{name:"Sample",qty:2,price:1800}],subtotal:3600,shipping:0,discount:1000,total:2600};
  const html = page("receipt",{currency:"EUR",orders:[order]},{native:false});
  assert.match(html,/\$26\.00/);
  assert.match(html,/Voucher credit/);
  assert.ok(html.includes(messages.demoNote.en));
  assert.doesNotMatch(html,/data-pay-order|data-payment-refresh|data-invoice|\/api\/invoices/);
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
test("customer accounts show saved addresses and one localized edit link on both storefronts", () => {
  const paths = router(routes);
  const state = {currency:"EUR", commerce:{addressBook:true,countries:["DE","FR"]}, profile:{
    shipping:{name:"Alex <Studio>",street:"Gartenweg 1",postal:"10115",city:"Berlin",country:"DE"},
    billing:{name:"Sam",street:"Rue Centrale 7",postal:"75001",city:"Paris",country:"FR"}}};
  for (const lang of ["de","en","fr","it","es"]) {
    for (const native of [true,false]) {
      const opts = {native,route:{name:"account",lang,params:{}}};
      const href = 'href="' + paths.link("addresses",lang) + '"';
      const filled = page("account",state,opts);
      assert.equal(filled.split(href).length - 1,1);
      assert.ok(filled.includes(messages.addressEdit[lang]));
      assert.match(filled,/Alex &lt;Studio&gt;<br>Gartenweg 1<br>10115 Berlin/);
      assert.match(filled,/Sam<br>Rue Centrale 7<br>75001 Paris/);
      assert.ok(filled.includes(new Intl.DisplayNames([lang],{type:"region"}).of("FR")));
      const empty = page("account",{...state,profile:null},opts);
      assert.ok(empty.includes(messages.addressEmpty[lang]));
      assert.ok(empty.includes(messages.addressAdd[lang]));
      assert.equal(empty.split(href).length - 1,1);
      const form = page("addresses",state,{native,route:{name:"addresses",lang,params:{}}});
      assert.match(form,/data-form="addresses"/);
      assert.match(form,/name="shipping\.street"[^>]+value="Gartenweg 1"/);
      assert.match(form,/name="billing\.street"[^>]+value="Rue Centrale 7"/);
      assert.ok(form.includes(messages.save[lang]));
    }
  }
  const locked = {...state,hostedKeys:{count:1,verified:false}};
  for (const name of ["account","addresses"]) {
    for (const stateOverride of [locked,{...state,identity:{signed:false}},{...state,commerce:{}}]) {
      assert.doesNotMatch(page(name,stateOverride,{native:false}),/Gartenweg|Rue Centrale|data-form="addresses"|class="panel account-addresses"/);
    }
  }
});
test("all account navigation omits management links for admins in every shop language", () => {
  const paths = router(routes);
  const state = {identity:{signed:true,admin:true,email:"admin@example.test"},currency:"EUR"};
  for (const lang of ["de","en","fr","it","es"]) {
    for (const native of [true,false]) {
      const visit = name => screen(name,state,{native,route:{name,lang,params:{}}});
      const account = visit("account");
      const html = account.header() + account.content() + account.footer() + account.menu();
      const elsewhere = visit("catalog");
      for (const name of ["admin","editor"]) {
        const link = 'href="' + paths.link(name,lang) + '"';
        assert.ok(!html.includes(link));
        assert.ok(elsewhere.menu().includes(link));
      }
      assert.ok(elsewhere.footer().includes('href="' + paths.link("admin",lang) + '"'));
    }
  }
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
