import { upgradeLive } from "./entry.mjs";

// Only the Worker can reach this binding. Both request paths are internal.
export class LiveHub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.peers = new Set();
  }
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/revision" && request.method === "POST") {
      const revision = await request.json();
      await Promise.all([...this.peers].map(send => send({revision})));
      return new Response(null, {status: 204});
    }
    if (path === "/connect" && request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const who = JSON.parse(decodeURIComponent(request.headers.get("rgl-session")));
      return upgradeLive(this.env, who, this.state, this.peers);
    }
    return new Response(null, {status: 404});
  }
}
