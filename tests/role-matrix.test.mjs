import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { cose, isoCBOR } from "@simplewebauthn/server/helpers";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { localStorage } from "../scripts/local-store.mjs";
import * as hosted from "../server/entry.mjs";

const origin = "https://roles.example.test";
const roles = ["guest", "customer", "admin"];
const principals = {
  guest: null,
  customer: {id:"role-buyer", email:"buyer@example.test"},
  admin: {id:"role-staff", email:"staff@example.test"}
};
const permissions = {
  public: [200, 200, 200],
  customer: [401, 200, 200],
  admin: [403, 403, 200]
};
const aliases = {
  "admin.dashboard": "dashboard", "admin.customers": "customers", "admin.customer": "customerDetail",
  "admin.order": "orderDetail", "admin.products": "adminProducts"
};
const errors = {401:"login", 403:"adminOnly"};
const commerceActions = ["profile.addresses", "demo.voucher", "checkout.quote"];

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "riegelwerk-roles-"));
  const env = localStorage(dir);
  env.RGL_PUBLIC_ORIGIN = origin;
  env.RGL_PROFILE_KEY = randomBytes(32).toString("base64url");
  env.RGL_IMAGE_NORMALIZATION = {format:"webp", maxEdge:16, quality:82};
  t.after(() => {
    env.dispose();
    rmSync(dir, {recursive:true, force:true});
  });
  await env.DB.prepare("INSERT INTO shop_roles(account,admin,bootstrap) VALUES(?,1,0)")
    .bind(principals.admin.id).run();
  const cookies = Object.fromEntries(roles.map(role => [role, "rgl_guest=" + crypto.randomUUID()]));
  function request(role, path, body) {
    const headers = {Origin:origin, Cookie:cookies[role]};
    const options = {headers};
    if (body !== undefined) {
      options.method = "POST";
      if (body instanceof FormData) options.body = body;
      else {
        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
      }
    }
    return hosted.serveRequest(new Request(origin + path, options), env, undefined, principals[role]);
  }
  return {env, cookies, request};
}

function sender(t, context, transport) {
  if (transport === "HTTP") {
    return async (role, name, input) => {
      const response = await context.request(role, "/api/action", {name, input});
      return {status:response.status, ...await response.json()};
    };
  }
  // Exercise the same socket handler used by the Worker/Durable Object, with
  // an independent connection and guest cookie for each authenticated subject.
  const senders = {};
  for (const role of roles) {
    let receive, seq = 0;
    const pending = new Map();
    const request = new Request(origin + "/live", {headers:{Origin:origin, Cookie:context.cookies[role]}});
    const cleanup = hosted.localLive(context.env, request, message => {
      if (message.type === "result") pending.get(message.seq)?.(message);
    }, handler => { receive = handler; }, () => {}, principals[role]);
    t.after(cleanup);
    senders[role] = (name, input) => new Promise((resolve, reject) => {
      const id = ++seq;
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(Error("Missing socket result for " + role + " " + name));
      }, 3000);
      pending.set(id, message => {
        clearTimeout(timeout);
        pending.delete(id);
        resolve(message);
      });
      receive(JSON.stringify({type:"action", seq:id, name, input}));
    });
  }
  return (role, name, input) => senders[role](name, input);
}

function scenario(t, context, transport) {
  const covered = Object.fromEntries(roles.map(role => [role, new Set()]));
  const dispatch = sender(t, context, transport);
  return {
    send(role, name, input) {
      covered[role].add(name);
      return dispatch(role, name, input);
    },
    checkCoverage(names) {
      for (const role of roles) assert.deepEqual([...covered[role]].sort(), [...names].sort(), transport + " " + role + " action coverage");
    }
  };
}

function assertReply(reply, status, error, label) {
  if (reply.status !== undefined) assert.equal(reply.status, status, label + " " + JSON.stringify(reply.error));
  assert.equal(reply.error, error, label);
  if (status !== 200) {
    assert.equal(reply.result, undefined, label + " returned protected data");
    return;
  }
  assert.ok(Object.hasOwn(reply.result, "value"), label + " missing result");
  return reply.result.value;
}

