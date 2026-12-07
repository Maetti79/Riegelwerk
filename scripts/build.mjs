import { build } from "esbuild";
import fs from "node:fs";
import {createHash} from "node:crypto";
import {compile, runtime} from "../framework/language.mjs";
import {components, renderComponent} from "../framework/components.mjs";
import {internationalize} from "../framework/i18n.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
const root = fileURLToPath(new URL("../", import.meta.url));
const deploymentBuild = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
process.chdir(root);
const read = name => fs.readFileSync(name, "utf8");
const jsonFile = name => JSON.parse(read(name));
const tree = dir => fs.readdirSync(dir, {
  withFileTypes: true
}).filter(f => f.name !== "__pycache__").flatMap(f => f.isDirectory() ? tree(path.join(dir, f.name)) : [path.join(dir, f.name)]);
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
const folders = ["public", "framework", "server", "shop", "scripts", "drizzle", "db", "tests", "docs", "native", "examples", "editors", ".github", "deploy", "conformance"];
// Benchmark output may contain local databases and keys. Only package the published test inputs and results.
const benchmarkFiles = [
  "README.md", "README.de.md", "results.json", "bind_hashes.py", "build_helper.py", "dashboard_scale.py", "fixture_auth.py",
  "hashes.cpp", "measure_scale.py", "prepare_scale.py", "scale_fixture.py", "scaled_catalog.py",
  "seed.cpp", "sustained.py", "verify_scale.py"
].map(name => "benchmarks/shop-scale/" + name);
const projectGuides = ["README.md", "README.de.md", "AGENTS.md", "AGENTS.de.md", "SECURITY.md", "SECURITY.de.md"];
const files = ["Makefile", "LICENSE", ".gitignore", ...projectGuides, "package.json", "package-lock.json", ...benchmarkFiles, ...folders.filter(f => fs.existsSync(f)).flatMap(tree)].filter(n => fs.existsSync(n) && !n.endsWith("assets.generated.mjs"));
const archive = zip(files);
const assets = {};
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
function asset(url, type, bytes) {
  assets[url] = [type, Buffer.from(bytes).toString("base64"), hash(bytes), Buffer.byteLength(bytes)];
}
for (const file of tree("public")) {
  const name = file.slice(7),
    ext = path.extname(name),
    type = {
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".webp": "image/webp", ".webm":"video/webm", ".ogg":"audio/ogg", ".woff2":"font/woff2"
    }[ext];
  if (type) asset(name.startsWith("img/") ? "/" + name : "/ui/" + name, type, fs.readFileSync(file));
}
for (const f of ["router.mjs", "i18n.mjs", "client.js", "busy.js", "ajax.js"]) asset("/framework/" + f, "text/javascript; charset=utf-8", read("framework/" + f));
asset("/download/webassembler.zip", "application/zip", archive);
assets["/icon.svg"] = assets["/ui/icon.svg"] = assets["/ui/project-mark.svg"];
async function renderViews(viewProgram, shopMessages) {
  const result = {};
  for (const lang of ["de", "en"]) {
    const vm = runtime(viewProgram, {
      ui: components(),
      i18n: {
        text: internationalize(shopMessages, lang).get
      }
    });
    const pages = {};
    for (const [target, cls, args] of [["hero", "HeroCopy", []], ["faq", "ServicePage", []], ["developers", "DeveloperPage", [false]], ["frameworkStory", "FrameworkStory", [false]], ...["imprint", "terms", "privacy"].map(name => [name, "InfoPage", [name]])]) {
      pages[target] = renderComponent(await vm.invoke(await vm.object(cls, []), "show", args));
    }
    pages.heroImage = read("shop/hero-image.html").replaceAll("@assets@", "/v/" + jsonFile("shop/assets.json").version)
      .replace("@alt@", () => renderComponent(shopMessages.heroPhotoAlt[lang]));
    result[lang] = pages;
  }
  return result;
}
const shopMessages = jsonFile("shop/messages.json"), shopRoutes = jsonFile("shop/routes.json");
const designDefault = jsonFile("shop/design.json"), viewSource = read("shop/views.rgl");
const shopViews = await renderViews(compile(viewSource), shopMessages);
const bootstrap = JSON.stringify({messages:shopMessages, routes:shopRoutes, baseDesign:designDefault, views:shopViews});
const uiContextPath = "/ui/context-" + hash(bootstrap) + ".json";
asset(uiContextPath, "application/json", bootstrap);
const vars = {
  shopViews, uiContextPath,
  assets,
  assetVersion: jsonFile("shop/assets.json").version,
  shopSource: read("shop/shop.rgl"),
  jobSource: read("shop/jobs.rgl"),
  jobRegistry: jsonFile("shop/jobs.json"),
  viewSource,
  httpSource: read("shop/http.rgl"),
  catalogSeed: jsonFile("shop/catalog.json"),
  designDefault, shopRoutes, shopMessages
};
const data = Object.entries(vars).map(([k, v]) => "export const " + k + "=" + JSON.stringify(v) + ";").join("\n");
fs.writeFileSync("server/assets.generated.mjs", data);
// The preview imports this module for fresh assets. Only the build CLI writes deployable output.
if (deploymentBuild) {
  fs.mkdirSync("dist/server", {recursive:true});
  fs.mkdirSync("dist/.openai", {recursive:true});
  fs.writeFileSync("dist/webassembler.zip", archive);
  const entry = process.argv.includes("--sites") ? 'export {default} from "./.openai/sites-entry.mjs"' :
    'export {default} from "./server/entry.mjs"; export {LiveHub} from "./server/live-hub.mjs"';
  await build({stdin:{contents:entry, resolveDir:root}, outfile:"dist/server/index.js", bundle:true, format:"esm", platform:"browser",target:"es2022", legalComments:"inline"});
  if (fs.existsSync(".openai/hosting.json")) fs.copyFileSync(".openai/hosting.json", "dist/.openai/hosting.json");
  fs.cpSync("drizzle", "dist/.openai/drizzle", {recursive:true});
  console.log("Built Worker, browser assets and source archive:", archive.length, "bytes of source.");
}
