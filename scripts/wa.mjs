#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { compile, runtime } from "../framework/language.mjs";
const [command, path, target, json = "[]"] = process.argv.slice(2);
try {
  if (!["check", "run"].includes(command) || !path) throw Error("Usage: wa check file.wa | wa run file.wa Class.method '[args]'");
  const program = compile(await readFile(path, "utf8"));
  if (command === "check") console.log([...program.classes.keys(), ...program.contracts.keys()].join(", "));else {
    const [type, method] = String(target).split(".");
    const args = JSON.parse(json);
    if (!Array.isArray(args)) throw Error("Arguments must be an array");
    const vm = runtime(program);
    console.log(JSON.stringify(await vm.invoke(await vm.object(type, []), method, args)));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