async function row(send, name, policy, input = {}) {
  const values = {};
  for (const [index, role] of roles.entries()) {
    const status = permissions[policy][index];
    const args = typeof input === "function" ? input(role) : input;
    const reply = await send(role, name, args);
    values[role] = assertReply(reply, status, errors[status], role + " " + name);
  }
  return values;
}

const address = role => ({name:"Fixture " + role, street:"Studio 17", postal:"10115", city:"Berlin", country:"DE"});
const checkout = role => ({...address(role), email:role + "@example.test", terms:true, key:crypto.randomUUID()});
const demoOrder = (voucher, expectedTotal) => ({
  demo:true, lang:"en", currency:"EUR", voucher, expectedTotal, terms:true, key:crypto.randomUUID()
});

for (const transport of ["HTTP", "WebSocket"]) {
  test("Worker " + transport + " shop actions enforce guest, customer and admin access", async t => {
    const context = await fixture(t);
    const {send, checkCoverage} = scenario(t, context, transport);
    const state = await row(send, "state", "public");
    for (const role of roles) {
      assert.equal(state[role].identity.signed, role !== "guest");
      assert.equal(state[role].identity.admin, role === "admin");
    }
    const carts = await row(send, "cart", "public", {id:"ripple", qty:1});
    for (const role of roles) assert.deepEqual(carts[role], {ripple:1});
    await row(send, "register", "customer", role => ({name:address(role).name}));
    const orders = await row(send, "checkout", "customer", checkout);
    assert.ok(orders.customer.id && orders.admin.id);
    assert.notEqual(orders.customer.id, orders.admin.id);
    const afterCheckout = await row(send, "state", "public");
    assert.deepEqual(afterCheckout.guest.orders, []);
    assert.deepEqual(afterCheckout.guest.cart, {ripple:1});
    for (const role of ["customer", "admin"]) {
      assert.deepEqual(afterCheckout[role].orders.map(o => o.id), [orders[role].id]);
      assert.deepEqual(afterCheckout[role].cart, {});
    }

    const overview = await row(send, "admin", "admin");
    assert.equal(overview.admin.orders.length, 2);
    const product = state.admin.products[0];
    assert.equal((await row(send, "product", "admin", {...product, name:"Role matrix fixture"})).admin, true);
    assert.equal((await row(send, "design", "admin", {...state.admin.design, radius:17})).admin, true);
    assert.equal((await row(send, "orderStatus", "admin", {id:orders.customer.id, status:"prepared"})).admin, true);
    const job = await row(send, "exportCatalog", "admin", {key:crypto.randomUUID()});
    assert.equal((await row(send, "jobStatus", "admin", {id:job.admin})).admin.state, "done");

    const reportInputs = {
      dashboard:{}, customers:{}, customerDetail:{id:principals.customer.id},
      orderDetail:{id:orders.customer.id}, adminProducts:{}
    };
    const reports = {};
    for (const [name, input] of Object.entries(reportInputs)) reports[name] = (await row(send, name, "admin", input)).admin;
    assert.equal(reports.orderDetail.status, "prepared");
    assert.equal(reports.customerDetail.id, principals.customer.id);
    assert.equal(reports.dashboard.kpis.orders, 2);
    assert.equal(reports.customers.count, 2);
    assert.ok(reports.adminProducts.rows.some(p => p.name === "Role matrix fixture"));

    if (transport === "HTTP") {
      const dispatch = async (role, operation, input) => {
        const response = await context.request(role, "/api/v1/actions/" + operation, input);
        const body = await response.json();
        return response.ok ? {status:response.status, result:body} : {status:response.status, error:body.error};
      };
      for (const [alias, name] of Object.entries(aliases)) {
        assert.deepEqual((await row(dispatch, alias, "admin", reportInputs[name])).admin, reports[name]);
      }
      assert.deepEqual([...hosted.hostedApiAliases()].sort(), Object.keys(aliases).sort());
      for (const owner of ["customer", "admin"]) {
        for (const visitor of roles) {
          const receipt = await context.request(visitor, "/api/page/en/order/" + orders[owner].id);
          assert.equal(receipt.status, visitor === owner ? 200 : 404, visitor + " reading receipt of " + owner);
          const page = await receipt.json();
          assert.deepEqual(page.state.orders.map(o => o.id), visitor === owner ? [orders[owner].id] : []);
        }
      }
      for (const role of roles) {
        const response = await context.request(role, "/api/exports/" + job.admin);
        if (role === "admin") {
          assert.equal(response.status, 200);
          assert.equal(response.headers.get("content-type"), "application/zip");
          assert.deepEqual(new Uint8Array(await response.arrayBuffer()).slice(0, 2), Uint8Array.of(80, 75));
        } else {
          assert.equal(response.status, 403);
          assert.deepEqual(await response.json(), {error:"adminOnly"});
        }
      }
    }
    checkCoverage(hosted.hostedActionNames().filter(name => !commerceActions.includes(name)));
    // The subject and its existing connection stay the same across revocation.
    await context.env.DB.prepare("UPDATE shop_roles SET admin=0 WHERE account=?").bind(principals.admin.id).run();
    assertReply(await send("admin", "dashboard", {}), 403, "adminOnly", "revoked admin");
    const revoked = assertReply(await send("admin", "state", {}), 200, undefined, "revoked account");
    assert.deepEqual(revoked.identity, {signed:true, email:principals.admin.email, admin:false});
  });

  test("Worker " + transport + " addresses, quotes and demo voucher are scoped to the account", async t => {
    const context = await fixture(t);
    const {send, checkCoverage} = scenario(t, context, transport);
    await row(send, "profile.addresses", "customer", role => ({billing:address(role), shipping:address(role)}));
    for (const role of ["customer", "admin"]) {
      const snapshot = await context.request(role, "/api/page/en/addresses");
      assert.equal(snapshot.status, 200);
      const {state} = await snapshot.json();
      assert.deepEqual(state.profile.billing, address(role));
      assert.deepEqual(state.profile.shipping, address(role));
    }
    await row(send, "cart", "public", {id:"ripple", qty:1});
    const input = {currency:"EUR", country:"DE"};
    const quotes = await row(send, "checkout.quote", "public", input);
    for (const role of roles) assert.equal(quotes[role].total, 3400);
    const withVoucher = {...input, voucher:"DEMO100"};
    assertReply(await send("guest", "checkout.quote", withVoucher), 401, "login", "guest voucher");
    // Only one subject has claimed a voucher at this point. The other signed
    // subject uses the same display code but has no voucher balance of its own.
    const voucher = assertReply(await send("customer", "demo.voucher", {currency:"EUR"}), 200, undefined, "customer voucher");
    assert.equal(voucher.code, withVoucher.voucher);
    assertReply(await send("admin", "checkout.quote", withVoucher), 409, "voucherInvalid", "another account's voucher");
    const vouchers = await row(send, "demo.voucher", "customer", {currency:"EUR"});
    const guestOrder = await send("guest", "checkout", demoOrder(withVoucher.voucher, 0));
    assertReply(guestOrder, 401, "login", "guest voucher checkout");
    for (const role of ["customer", "admin"]) {
      assert.equal(vouchers[role].code, withVoucher.voucher);
      const quote = assertReply(await send(role, "checkout.quote", withVoucher), 200, undefined, role + " voucher quote");
      assert.equal(quote.total, 0);
      assert.equal(quote.discount, 3400);
      const input = demoOrder(withVoucher.voucher, quote.total);
      const order = assertReply(await send(role, "checkout", input), 200, undefined, role + " voucher checkout");
      assert.ok(order.id);
      const replay = assertReply(await send(role, "checkout", input), 200, undefined, role + " voucher checkout retry");
      assert.equal(replay.id, order.id);
      assertReply(await send(role, "cart", {id:"ripple", qty:3}), 200, undefined, role + " refill basket");
      const remaining = assertReply(await send(role, "checkout.quote", withVoucher), 200, undefined, role + " remaining credit");
      assert.equal(remaining.discount, 6600);
      assert.equal(remaining.total, 3600);
    }
    checkCoverage(["cart", "checkout", ...commerceActions]);
  });
}

