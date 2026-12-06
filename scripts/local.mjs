import "./build.mjs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { nodeShell } from "./node-shell.mjs";
import { localStorage } from "./local-store.mjs";
const {
  workerFetch,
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
const env = localStorage(process.env.WA_DATA_DIR || fileURLToPath(new URL("../.local/", import.meta.url)));
env.SHOP_ADMIN_EMAIL = process.env.SHOP_ADMIN_EMAIL || "";
env.WA_SERVICES=process.env.WA_SERVICES || "{}";
const profiles=JSON.parse(process.env.WA_SHELL_PROFILES || "{}");
env.WA_SHELL=(services,store)=>nodeShell(services,profiles,store);
const queue=shopJobs(env);
let running=false;
const tick=setInterval(async()=>{if(running)return;running=true;try{await queue.drain();}catch(e){console.error("Job runner:",e.message);}finally{running=false;}},2000);
tick.unref();
const devMail = process.env.WA_DEV_EMAIL || "";
function requestFrom(req, body) {
  const h = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v && !k.startsWith("oai-authenticated-")) h.set(k, String(v));
  if (devMail) {
    h.set("oai-authenticated-user-id", "local-" + devMail);
    h.set("oai-authenticated-user-email", devMail);
  }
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
    if (req.url.startsWith("/signin-with-chatgpt") || req.url.startsWith("/signout-with-chatgpt")) {
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8"
      });
      res.end("Hosted sign-in is available on the published site. For local development, set WA_DEV_EMAIL and restart. / Gehostete Anmeldung auf der veröffentlichten Site. Lokal WA_DEV_EMAIL setzen und neu starten.");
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
    const result = await workerFetch(requestFrom(req, parts.length ? Buffer.concat(parts) : null), env);
    res.writeHead(result.status, {
      ...Object.fromEntries(result.headers),
      "set-cookie": result.headers.getSetCookie()
    });
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch (e) {
    console.error(e.message);
    res.writeHead(500);
    res.end();
  }
});
if (WebSocketServer) {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 65536
  });
  server.on("upgrade", (req, socket, head) => {
    if (req.url !== "/live") {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(req, socket, head, ws => {
      try {
        const done = localLive(env, requestFrom(req), m => ws.send(JSON.stringify(m)), cb => ws.on("message", m => cb(m.toString())), () => ws.close());
        ws.on("close", done);
      } catch {
        ws.close(1008);
      }
    });
  });
}
server.listen(port, host, () => console.log("Formwerk on http://" + host + ":" + port));
