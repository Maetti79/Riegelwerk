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

function requestOrigin(incoming) {
  const port = server.address().port;
  const host = incoming.headers.host === "127.0.0.1:" + port ? "127.0.0.1" : "localhost";
  return "https://" + host + ":" + port;
}

const server = createServer({
  key:readFileSync(join(directory,"key.pem")), cert:readFileSync(join(directory,"cert.pem"))
}, async (incoming, outgoing) => {
  try {
    const origin = "https://localhost:" + server.address().port;
    if (incoming.url === "/preview-frame") {
      outgoing.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
      outgoing.end('<!doctype html><iframe src="' + origin + '/de/konto?next=checkout"></iframe>');
      return;
    }
    const chunks = [];
    for await (const chunk of incoming) chunks.push(chunk);
    const request = new Request(requestOrigin(incoming) + incoming.url, {
      method:incoming.method, headers:incoming.headers,
      ...(chunks.length ? {body:Buffer.concat(chunks)} : {})
    });
    const principal = identities.get(incoming.headers["x-fixture-account"]);
    const result = await serveRequest(request,env,undefined,principal,{origin,index:false,offers:false,chatgptAuth:true});
    outgoing.writeHead(result.status,{...Object.fromEntries(result.headers),"set-cookie":result.headers.getSetCookie()});
    outgoing.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error(error.message);
    outgoing.writeHead(500).end();
  }
});

const sockets = new WebSocketServer({server,path:"/live",maxPayload:65536});
sockets.on("connection",(ws, incoming) => {
  const request = new Request(requestOrigin(incoming) + "/live",{headers:incoming.headers});
  const principal = identities.get(incoming.headers["x-fixture-account"]);
  const cleanup = localLive(env,request,message => ws.send(JSON.stringify(message)),
    callback => ws.on("message",bytes => callback(bytes.toString())),() => ws.close(),principal);
  ws.on("close",cleanup);
});

server.listen(0,"127.0.0.1",() => console.log("https://localhost:" + server.address().port));