test("Worker HTTP and MCP expose the two public read-only inspector actions to all roles", async t => {
  const {request} = await fixture(t);
  for (const role of roles) {
    const rpc = async (method, params) => {
      const response = await request(role, "/mcp", {jsonrpc:"2.0", id:1, method, params});
      assert.equal(response.status, 200);
      const message = await response.json();
      assert.equal(message.id, 1);
      assert.equal(message.error, undefined);
      return message.result;
    };
    const {tools} = await rpc("tools/list", {});
    assert.deepEqual(tools.map(tool => tool.name).sort(), ["element.inspect", "element.list"]);
    assert.ok(tools.every(tool => tool.annotations.readOnlyHint));
    for (const [name, args] of [
      ["element.list", {lang:"en"}],
      ["element.inspect", {lang:"en", id:"product.add", part:"logic"}]
    ]) {
      const response = await request(role, "/api/v1/actions/" + name, args);
      assert.equal(response.status, 200);
      const {value} = await response.json();
      if (name === "element.list") assert.ok(value.some(element => element.id === "product.add"));
      else assert.equal(value.method, "Store.cart");
      const call = await rpc("tools/call", {name, arguments:args});
      assert.equal(call.isError, false);
      assert.deepEqual(call.structuredContent.value, value);
    }
  }
});

