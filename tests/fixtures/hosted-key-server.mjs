// Loopback HTTPS fixture with two synthetic, already authenticated identities.
import {createServer} from "node:https";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {WebSocketServer} from "ws";
import {localStorage} from "../../scripts/local-store.mjs";
import {localLive,serveRequest} from "../../server/entry.mjs";

const [directory] = process.argv.slice(2);
const storage = localStorage(directory);
const admin = {id:"fixture-owner",email:"owner@example.test"};
const customer = {id:"fixture-customer",email:"customer@example.test"};
const identities = new Map([["owner",admin],["customer",customer]]);
const env = {...storage,SHOP_ADMIN_EMAIL:admin.email};

const server = createServer({
  key:readFileSync(join(directory,"key.pem")), cert:readFileSync(join(directory,"cert.pem"))
}, async (incoming, outgoing) => {
  try {
    const origin = "https://localhost:" + server.address().port;
    const chunks = [];
    for await (const chunk of incoming) chunks.push(chunk);
    const request = new Request(origin + incoming.url, {
      method:incoming.method, headers:incoming.headers,
      ...(chunks.length ? {body:Buffer.concat(chunks)} : {})
    });
    const principal = identities.get(incoming.headers["x-fixture-account"]);
    const result = await serveRequest(request,env,undefined,principal,{origin,index:false,offers:false});
    outgoing.writeHead(result.status,{...Object.fromEntries(result.headers),"set-cookie":result.headers.getSetCookie()});
    outgoing.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error(error.message);
    outgoing.writeHead(500).end();
  }
});

const sockets = new WebSocketServer({server,path:"/live",maxPayload:65536});
sockets.on("connection",(ws, incoming) => {
  const origin = "https://localhost:" + server.address().port;
  const request = new Request(origin + "/live",{headers:incoming.headers});
  const principal = identities.get(incoming.headers["x-fixture-account"]);
  const cleanup = localLive(env,request,message => ws.send(JSON.stringify(message)),
    callback => ws.on("message",bytes => callback(bytes.toString())),() => ws.close(),principal);
  ws.on("close",cleanup);
});

server.listen(0,"127.0.0.1",() => console.log("https://localhost:" + server.address().port));
