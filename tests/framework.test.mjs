import test from "node:test";
import assert from "node:assert/strict";
import { compile, runtime } from "../framework/language.mjs";
import { router, pageHeaders } from "../framework/router.mjs";
import { internationalize, languages, preferredLanguage } from "../framework/i18n.mjs";
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("../shop/shop.rgl", import.meta.url), "utf8");
test("classes instantiate objects, field state, interfaces, foreach, switch, while and if/else", async () => {
  const code = 'interface Policy\nmethod fee(items)\nend\nclass Test implements Policy\nmethod init(limit)\nset self.limit = limit\nend\nmethod fee(items)\nlet sum = 0\nfor each item in items\nif item.qty > 0 then\nset sum = sum + item.qty\nelse\nset sum = sum - 1\nend\nend\nwhile sum < self.limit\nset sum = sum + 1\nend\nswitch sum\ncase 10\nreturn "ten"\ndefault\nreturn sum\nend\nend\nend\nclass Start\nmethod run(items)\nlet test = new Test(10)\nreturn test.fee(items)\nend\nend';
  const vm = runtime(compile(code));
  const o = await vm.object("Start", []);
  assert.equal(await vm.invoke(o, "run", [[{
    qty: 3
  }, {
    qty: 0
  }]]), "ten");
  assert.equal(await vm.invoke(o, "run", [[{
    qty: 20
  }]]), 20);
});
test("interface mismatch rejected before execution and loop budget bounded", async () => {
  assert.throws(() => compile("interface I\nmethod go(a)\nend\nclass C implements I\nmethod go()\nend\nend"), /must implement/);
  const vm = runtime(compile("class C\nmethod go()\nwhile true\nlet n = 1\nend\nend\nend"), {}, 45);
  await assert.rejects(vm.invoke(await vm.object("C", []), "go"), /budget/);
});
test("actual shop price implementation sums integer cents", async () => {
  const vm = runtime(compile(source));
  assert.equal(await vm.invoke(await vm.object("CartPrice", []), "total", [[{
    price: 3599,
    qty: 2
  }, {
    price: 100,
    qty: 3
  }]]), 7498);
});
test("routes round trip across languages, reject malformed IDs and apply header policy", () => {
  const routeData = JSON.parse(readFileSync(new URL("../shop/routes.json", import.meta.url)));
  const r = router(routeData);
  for (const route of routeData) for (const lang of languages) {
    const path = r.link(route.name, lang, {
      id: "ripple"
    });
    assert.equal(r.match(path).name, route.name);
    assert.equal(r.match(path).lang, lang);
  }
  assert.equal(r.match("/de/objekt/%2F"), null);
  assert.equal(r.match("/en/%"), null);
  assert.equal(pageHeaders(r.match("/en/cart")).get("content-language"), "en");
  assert.equal(pageHeaders(r.match("/en/cart"), {
    "X-View": "cart"
  }).get("x-view"), "cart");
});
test("all five translations preserve every UI key and format both currencies", () => {
  const m = JSON.parse(readFileSync(new URL("../shop/messages.json", import.meta.url)));
  for (const v of Object.values(m)) {
    for (const lang of languages) {
      assert.ok(v[lang], lang);
      assert.deepEqual((v[lang].match(/\{\w+\}/g) || []).sort(), (v.en.match(/\{\w+\}/g) || []).sort());
    }
  }
  assert.equal(internationalize(m, "de").get("objects", {
    n: 3
  }), "3 Objekte");
  assert.match(internationalize(m, "en").money(3599), /35\.99/);
  assert.equal(internationalize(m, "fr").money(3599, "USD"), new Intl.NumberFormat("fr-FR", {style:"currency",currency:"USD"}).format(35.99));
  assert.equal(internationalize(m, "es").get("cart"), "Carrito");
  assert.equal(preferredLanguage("fr-CA;q=0.3, it-IT;q=0.9, es;q=0"), "it");
  assert.equal(preferredLanguage("pl-PL, es-MX;q=0.8"), "es");
  assert.equal(preferredLanguage("xx;q=2, en;q=0"), "de");
});