test("Worker catalog uploads require the admin flag and the normalized storefront image is public", async t => {
  const {request} = await fixture(t);
  const image = readFileSync(new URL("../public/img/ripple.webp", import.meta.url));
  let path;
  for (const role of roles) {
    const form = new FormData();
    form.set("file", new Blob([image], {type:"image/webp"}), "ripple.webp");
    const response = await request(role, "/api/upload", form);
    if (role === "admin") {
      assert.equal(response.status, 200);
      ({path} = await response.json());
      assert.match(path, /^\/media\/[0-9a-f-]+\.webp$/);
    } else {
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), {error:"adminOnly"});
    }
  }
  for (const role of roles) {
    const response = await request(role, path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
    assert.ok((await response.arrayBuffer()).byteLength > 12);
  }
});

test("Worker account addresses and all three management pages require their respective roles", async t => {
  const {request} = await fixture(t);
  for (const [index, role] of roles.entries()) {
    for (const page of ["addresses", "admin", "editor", "shop-settings"]) {
      const status = page === "addresses" ? permissions.customer[index] : [401, 403, 200][index];
      const path = "/en/" + page;
      const snapshot = await request(role, "/api/page" + path);
      assert.equal(snapshot.status, status, role + " page data " + page);
      const html = await request(role, path);
      if (role === "guest") {
        assert.equal(html.status, 302);
        assert.equal(html.headers.get("location"), "/en/login?next=" + encodeURIComponent(path));
      } else assert.equal(html.status, status, role + " HTML " + page);
    }
  }
});

async function enrollFixtureKey(db, role) {
  const id = randomBytes(32).toString("base64url");
  const publicKey = generateKeyPairSync("ec", {namedCurve:"P-256"}).publicKey.export({format:"jwk"});
  const fields = cose.COSEKEYS;
  const encoded = isoCBOR.encode(new Map([
    [fields.kty, cose.COSEKTY.EC2], [fields.alg, cose.COSEALG.ES256], [fields.crv, cose.COSECRV.P256],
    [fields.x, Buffer.from(publicKey.x, "base64url")], [fields.y, Buffer.from(publicKey.y, "base64url")]
  ]));
  await db.prepare("INSERT INTO shop_authenticators(id,account,public_key,counter) VALUES(?,?,?,0)")
    .bind(id, principals[role].id, Buffer.from(encoded).toString("base64url")).run();
  return id;
}

