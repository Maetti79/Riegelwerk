// Trusted application source is compiled once. Expressions never enter JavaScript eval.
const safeName = /^[A-Za-z_][A-Za-z_0-9]*$/;
const forbidden = new Set(["__proto__", "prototype", "constructor"]);
const binaryRank = {
  or: 1,
  and: 2,
  "==": 3,
  "!=": 3,
  "<": 4,
  "<=": 4,
  ">": 4,
  ">=": 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6
};
function expression(source) {
  const tokens = [];
  const lexer = /\s*(?:"(?:\\.|[^"\\])*"|\d+(?:\.\d+)?|[A-Za-z_]\w*|==|!=|<=|>=|[\[\]()+*/.<>,!-])/gy;
  let pos = 0;
  while (pos < source.length) {
    lexer.lastIndex = pos;
    const match = lexer.exec(source);
    if (!match) throw Error("Invalid expression: " + source.slice(pos));
    tokens.push(match[0].trim());
    pos = lexer.lastIndex;
  }
  let i = 0;
  function expect(t) {
    if (tokens[i++] !== t) throw Error("Expected " + t);
  }
  function args() {
    expect("(");
    const out = [];
    if (tokens[i] !== ")") {
      do {
        out.push(parse(0));
        if (tokens[i] !== ",") break;
        i++;
      } while (true);
    }
    expect(")");
    return out;
  }
  function parse(min) {
    let t = tokens[i++],
      node;
    if (t === "[") {
      const items = [];
      if (tokens[i] !== "]") {
        do {
          items.push(parse(0));
          if (tokens[i] !== ",") break;
          i++;
        } while (true);
      }
      expect("]");
      node = {
        op: "list",
        items
      };
    } else if (t === "(") {
      node = parse(0);
      expect(")");
    } else if (t === "not" || t === "-" || t === "!") node = {
      op: "unary",
      t,
      expr: parse(7)
    };else if (t === "new") {
      const type = tokens[i++];
      node = {
        op: "new",
        type,
        args: args()
      };
    } else if (t && (/^["\d]/.test(t) || ["true", "false", "null"].includes(t))) node = {
      op: "value",
      value: JSON.parse(t)
    };else if (t && safeName.test(t) && !forbidden.has(t)) node = {
      op: "name",
      name: t
    };else throw Error("Expected value");
    while (tokens[i] === ".") {
      i++;
      const key = tokens[i++];
      if (!key || !safeName.test(key) || forbidden.has(key)) throw Error("Invalid member");
      node = tokens[i] === "(" ? {
        op: "call",
        base: node,
        key,
        args: args()
      } : {
        op: "member",
        base: node,
        key
      };
    }
    while ((binaryRank[tokens[i]] || 0) > min) {
      t = tokens[i++];
      node = {
        op: "binary",
        t,
        left: node,
        right: parse(binaryRank[t])
      };
    }
    return node;
  }
  const ast = parse(0);
  if (i !== tokens.length) throw Error("Unexpected expression token");
  return ast;
}
const signature = /^method (\w+)\(([^)]*)\)$/;
function params(s) {
  const a = s.trim() ? s.split(",").map(x => x.trim()) : [];
  if (new Set(a).size !== a.length || a.some(x => !safeName.test(x) || forbidden.has(x) || x === "self")) throw Error("Invalid parameter");
  return a;
}
export function compile(source) {
  const lines = source.split(/\r?\n/).map(x => x.trim()).filter(x => x && !x.startsWith("#"));
  const classes = new Map(),
    contracts = new Map();
  let i = 0;
  function takeEnd() {
    if (lines[i++] !== "end") throw Error("Missing end near line " + i);
  }
  function block() {
    const out = [];
    while (i < lines.length && !/^(end|else|case(?: |$)|default)$/.test(lines[i]) && !lines[i].startsWith("case ")) {
      const line = lines[i++];
      let m;
      if (m = /^if (.+) then$/.exec(line)) {
        const test = expression(m[1]),
          yes = block(),
          no = lines[i] === "else" ? (i++, block()) : [];
        takeEnd();
        out.push({
          op: "if",
          test,
          yes,
          no
        });
      } else if (m = /^for each (\w+) in (.+)$/.exec(line)) {
        const seq = expression(m[2]),
          body = block();
        takeEnd();
        out.push({
          op: "each",
          name: m[1],
          seq,
          body
        });
      } else if (m = /^while (.+)$/.exec(line)) {
        const test = expression(m[1]),
          body = block();
        takeEnd();
        out.push({
          op: "while",
          test,
          body
        });
      } else if (m = /^switch (.+)$/.exec(line)) {
        const test = expression(m[1]),
          cases = [];
        let fallback = [];
        while (lines[i]?.startsWith("case ")) {
          const match = expression(lines[i++].slice(5));
          cases.push({
            match,
            body: block()
          });
        }
        if (lines[i] === "default") {
          i++;
          fallback = block();
        }
        takeEnd();
        out.push({
          op: "switch",
          test,
          cases,
          fallback
        });
      } else if (m = /^(?:let|set) (\w+|self\.\w+) = (.+)$/.exec(line)) {
        out.push({
          op: "assign",
          name: m[1],
          expr: expression(m[2])
        });
      } else if (line === "return" || line.startsWith("return ")) out.push({
        op: "return",
        expr: expression(line.slice(7) || "null")
      });else out.push({
        op: "eval",
        expr: expression(line)
      });
    }
    return out;
  }
  while (i < lines.length) {
    const head = /^(class|interface) (\w+)(?: implements (\w+(?:,\s*\w+)*))?$/.exec(lines[i++]);
    if (!head) throw Error("Expected class or interface at " + i);
    const [, kind, name, list] = head,
      methods = new Map();
    if (classes.has(name) || contracts.has(name)) throw Error("Duplicate type " + name);
    while (i < lines.length && lines[i] !== "end") {
      const m = signature.exec(lines[i++]);
      if (!m || methods.has(m[1])) throw Error("Invalid or duplicate method on " + name);
      const keys = params(m[2]),
        body = kind === "class" ? block() : [];
      if (kind === "class") takeEnd();
      methods.set(m[1], {
        keys,
        body
      });
    }
    takeEnd();
    (kind === "class" ? classes : contracts).set(name, {
      methods,
      implements: (list || "").split(/,\s*/).filter(Boolean)
    });
  }
  for (const [name, type] of classes) for (const iface of type.implements) {
    const contract = contracts.get(iface);
    if (!contract) throw Error("Unknown interface " + iface);
    for (const [method, spec] of contract.methods) if (type.methods.get(method)?.keys.length !== spec.keys.length) throw Error(name + " must implement " + method);
  }
  return {
    classes,
    contracts
  };
}
export function runtime(program, capabilities = {}, limit = 10000) {
  let steps = 0;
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
      return n.t === "-" ? -v : !v;
    }
    if (n.op === "member") {
      const v = await value(n.base, scope);
      const record = owned.has(v) ? v.fields : v;
      return record && Object.hasOwn(record, n.key) ? record[n.key] : null;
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
        return a === b;
      case "!=":
        return a !== b;
      case "<":
        return a < b;
      case ">":
        return a > b;
      case "<=":
        return a <= b;
      case ">=":
        return a >= b;
      case "+":
        return a + b;
      case "-":
        return a - b;
      case "*":
        return a * b;
      case "/":
        return a / b;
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
        for (const c of n.cases) if ((await value(c.match, s)) === v) {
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
