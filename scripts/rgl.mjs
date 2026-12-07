#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { compile, runtime } from "../framework/language.mjs";
import { database, files } from "../framework/storage.mjs";
import { applicationJobs, extensionTools } from "../server/extensions.mjs";
import { localStorage } from "./local-store.mjs";
import { nodeShell } from "./node-shell.mjs";
const [command, path, target, argument = "[]", delay = "0", key] = process.argv.slice(2);
let env;
try {
  if (!["check", "run", "jobs"].includes(command) || !path) throw Error("Usage: rgl check file.rgl | rgl run file.rgl Class.method '[args]' | rgl jobs enqueue|status|run ...");
  const source = command === "jobs" ? null : compile(await readFile(path, "utf8"),path);
  if (command === "check") console.log([...source.classes.keys(), ...source.contracts.keys()].join(", "));else {
    env = localStorage((process.env.RGL_DATA_DIR ?? process.env.WA_DATA_DIR) || fileURLToPath(new URL("../.local/", import.meta.url)));
    env.RGL_SERVICES = (process.env.RGL_SERVICES ?? process.env.WA_SERVICES) || "{}";
    env.RGL_SHELL = (services, store) => nodeShell(services, JSON.parse((process.env.RGL_SHELL_PROFILES ?? process.env.WA_SHELL_PROFILES) || "{}"), store);
    const jobs = compile(await readFile(new URL("../shop/jobs.rgl", import.meta.url), "utf8"));
    const registry = JSON.parse(await readFile(new URL("../shop/jobs.json", import.meta.url), "utf8"));
    const queue = applicationJobs(env, jobs, registry);
    let result;
    if (command === "jobs") {
      if (path === "run") result = {
        processed: await queue.drain()
      };else if (path === "status") result = await queue.get(target);else if (path === "enqueue") result = await queue.enqueue(target, JSON.parse(process.argv[5] || "null"), Number(delay), key ?? null);else throw Error("Unknown jobs command");
    } else {
      const [type, method] = String(target).split("."),
        args = JSON.parse(argument);
      if (!Array.isArray(args)) throw Error("Arguments must be an array");
      const store = files(env.BUCKET);
      const vm = runtime(source, {
        ...extensionTools(env, store),
        db: database(env.DB, {
          products: "products"
        }),
        file: store,
        job: {
          enqueue: queue.enqueue,
          status: queue.get
        }
      });
      result = await vm.invoke(await vm.object(type, []), method, args);
    }
    console.log(JSON.stringify(result));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  env?.dispose();
}
