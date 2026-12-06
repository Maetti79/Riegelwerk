import { SaxesParser } from "saxes";
export const jsonTools = Object.freeze({
  parse: text => JSON.parse(text),
  stringify: (value, pretty = false) => JSON.stringify(value, null, pretty ? 2 : 0)
});
export async function readBytes(body, limit = 8 * 1024 * 1024) {
  if (body == null) return new Uint8Array();
  if (body instanceof Uint8Array || body instanceof ArrayBuffer) {
    if (body.byteLength > limit) throw Error("Input exceeds the size limit");
    return new Uint8Array(body);
  }
  const reader = body.getReader();
  const parts = [];
  let size = 0;
  try {
    while (true) {
      const {
        done,
        value
      } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw Error("Input exceeds the size limit");
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
export function endpoint(services, name, path = "", method = "GET") {
  if (!Object.hasOwn(services, name)) throw Error("Unknown API service");
  const config = services[name];
  const base = new URL(config.base);
  const local = ["127.0.0.1", "[::1]", "localhost"].includes(base.hostname);
  if (!(base.protocol === "https:" || base.protocol === "http:" && local) || base.username || base.password || base.search || base.hash) throw Error("Invalid API base URL");
  if (!(config.methods || ["GET"]).includes(method)) throw Error("HTTP method is not enabled");
  if (typeof path !== "string" || path.length > 4096 || /^[a-z][a-z0-9+.-]*:|^\/\/|[\\#\r\n]/i.test(path)) throw Error("Expected a relative API path");
  const relative = path.replace(/^\//, "");
  const rawPath = relative.split("?")[0];
  const decoded = decodeURIComponent(rawPath);
  if (/[\\%]/.test(decoded) || /(^|\/)\.{1,2}(\/|$)/.test(decoded) || /%2f/i.test(rawPath)) throw Error("Invalid API path");
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const url = new URL(relative, base);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw Error("URL outside configured service");
  return {
    url: url.href,
    headers: new Headers(config.headers || {})
  };
}
const soapNamespaces = {
  "1.1": "http://schemas.xmlsoap.org/soap/envelope/",
  "1.2": "http://www.w3.org/2003/05/soap-envelope"
};
function escapeXML(v) {
  return String(v ?? "").replace(/[<>&"']/g, c => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    '"': "&quot;",
    "'": "&apos;"
  })[c]);
}
function xmlName(name) {
  if (!/^[A-Za-z_][\w.-]*$/.test(name)) throw Error("Invalid XML name");
  return name;
}
function xmlFields(record, depth = 0) {
  if (depth > 32) throw Error("SOAP request is too deep");
  if (record == null || typeof record !== "object") return escapeXML(record);
  return Object.entries(record).map(([key, value]) => {
    const tag = xmlName(key);
    return (Array.isArray(value) ? value : [value]).map(item => "<m:" + tag + ">" + xmlFields(item, depth + 1) + "</m:" + tag + ">").join("");
  }).join("");
}
function soapResponse(xml, ns) {
  const parser = new SaxesParser({
      xmlns: true
    }),
    stack = [];
  let envelope = false,
    body = false,
    fault = false,
    nodes = 0;
  parser.on("doctype", () => {
    throw Error("SOAP DTD is unsupported");
  });
  parser.on("opentag", tag => {
    if (++nodes > 50000 || stack.length > 64) throw Error("SOAP response is too complex");
    if (!stack.length) envelope = tag.uri === ns && tag.local === "Envelope";
    if (stack.length === 1 && envelope && tag.uri === ns && tag.local === "Body") body = true;
    if (stack.length === 2 && stack[1].uri === ns && stack[1].local === "Body" && tag.uri === ns && tag.local === "Fault") fault = true;
    stack.push(tag);
  });
  parser.on("closetag", () => stack.pop());
  parser.write(xml).close();
  if (!envelope || !body) throw Error("Invalid SOAP envelope");
  if (fault) throw Error("SOAP Fault");
  return xml;
}
export function externalServices(services = {}, fetcher = fetch) {
  async function send(service, path, method, data, extra = {}) {
    const target = endpoint(services, service, path, method);
    for (const [k, v] of Object.entries(extra)) target.headers.set(k, v);
    if (data != null && new TextEncoder().encode(data).length > 2 * 1024 * 1024) throw Error("Request too large");
    const response = await fetcher(target.url, {
      method,
      headers: target.headers,
      body: data,
      redirect: "manual",
      signal: AbortSignal.timeout(15000)
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw Error("API redirect refused");
    }
    const bytes = await readBytes(response.body);
    return {
      status: response.status,
      ok: response.ok,
      type: response.headers.get("content-type") || "",
      bytes
    };
  }
  async function request(service, path, method = "GET", body = null) {
    method = String(method).toUpperCase();
    const data = body == null ? undefined : JSON.stringify(body);
    const r = await send(service, path, method, data, data === undefined ? {} : {
      "Content-Type": "application/json"
    });
    return {
      status: r.status,
      ok: r.ok,
      type: r.type,
      text: new TextDecoder().decode(r.bytes)
    };
  }
  async function requestJSON(service, path, method, body) {
    const r = await request(service, path, method, body);
    if (!r.ok) throw Error("API returned HTTP " + r.status);
    return r.text ? JSON.parse(r.text) : null;
  }
  return {
    api: {
      request,
      get: (s, p) => requestJSON(s, p, "GET"),
      post: (s, p, b) => requestJSON(s, p, "POST", b)
    },
    soap: {
      async call(service, path, namespace, operation, fields = {}, action = namespace + "/" + operation, version = "1.1") {
        const ns = soapNamespaces[version];
        if (!Object.hasOwn(soapNamespaces, version) || !namespace || /["\r\n]/.test(action)) throw Error("Invalid SOAP options");
        const tag = xmlName(operation);
        const xml = '<s:Envelope xmlns:s="' + ns + '" xmlns:m="' + escapeXML(namespace) + '"><s:Body><m:' + tag + '>' + xmlFields(fields) + '</m:' + tag + '></s:Body></s:Envelope>';
        const headers = version === "1.1" ? {
          "Content-Type": "text/xml; charset=utf-8",
          SOAPAction: '"' + action + '"'
        } : {
          "Content-Type": 'application/soap+xml; charset=utf-8; action="' + action + '"'
        };
        const r = await send(service, path, "POST", xml, headers);
        const responseXML = soapResponse(new TextDecoder().decode(r.bytes), ns);
        if (!r.ok) throw Error("SOAP returned HTTP " + r.status);
        return responseXML;
      }
    },
    async download(service, path) {
      const r = await send(service, path, "GET");
      if (!r.ok) throw Error("Download returned HTTP " + r.status);
      return r;
    }
  };
}
