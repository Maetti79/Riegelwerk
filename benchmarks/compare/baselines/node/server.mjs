// Baseline: Node.js standard library only (node:http + node:sqlite). No framework.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(process.argv[2]);
db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;");
const featured = db.prepare("SELECT data FROM products WHERE active=1 ORDER BY position LIMIT 6");
const catalog = db.prepare("SELECT data FROM products WHERE active=1 ORDER BY position");
const records = stmt => stmt.all().map(r => JSON.parse(r.data));
const exists = db.prepare("SELECT 1 FROM products WHERE id=? AND active=1");
const remember = db.prepare("INSERT OR IGNORE INTO cart_requests VALUES(?,?,?,?)");
const add = db.prepare("INSERT INTO cart VALUES(?,?,?) ON CONFLICT(session,product) DO UPDATE SET qty=min(99,qty+excluded.qty)");
const count = db.prepare("SELECT coalesce(sum(qty),0) AS n FROM cart WHERE session=?");
const en = v => (v && typeof v === "object" ? v.en : v) ?? "";
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const euro = c => (c / 100).toFixed(2).replace(".", ",") + " €";
const sid = req => /(?:^|;\s*)sid=([a-f0-9]{32})/.exec(req.headers.cookie || "")?.[1];

function page(rows) {
  const cards = rows.map(p => `<article class="card"><a href="/en/product/${esc(p.id)}"><h2>${esc(en(p.name))}</h2></a><p>${esc(en(p.description))}</p><p class="price">${euro(p.price)}</p><form method="post" action="/api/cart"><input type="hidden" name="id" value="${esc(p.id)}"><button>Add to cart</button></form></article>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shop</title><meta name="description" content="Lighting, ceramics and everyday objects. Selected for their form, their material and the place they hold in daily life."><meta property="og:type" content="website"><meta property="og:title" content="The studio collection"><meta property="og:description" content="Lighting, ceramics and everyday objects. Selected for their form, their material and the place they hold in daily life."><meta property="og:locale" content="en_GB"><link rel="stylesheet" href="/shop.css"></head><body><header><a href="/">Shop</a><nav><a href="/catalog">Catalog</a><a href="/cart">Cart</a></nav></header><main><h1>Featured</h1><section class="grid">${cards}</section></main><footer>Benchmark baseline</footer><script type="application/json" id="initial-state">${JSON.stringify({products: rows}).replace(/</g, "\\u003c")}</script></body></html>`;
}
function send(res, status, type, body, extra = {}) {
  res.writeHead(status, {"Content-Type": type, "Content-Length": Buffer.byteLength(body), ...extra});
  res.end(body);
}
http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/") {
    const extra = sid(req) ? {} : {"Set-Cookie": `sid=${randomBytes(16).toString("hex")}; Path=/; HttpOnly; SameSite=Lax`};
    return send(res, 200, "text/html; charset=utf-8", page(records(featured)), extra);
  }
  if (req.method !== "POST") return send(res, 404, "text/plain", "missing");
  let raw = "";
  req.on("data", c => { raw += c; if (raw.length > 65536) req.destroy(); });
  req.on("end", () => {
    if (req.url === "/api/products")
      return send(res, 200, "application/json", JSON.stringify({value: records(catalog)}));
    if (req.url === "/api/cart") {
      const session = sid(req);
      let input;
      try { input = JSON.parse(raw); } catch { return send(res, 400, "application/json", '{"error":"form"}'); }
      if (!session || typeof input.id !== "string" || !Number.isInteger(input.qty) || input.qty < 1 || input.qty > 99 ||
          !/^[0-9a-f-]{36}$/.test(input.key) || !exists.get(input.id))
        return send(res, 400, "application/json", '{"error":"form"}');
      db.exec("BEGIN IMMEDIATE");
      try {
        if (remember.run(session, input.key, input.id, input.qty).changes) add.run(session, input.id, input.qty);
        const n = count.get(session).n;
        db.exec("COMMIT");
        return send(res, 200, "application/json", JSON.stringify({value: {count: n}}));
      } catch (e) { db.exec("ROLLBACK"); throw e; }
    }
    send(res, 404, "text/plain", "missing");
  });
}).listen(Number(process.argv[3]), "127.0.0.1", () => console.log("Listening on " + process.argv[3]));
