import definitions from "../shop/elements.json" with {type:"json"};
import operations from "../shop/operations.json" with {type:"json"};
import {languages} from "../framework/i18n.mjs";
import {fail} from "../framework/storage.mjs";

// Resolve only explicitly published targets in the same programs that render the shop.
export function elementInspector(sources, messages) {
  const elements = new Map();
  for (const [id, entry] of Object.entries(definitions).sort(([a],[b]) => a.localeCompare(b,"en"))) {
    const method = entry.workerMethod ?? entry.method;
    const [type, member] = method.split(".");
    const file = sources.find(s => s.program.classes.get(type)?.methods.has(member));
    const range = file?.program.classes.get(type).methods.get(member);
    if (!range || languages.some(lang => typeof messages[entry.key]?.[lang] !== "string"))
      throw Error("Invalid element definition: " + id);
    elements.set(id, {...entry, logic:{id, method, path:file.path, startLine:range.at.line,
      endLine:range.endLine, source:file.lines.slice(range.at.line - 1, range.endLine).join("\n")}});
  }
  return (name, args) => {
    if (!args || typeof args !== "object" || Array.isArray(args) || !languages.includes(args.lang)) fail("form",400);
    if (name === "element.list") {
      if (Object.keys(args).length !== 1) fail("form",400);
      return Array.from(elements, ([id,e]) => ({id, page:e.page, label:messages[e.key][args.lang]}));
    }
    if (name !== "element.inspect" || Object.keys(args).length !== 3 ||
        typeof args.id !== "string" || args.id.length > 80 || !["text","logic"].includes(args.part)) fail("form",400);
    const entry = elements.get(args.id);
    if (!entry) fail("missing",404);
    return args.part === "logic" ? entry.logic : {id:args.id, path:"shop/messages.json", key:entry.key,
      lang:args.lang, value:messages[entry.key][args.lang]};
  };
}

const toolNames = ["element.list","element.inspect"];
export function elementRpc(msg, inspect) {
  const id = msg.id ?? null;
  const reply = (result) => ({jsonrpc:"2.0", id, result});
  const error = (code,message) => ({jsonrpc:"2.0", id, error:{code,message}});
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string" ||
      ("id" in msg && typeof id !== "string" && !Number.isInteger(id))) return error(-32600,"Invalid request");
  if (!("id" in msg)) return null;
  const params = msg.params ?? {};
  if (!params || typeof params !== "object" || Array.isArray(params)) return error(-32602,"Invalid params");
  const versions = ["2026-07-28","2025-11-25","2025-06-18","2025-03-26"];
  const capabilities = {tools:{}};
  switch (msg.method) {
    case "server/discover": return reply({supportedVersions:versions,capabilities,serverInfo:{name:"riegelwerk-inspector",version:"1.0.0"}});
    case "initialize": return reply({protocolVersion:versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities,serverInfo:{name:"riegelwerk-inspector",version:"1.0.0"}});
    case "ping": return reply({});
    case "tools/list": return reply({tools:toolNames.map(name=>({name, description:operations[name].description,
      inputSchema:operations[name].inputSchema, annotations:{readOnlyHint:true,openWorldHint:false}}))});
    case "tools/call": {
      if (!toolNames.includes(params.name)) return error(-32602,"Unknown tool");
      try {
        const value = inspect(params.name, params.arguments);
        return reply({structuredContent:{value}, content:[{type:"text",text:JSON.stringify(value)}], isError:false});
      } catch (e) {
        return reply({content:[{type:"text",text:e.code === "missing" ? "Unknown element" : "Invalid arguments"}], isError:true});
      }
    }
    default: return error(-32601,"Method not found");
  }
}