test("Worker private operations require verification after account passkey enrollment", async t => {
  const context = await fixture(t);
  const http = sender(t, context, "HTTP"), socket = sender(t, context, "WebSocket");
  for (const role of ["customer", "admin"]) {
    const id = await enrollFixtureKey(context.env.DB, role);
    const page = await context.request(role, "/api/page/en/account");
    const {state} = await page.json();
    assert.deepEqual(state.hostedKeys, {count:1, verified:false});
    for (const [path, next] of [["/de/registrieren", "register"], ["/de/bestellung/test-order", "/de/bestellung/test-order"]]) {
      const locked = await context.request(role, "/api/page" + path);
      assert.equal(locked.status, 403);
      assert.deepEqual(await locked.json(), {error:"passkeyPending"});
      const document = await context.request(role, path + "?currency=USD");
      assert.equal(document.status, 303);
      assert.equal(document.headers.get("location"), "/de/konto?" + new URLSearchParams({next,currency:"USD"}));
    }
    assert.equal(state.profile, null);
    assert.deepEqual(state.orders, []);
    const register = await context.request(role, "/api/account/keys/register/options", {});
    assert.equal(register.status, 403);
    assert.equal((await register.json()).error, "passkeyPending");
    const verify = await context.request(role, "/api/account/keys/verify/options", {});
    assert.equal(verify.status, 200);
    const {publicKey} = await verify.json();
    assert.deepEqual(publicKey.allowCredentials.map(key => key.id), [id]);
    const finish = await context.request(role, "/api/account/keys/verify/finish", {});
    assert.equal(finish.status, 400);
    assert.deepEqual(await finish.json(), {error:"passkeyFailed"});
    assert.equal(finish.headers.has("set-cookie"), false);
    for (const send of [http, socket]) {
      for (const [name, input] of [
        ["register", {name:"Fixture Buyer"}], ["checkout", checkout(role)],
        ["profile.addresses", {billing:address(role), shipping:address(role)}],
        ["demo.voucher", {currency:"EUR"}],
        ...(role === "admin" ? [["admin", {}], ["dashboard", {}]] : [])
      ]) assertReply(await send(role, name, input), 403, "passkeyPending", role + " locked " + name);
      const cart = assertReply(await send(role, "cart", {id:"ripple", qty:1}), 200, undefined, role + " public basket");
      assert.equal(cart.ripple, 1);
    }
  }
});

test("Worker passkey endpoints distinguish guest denial, enrollment and missing credentials", async t => {
  const {request} = await fixture(t);
  for (const role of roles) {
    for (const [path, signedStatus, signedError] of [
      ["register/options", 200], ["register/finish", 400, "passkeyFailed"],
      ["verify/options", 409, "passkeyUnavailable"], ["verify/finish", 409, "passkeyUnavailable"]
    ]) {
      // No ceremony is completed with an empty response. The complete signed
      // registration and verification flows live in tests/browser_hosted_keys.py.
      const response = await request(role, "/api/account/keys/" + path, {});
      const expected = role === "guest" ? 401 : signedStatus;
      assert.equal(response.status, expected, role + " " + path);
      const body = await response.json();
      if (expected === 200) {
        assert.equal(body.publicKey.user.name, principals[role].email);
        assert.equal(body.publicKey.rp.id, new URL(origin).hostname);
        assert.equal(body.publicKey.authenticatorSelection.userVerification, "required");
        assert.ok(body.publicKey.challenge && body.ticket);
      } else {
        assert.deepEqual(body, {error:role === "guest" ? "login" : signedError});
        assert.equal(response.headers.has("set-cookie"), false);
      }
    }
  }
});
