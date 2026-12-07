import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {fileURLToPath} from "node:url";

test("refreshing preview assets preserves the selected hosting adapter and release archive", t => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "wa-preview-build-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  for (const name of ["scripts", "framework", "server", "public", "shop", "drizzle", "package.json"])
    cpSync(join(root, name), join(dir, name), {recursive:true});
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  mkdirSync(join(dir, ".openai"));
  writeFileSync(join(dir, ".openai/sites-entry.mjs"), 'export default { fetch() {return new Response("site adapter selected")} };');
  const node = (...args) => execFileSync(process.execPath, args, {cwd:dir});
  const refresh = () => node("--input-type=module", "-e", 'await import("./scripts/build.mjs")');
  refresh();
  assert.ok(existsSync(join(dir, "server/assets.generated.mjs")));
  assert.equal(existsSync(join(dir, "dist")), false);
  node("scripts/build.mjs", "--sites");
  const workerPath = join(dir, "dist/server/index.js"), zipPath = join(dir, "dist/webassembler.zip");
  const worker = readFileSync(workerPath), zip = readFileSync(zipPath);
  assert.ok(worker.toString().includes("site adapter selected"));
  writeFileSync(join(dir, "public/preview-only.css"), ".preview {display: block}");
  refresh();
  assert.deepEqual(readFileSync(workerPath), worker);
  assert.deepEqual(readFileSync(zipPath), zip);
  assert.ok(readFileSync(join(dir, "server/assets.generated.mjs"), "utf8").includes("preview-only.css"));
});
