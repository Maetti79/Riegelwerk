export {compile} from "./parser.mjs";
const forbidden = new Set(["__proto__", "prototype", "constructor"]);
export function runtime(program, capabilities = {}, limit = 10000) {
  let steps = 0;
  const utf8=new TextEncoder();
  function equal(a,b) {
    if(a===b)return true;
    if(!a || !b || typeof a!=="object" || typeof b!=="object" || owned.has(a) || owned.has(b) || Array.isArray(a)!==Array.isArray(b))return false;
    const keys=Object.keys(a);return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
  }
  function number(v){if(typeof v!=="number" || !Number.isFinite(v))throw Error("Expected numeric operands");return v;}
  function finite(v){if(!Number.isFinite(v))throw Error("Non-finite result");return v;}
  const owned = new WeakSet(),
    capSet = new Set(Object.values(capabilities));
  function step() {
    if (++steps > limit) throw Error("Execution budget exceeded");
  }
  async function object(type, args) {
    if (!program.classes.has(type)) throw Error("Unknown class " + type);
    const obj = {
      type,
      fields: Object.create(null)
    };
    owned.add(obj);
    if (program.classes.get(type).methods.has("init")) await invoke(obj, "init", args);else if (args.length) throw Error("Unexpected constructor arguments");
    return obj;
  }
  async function value(n, scope) {
    step();
    if (n.op === "value") return n.value;
    if (n.op === "list") {
      const items = [];
      for (const entry of n.items) items.push(await value(entry, scope));
      return items;
    }
    if (n.op === "name") {
      if (!Object.hasOwn(scope, n.name)) throw Error("Unknown name " + n.name);
      return scope[n.name];
    }
    if (n.op === "unary") {
      const v = await value(n.expr, scope);
      return n.t === "-" ? -number(v) : !v;
    }
    if (n.op === "member") {
      const v = await value(n.base, scope);
      if(typeof v==="string" && n.key==="length")return utf8.encode(v).length;
      const record = owned.has(v) ? v.fields : v;
      return record != null && Object.hasOwn(record, n.key) ? record[n.key] : null;
    }
    if (n.op === "new" || n.op === "call") {
      const a = [];
      for (const arg of n.args) a.push(await value(arg, scope));
      if (n.op === "new") return object(n.type, a);
      const b = await value(n.base, scope);
      if (owned.has(b)) return invoke(b, n.key, a);
      if (!capSet.has(b) || !Object.hasOwn(b, n.key) || typeof b[n.key] !== "function") throw Error("Unknown operation " + n.key);
      return b[n.key](...a);
    }
    const a = await value(n.left, scope);
    if (n.t === "and" && !a) return false;
    if (n.t === "or" && a) return true;
    const b = await value(n.right, scope);
    switch (n.t) {
      case "and":
      case "or":
        return Boolean(b);
      case "==":
        return equal(a,b);
      case "!=":
        return !equal(a,b);
      case "<":
        return a < b;
      case ">":
        return a > b;
      case "<=":
        return a <= b;
      case ">=":
        return a >= b;
      case "+":
        if(typeof a==="string" || typeof b==="string")return [a,b].map(x=>typeof x==="string"?x:JSON.stringify(x)).join("");
        return finite(number(a)+number(b));
      case "-":
        return finite(number(a)-number(b));
      case "*":
        return finite(number(a)*number(b));
      case "/":
        return finite(number(a)/number(b));
    }
  }
  async function run(body, s) {
    for (const n of body) {
      step();
      let result;
      if (n.op === "return") return {
        value: await value(n.expr, s)
      };
      if (n.op === "assign") {
        const field = n.name.split(".").pop();
        if (forbidden.has(field)) throw Error("Reserved name");
        const target = n.name.startsWith("self.") ? s.self.fields : s;
        target[field] = await value(n.expr, s);
      } else if (n.op === "eval") await value(n.expr, s);else if (n.op === "if") result = await run((await value(n.test, s)) ? n.yes : n.no, s);else if (n.op === "switch") {
        const v = await value(n.test, s);
        let body = n.fallback;
        for (const c of n.cases) if (equal(await value(c.match, s), v)) {
          body = c.body;
          break;
        }
        result = await run(body, s);
      } else if (n.op === "each") {
        const seq = await value(n.seq, s);
        if (!Array.isArray(seq)) throw Error("Expected list");
        for (const item of seq) {
          step();
          s[n.name] = item;
          result = await run(n.body, s);
          if (result) break;
        }
      } else if (n.op === "while") {
        while (await value(n.test, s)) {
          step();
          result = await run(n.body, s);
          if (result) break;
        }
      }
      if (result) return result;
    }
  }
  async function invoke(o, name, args = []) {
    step();
    const method = program.classes.get(o.type)?.methods.get(name);
    if (!method || method.keys.length !== args.length) throw Error("Method signature mismatch: " + name);
    const scope = Object.assign(Object.create(null), capabilities, {
      self: o
    });
    method.keys.forEach((v, i) => scope[v] = args[i]);
    return (await run(method.body, scope))?.value ?? null;
  }
  return {
    object,
    invoke
  };
}
