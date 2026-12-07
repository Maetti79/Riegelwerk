import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { unzipSync, strFromU8 } from "fflate";
import { encode as pngEncode, decode as pngDecode } from "fast-png";
import jpeg from "jpeg-js";
import { externalServices, endpoint, jsonTools } from "../framework/network.mjs";
import { ajaxClient } from "../framework/ajax.js";
import { mediaTools } from "../framework/media.mjs";
import { jobQueue } from "../framework/jobs.mjs";
import { files } from "../framework/storage.mjs";
import { localStorage } from "../scripts/local-store.mjs";
import { nodeShell } from "../scripts/node-shell.mjs";
import { compile, runtime } from "../framework/language.mjs";
import { extensionTools } from "../server/extensions.mjs";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import worker, { LiveHub } from "../dist/server/index.js";
function fixture(t) {
  const dir = mkdtempSync(tmpdir() + "/rgl-extensions-"),
    env = localStorage(dir);
  t.after(() => {
    env.dispose();
    rmSync(dir, {
      force: true,
      recursive: true
    });
  });
  return {
    env,
    store: files(env.BUCKET)
  };
}
async function provider(t) {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    requests.push({
      path: req.url,
      headers: req.headers,
      body
    });
    if (req.url.endsWith("/redirect")) {
      res.writeHead(302, {
        Location: "/unconfigured"
      });
      res.end();
      return;
    }
    if (req.url.endsWith("/soap") || req.url.endsWith("/fault")) {
      const ns = req.headers["content-type"].startsWith("application/soap+xml") ? "http://www.w3.org/2003/05/soap-envelope" : "http://schemas.xmlsoap.org/soap/envelope/";
      res.writeHead(req.url.endsWith("/fault") ? 500 : 200, {
        "Content-Type": "text/xml"
      });
      res.end('<s:Envelope xmlns:s="' + ns + '"><s:Body>' + (req.url.endsWith("/fault") ? '<s:Fault><faultstring>Unavailable</faultstring></s:Fault>' : '<answer>12</answer>') + '</s:Body></s:Envelope>');
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      name: "Riegelwerk",
      input: body ? JSON.parse(body) : null
    }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(r => {
    server.close(r);
    server.closeAllConnections();
  }));
  return {
    requests,
    services: {
      demo: {
        base: "http://127.0.0.1:" + server.address().port + "/v1/",
        methods: ["GET", "POST"]
      }
    }
  };
}
test("RGL calls a real HTTP provider and round-trips JSON with scoped paths", async t => {
  const {
      env,
      store
    } = fixture(t),
    {
      services,
      requests
    } = await provider(t);
  env.RGL_SERVICES = services;
  const code = 'class Remote\nmethod run(data)\nlet value = api.post("demo", "record", data)\nreturn json.parse(json.stringify(value))\nend\nend';
  const vm = runtime(compile(code), extensionTools(env, store));
  assert.deepEqual(await vm.invoke(await vm.object("Remote", []), "run", [{
    id: 3
  }]), {
    name: "Riegelwerk",
    input: {
      id: 3
    }
  });
  for (const path of ["https://other.invalid", "//other.invalid", "../x", "%2e%2e/x", "%2ftest", "a\\b"]) assert.throws(() => endpoint(services, "demo", path));
  assert.throws(() => endpoint(services, "demo", "items", "DELETE"));
  assert.equal(requests[0].path, "/v1/record");
  const net = externalServices(services);
  await assert.rejects(net.api.get("demo", "redirect"), /redirect/);
  const tool = extensionTools(env, store);
  await tool.api.download("demo", "items", "downloads/products.json");
  assert.match(strFromU8((await store.read("downloads/products.json")).body), /Riegelwerk/);
});
test("SOAP 1.1 and 1.2 send correct envelopes, escape values and surface Faults", async t => {
  const {
      services,
      requests
    } = await provider(t),
    net = externalServices(services);
  for (const version of ["1.1", "1.2"]) assert.match(await net.soap.call("demo", "soap", "urn:studio", "Price", {
    sku: "A&B"
  }, "urn:Price", version), /<answer>12/);
  assert.equal(requests[0].headers.soapaction, '"urn:Price"');
  assert.match(requests[0].body, /A&amp;B/);
  assert.match(requests[1].headers["content-type"], /application\/soap\+xml.*urn:Price/);
  await assert.rejects(net.soap.call("demo", "fault", "urn:studio", "Price", {}), /SOAP Fault/);
});
test("AJAX shares the JSON action contract, supports cancellation and rejects cross-origin paths", async () => {
  let seen;
  const ajax = ajaxClient(async (url, opts) => {
    seen = {
      url,
      opts
    };
    return Response.json({
      ok: true
    });
  }, "https://store.test");
  const controller = new AbortController();
  assert.deepEqual(await ajax.post("/api/action", {
    name: "state"
  }, controller.signal), {
    ok: true
  });
  assert.equal(seen.opts.signal, controller.signal);
  assert.equal(seen.opts.body, '{"name":"state"}');
  await assert.rejects(ajax.get("https://else.test/data"), /same-origin/);
});
test("native shell runs fixed profiles, curl and wget use real binaries", async t => {
  const {
      store
    } = fixture(t),
    {
      services
    } = await provider(t);
  const shell = nodeShell(services, {
    text: {
      program: process.execPath,
      args: ["-e", "process.stdin.pipe(process.stdout)"]
    }
  }, store);
  assert.equal(await shell.run("text", "Hello world"), "Hello world");
  await assert.rejects(shell.run("missing", ""), /Unknown/);
  assert.equal(JSON.parse(await shell.curl("demo", "item")).name, "Riegelwerk");
  await shell.wget("demo", "item", "copies/catalog.json");
  assert.equal(JSON.parse(strFromU8((await store.read("copies/catalog.json")).body)).name, "Riegelwerk");
  await assert.rejects(shell.curl("demo", "redirect"), /failed/);
});
test("PNG, JPEG and shop WebP resize to PNG with proportional geometry and pixel checks", async t => {
  const {
      store
    } = fixture(t),
    {
      image
    } = mediaTools(store);
  const pixels = Uint8Array.from({
    length: 8 * 4 * 4
  }, (_, i) => [200, 30, 50, 255][i % 4]);
  const inputs = [["red.png", pngEncode({
    width: 8,
    height: 4,
    data: pixels,
    channels: 4
  }), [4, 2]], ["red.jpeg", jpeg.encode({
    width: 8,
    height: 4,
    data: pixels
  }).data, [4, 2]], ["arc.webp", readFileSync(new URL("../public/img/arc.webp", import.meta.url)), [4, 4]]];
  for (const [name, bytes, expected] of inputs) {
    await store.write(name, bytes);
    const r = await image.resize(name, "out.png", 4, 4);
    assert.deepEqual([r.width, r.height], expected);
    const p = pngDecode((await store.read("out.png")).body);
    assert.deepEqual([p.width, p.height], expected);
    if (name.startsWith("red")) assert.ok(Math.abs(p.data[0] - 200) < 5 && p.data[3] === 255);else assert.ok(p.data.some((c, i) => i % 4 !== 3 && c > 0));
  }
  await assert.rejects(image.resize("arc.webp", "bad.png", 8000, 8000), /dimensions/);
});
test("ZIP preserves binary data, nested directory members and excludes its own previous version", async t => {
  const {
      store
    } = fixture(t),
    {
      zip
    } = mediaTools(store);
  await store.write("docs/a.json", "{}");
  await store.write("docs/Bilder 2026/Grüße.v2.bin", Uint8Array.of(0, 255, 1));
  await store.write("brief.txt", "yes");
  for (let i = 0; i < 2; i++) await zip.create("docs/out.zip", ["docs/", "brief.txt", "empty/", "docs/a.json"]);
  const entries = unzipSync((await store.read("docs/out.zip")).body);
  assert.deepEqual(Object.keys(entries).sort(), ["brief.txt", "docs/", "docs/a.json", "docs/Bilder 2026/Grüße.v2.bin", "empty/"].sort());
  assert.deepEqual([...entries["docs/Bilder 2026/Grüße.v2.bin"]], [0, 255, 1]);
  await assert.rejects(zip.create("docs/out.zip", ["missing.txt"]), /not found/);
  assert.ok((await store.size("docs/out.zip")) > 0);
});
test("jobs deduplicate, delay, retry with backoff and resolve once under concurrent runners", async t => {
  const {
    env
  } = fixture(t);
  let time = 1000000,
    calls = 0;
  const run = async data => {
    if (++calls === 1) throw Error("temporary");
    return data + 1;
  };
  const q = jobQueue(env.DB, {
    increment: run
  }, {
    now: () => time
  });
  const id = await q.enqueue("increment", 5, 2, "once");
  assert.equal(await q.enqueue("increment", 5, 2, "once"), id);
  assert.equal(await q.runNext(), false);
  time += 2000;
  await q.runNext();
  assert.equal((await q.get(id)).state, "queued");
  assert.equal(await q.runNext(), false);
  time += 1000;
  assert.deepEqual((await Promise.all([q.runNext(), q.runNext()])).sort(), [false, true]);
  assert.equal((await q.get(id)).result, 6);
  assert.equal(calls, 2);
});
test("jobs recover abandoned claims, reject outdated completions and stop after the final attempt", async t => {
  const {
    env
  } = fixture(t);
  let time = 0,
    release,
    started;
  const begin = new Promise(r => started = r);
  const q = jobQueue(env.DB, {
    sample: async (_, ctx) => {
      if (ctx.attempt === 1) {
        started();
        await new Promise(r => release = r);
        return "old";
      }
      return "new";
    },
    broken: () => {
      throw Error("bad");
    }
  }, {
    now: () => time,
    leaseMs: 1000,
    maxAttempts: 2
  });
  const first = await q.enqueue("sample"),
    slow = q.runNext();
  await begin;
  time = 2000;
  await q.runNext();
  release();
  await slow;
  assert.equal((await q.get(first)).result, "new");
  const bad = await q.enqueue("broken");
  await q.runNext();
  time += 2000;
  await q.runNext();
  assert.equal((await q.get(bad)).state, "failed");
  assert.equal(await q.runNext(), false);
});
test("bundled worker exports a real catalog ZIP and restricts fetches to administrators", async t => {
  const {
    env
  } = fixture(t);
  env.SHOP_ADMIN_EMAIL = "owner@example.test";
  const issuer = "https://fixtures.cloudflareaccess.com";
  const {publicKey, privateKey} = await generateKeyPair("RS256");
  const jwk = {...await exportJWK(publicKey), kid:"fixture", alg:"RS256"};
  env.RGL_ACCESS_ISSUER = issuer;
  env.RGL_ACCESS_AUD = "test-audience";
  t.mock.method(globalThis, "fetch", async url => {
    assert.equal(String(url), issuer + "/cdn-cgi/access/certs");
    return Response.json({keys:[jwk]});
  });
  const jwt = await new SignJWT({email:"owner@example.test", type:"app"})
    .setProtectedHeader({alg:"RS256",kid:"fixture"}).setIssuer(issuer)
    .setAudience("test-audience").setSubject("owner").setExpirationTime("5m").sign(privateKey);
  const headers = {"Cf-Access-Jwt-Assertion":jwt, "Content-Type":"application/json"};
  const request = (path, opts = {}) => worker.fetch(new Request("https://store.test" + path, opts), env);
  const action = (name, input, h = headers) => request("/api/action", {
    method: "POST",
    headers: h,
    body: JSON.stringify({
      name,
      input
    })
  });
  assert.equal((await action("exportCatalog", {
    key: "test"
  }, {})).status, 403);
  assert.equal((await action("admin", {}, {"oai-authenticated-user-id":"fixture","oai-authenticated-user-email":"owner@example.test"})).status,403);
  const r = await action("exportCatalog", {
    key: "test"
  });
  assert.equal(r.status, 200);
  const id = (await r.json()).result.value;
  const state = await (await action("jobStatus", {
    id
  })).json();
  assert.equal(state.result.value.state, "done");
  const url = "/api/exports/" + id;
  assert.equal((await request(url)).status, 403);
  const zip = await request(url, {
    headers
  });
  assert.equal(zip.headers.get("content-type"), "application/zip");
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  const products = JSON.parse(strFromU8(entries["exports/" + id + "/products.json"]));
  assert.ok(products.some(p => p.id === "arc"));
});

test("two Worker contexts share the Durable Object revision channel", async t => {
  const {env} = fixture(t);
  env.SHOP_ADMIN_EMAIL = "owner@example.test";
  const hub = new LiveHub({}, env);
  const notices = [];
  hub.peers.add(async message => notices.push(message.revision));
  const namespace = {
    idFromName: name => name,
    get(name) {
      assert.equal(name,"catalog");
      return {fetch: (url, init) => hub.fetch(new Request(url,init))};
    }
  };
  const {serveRequest} = await import("../server/entry.mjs");
  const owner = {id:"owner", email:"owner@example.test"};
  for (const ctx of [{...env,RGL_LIVE:namespace},{...env,RGL_LIVE:namespace}]) {
    const call = (name, input) => serveRequest(new Request("https://store.test/api/action", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({name,input})
    }),ctx,undefined,owner);
    const state = (await (await call("state")).json()).result.value;
    assert.equal((await call("product",state.products[0])).status,200);
  }
  assert.equal(notices.length,2);
  assert.notEqual(notices[0],notices[1]);
});
