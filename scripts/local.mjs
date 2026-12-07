import { allowDevRequest } from "./dev-origin.mjs";
import "./build.mjs";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { accessIdentity } from "../server/access.mjs";
import { nodeShell } from "./node-shell.mjs";
import { localStorage } from "./local-store.mjs";
const {
  serveRequest,
  localLive,shopJobs
} = await import("../server/entry.mjs");
const {
  WebSocketServer
} = await import("ws").catch(() => ({
  WebSocketServer: null
}));
const portArg = process.argv.indexOf("--port");
const port = Number(process.env.PORT || (portArg >= 0 ? process.argv[portArg + 1] : 5173)),
  host = process.env.HOST || "127.0.0.1";
const env = localStorage((process.env.RGL_DATA_DIR ?? process.env.WA_DATA_DIR) || fileURLToPath(new URL("../.local/", import.meta.url)));
env.SHOP_ADMIN_EMAIL = process.env.SHOP_ADMIN_EMAIL || "";
env.RGL_SERVICES=(process.env.RGL_SERVICES ?? process.env.WA_SERVICES) || "{}";
const profiles=JSON.parse((process.env.RGL_SHELL_PROFILES ?? process.env.WA_SHELL_PROFILES) || "{}");
env.RGL_SHELL=(services,store)=>nodeShell(services,profiles,store);
const queue=shopJobs(env);
let running=false;
const tick=setInterval(async()=>{if(running)return;running=true;try{await queue.drain();}catch(e){console.error("Job runner:",e.message);}finally{running=false;}},2000);
tick.unref();
const devMail = (process.env.RGL_DEV_EMAIL ?? process.env.WA_DEV_EMAIL) || "";
if (devMail && !["localhost", "127.0.0.1", "::1"].includes(host)) throw Error("RGL_DEV_EMAIL requires a loopback listener");
const devKey = randomBytes(32).toString("hex");
function allowDev(req, upgrade = false) {
  if (!devMail) return true;
  const authority = (host === "::1" ? "[::1]" : host) + ":" + server.address().port;
  return allowDevRequest(req, authority, devKey, upgrade);
}
env.RGL_ACCESS_ISSUER = (process.env.RGL_ACCESS_ISSUER ?? process.env.WA_ACCESS_ISSUER);
env.RGL_ACCESS_AUD = (process.env.RGL_ACCESS_AUD ?? process.env.WA_ACCESS_AUD);
for (const name of ["RGL_PROFILE_KEY","RGL_PUBLIC_ORIGIN","RGL_SEO_ORIGIN","RGL_SEO_INDEX","RGL_SEO_OFFERS"])
  if (process.env[name]) env[name] = process.env[name];
const principal = req => devMail ? {id: "local-" + devMail, email: devMail} : accessIdentity(req, env);
function requestFrom(req, body) {
  const h = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v && !k.startsWith("oai-authenticated-")) h.set(k, String(v));
  h.set("CF-Connecting-IP", req.socket.remoteAddress || "local");
  const url = "http://" + (req.headers.host || "localhost") + req.url;
  if (req.headers.origin && new URL(req.headers.origin).host === req.headers.host) h.set("origin", new URL(url).origin);
  return new Request(url, {
    method: req.method,
    headers: h,
    ...(body ? {
      body,
      duplex: "half"
    } : {})
  });
}
const server = createServer(async (req, res) => {
  try {
    if (!allowDev(req)) { res.writeHead(403); res.end(); return; }
    if (req.url.startsWith("/signin-with-chatgpt") || req.url.startsWith("/signout-with-chatgpt")) {
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8"
      });
      res.end("Hosted sign-in is available on the published site. For local development, set RGL_DEV_EMAIL and restart. / Gehostete Anmeldung auf der veröffentlichten Site. Lokal RGL_DEV_EMAIL setzen und neu starten.");
      return;
    }
    const parts = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 2300000) {
        res.writeHead(413);
        res.end();
        return;
      }
      parts.push(chunk);
    }
    const request = requestFrom(req, parts.length ? Buffer.concat(parts) : null);
    const result = await serveRequest(request, env, undefined, await principal(request));
    res.writeHead(result.status, {
      ...Object.fromEntries(result.headers),
      "set-cookie": [...result.headers.getSetCookie(), ...(devMail && req.method === "GET"
        ? ["rgl_dev=" + devKey + "; Path=/; HttpOnly; SameSite=Strict"] : [])]
    });
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch (e) {
    console.error(e.message);
    res.writeHead(e.status || 500);
    res.end();
  }
});
if (WebSocketServer) {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 65536
  });
  server.on("upgrade", (req, socket, head) => {
    if (!allowDev(req, true) || req.url !== "/live") {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(req, socket, head, async ws => {
      try {
        const request = requestFrom(req);
        const done = localLive(env, request, m => ws.send(JSON.stringify(m)), cb => ws.on("message", m => cb(m.toString())), () => ws.close(), await principal(request));
        ws.on("close", done);
      } catch {
        ws.close(1008);
      }
    });
  });
}
server.listen(port, host, () => console.log("Riegelwerk on http://" + host + ":" + port));
