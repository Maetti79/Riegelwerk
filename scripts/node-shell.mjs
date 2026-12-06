import { spawn } from "node:child_process";
import { endpoint } from "../framework/network.mjs";
function processOutput(executable, args, input = "", limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH,
        LANG: "C"
      }
    });
    const chunks = [];
    let total = 0,
      error = null;
    const stop = reason => {
      if (!error) error = Error(reason);
      child.kill("SIGKILL");
    };
    const timer = setTimeout(() => stop("Process timed out"), 15000);
    child.stdout.on("data", chunk => {
      total += chunk.length;
      if (total > limit) stop("Process output too large");else chunks.push(chunk);
    });
    child.stderr.on("data", chunk => {
      total += chunk.length;
      if (total > limit) stop("Process output too large");
    });
    child.once("error", reason => {
      clearTimeout(timer);
      reject(Error(reason.code === "ENOENT" ? "Program not installed" : "Process could not start"));
    });
    child.once("close", code => {
      clearTimeout(timer);
      if (error || code !== 0) reject(error || Error("Process exited with code " + code));else resolve(Buffer.concat(chunks));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}
export function nodeShell(services, profiles, store) {
  function target(name, path) {
    const t = endpoint(services, name, path);
    if ([...t.headers].length) throw Error("Use api.request or api.download for a service with configured headers");
    return t.url;
  }
  return {
    async run(name, input = "") {
      if (!Object.hasOwn(profiles, name)) throw Error("Unknown shell profile");
      const p = profiles[name];
      if (typeof p.program !== "string" || !p.program.startsWith("/") || !Array.isArray(p.args) || !p.args.every(x => typeof x === "string")) throw Error("Invalid shell profile");
      if (typeof input !== "string" || Buffer.byteLength(input) > 65536) throw Error("Invalid process input");
      return (await processOutput(p.program, p.args, input, 1024 * 1024)).toString("utf8");
    },
    async curl(name, path) {
      const out = await processOutput("curl", ["--disable", "--globoff", "--silent", "--show-error", "--fail", "--max-time", "14", "--max-filesize", "8388608", "--proto", "=http,https", "--write-out", "\n%{http_code}", "--", target(name, path)]);
      const p = out.lastIndexOf(10),
        status = Number(out.subarray(p + 1).toString());
      if (status < 200 || status >= 300) throw Error("HTTP request failed");
      return out.subarray(0, p).toString("utf8");
    },
    async wget(name, path, destination) {
      const out = await processOutput("wget", ["--no-config", "--quiet", "--no-hsts", "--max-redirect=0", "--tries=1", "--timeout=14", "--output-document=-", "--", target(name, path)]);
      return store.write(destination, out);
    }
  };
}
