import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
const read = name => fs.readFileSync(name, "utf8");
const jsonFile = name => JSON.parse(read(name));
const tree = dir => fs.readdirSync(dir, {
  withFileTypes: true
}).flatMap(f => f.isDirectory() ? tree(path.join(dir, f.name)) : [path.join(dir, f.name)]);
function zip(names) {
  const chunks = [],
    entries = [];
  let offset = 0;
  for (const name of names) {
    const bytes = fs.readFileSync(name),
      packed = deflateRawSync(bytes),
      n = Buffer.from(name);
    let crc = -1;
    for (const v of bytes) {
      crc ^= v;
      for (let i = 0; i < 8; i++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0);
    }
    crc = (crc ^ -1) >>> 0;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(8, 8);
    h.writeUInt16LE(33, 12);
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(packed.length, 18);
    h.writeUInt32LE(bytes.length, 22);
    h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    h.copy(c, 6, 4, 28);
    c.writeUInt32LE(offset, 42);
    chunks.push(h, n, packed);
    entries.push(c, n);
    offset += h.length + n.length + packed.length;
  }
  const central = Buffer.concat(entries),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, central, end]);
}
const folders = ["public", "framework", "server", "shop", "scripts", "drizzle", "db", "tests", "docs"];
const files = ["LICENSE", ".gitignore", "README.md", "package.json", ...folders.filter(f => fs.existsSync(f)).flatMap(tree)].filter(n => fs.existsSync(n) && !n.endsWith("assets.generated.mjs"));
const archive = zip(files);
fs.mkdirSync("dist/server", {
  recursive: true
});
fs.mkdirSync("dist/.openai", {
  recursive: true
});
fs.writeFileSync("dist/webassembler.zip", archive);
const assets = {};
function asset(url, type, bytes) {
  assets[url] = [type, Buffer.from(bytes).toString("base64")];
}
for (const file of tree("public")) {
  const name = file.slice(7),
    ext = path.extname(name),
    type = {
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".webp": "image/webp"
    }[ext];
  if (type) asset(name.startsWith("img/") || name === "icon.svg" ? "/" + name : "/ui/" + name, type, fs.readFileSync(file));
}
for (const f of ["router.mjs", "i18n.mjs", "client.js"]) asset("/framework/" + f, "text/javascript; charset=utf-8", read("framework/" + f));
asset("/download/webassembler.zip", "application/zip", archive);
const vars = {
  assets,
  shopSource: read("shop/shop.wa"),
  viewSource: read("shop/views.wa"),
  httpSource: read("shop/http.wa"),
  catalogSeed: jsonFile("shop/catalog.json"),
  designDefault: jsonFile("shop/design.json"),
  shopRoutes: jsonFile("shop/routes.json"),
  shopMessages: jsonFile("shop/messages.json")
};
const data = Object.entries(vars).map(([k, v]) => "export const " + k + "=" + JSON.stringify(v) + ";").join("\n");
fs.writeFileSync("server/assets.generated.mjs", data);
const modules = ["framework/language.mjs", "framework/http.mjs", "framework/watch.mjs", "framework/components.mjs", "framework/storage.mjs", "framework/ui.mjs", "framework/router.mjs", "framework/i18n.mjs", "public/icons.js", "public/views.js", "server/assets.generated.mjs", "server/shop.mjs", "server/entry.mjs"];
// Each authored module keeps its normal ESM imports for Node. Workers receive a single module.
const compiled = modules.map(m => read(m).replace(/^import [^\n]+;\s*$/gm, "").replace(/^export (?=(?:async )?(?:function|const|class) )/gm, "")).join("\n");
fs.writeFileSync("dist/server/index.js", compiled);
if (fs.existsSync(".openai/hosting.json")) fs.copyFileSync(".openai/hosting.json", "dist/.openai/hosting.json");
fs.cpSync("drizzle", "dist/.openai/drizzle", {
  recursive: true
});
console.log("Built Worker, browser assets and source archive:", archive.length, "bytes of source.");
