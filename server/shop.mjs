import {accountRole, keyState} from "./hosted-passkeys.mjs";
import {claimDemoVoucher, demoQuote, placeDemoOrder} from "./demo-commerce.mjs";
import {addressBookReady, saveAddresses, readAddresses} from "./hosted-addresses.mjs";
import merchantDefault from "../shop/merchant.json" with {type:"json"};
import {languages} from "../framework/i18n.mjs";
import {pageData} from "./page-data.mjs";
import { adminReport } from "./admin-reports.mjs";
import { extensionTools } from "./extensions.mjs";
import { database, files, fail, form, productImagePolicy, uploadImage } from "../framework/storage.mjs";
import { uiCommands } from "../framework/ui.mjs";
import { runtime } from "../framework/language.mjs";
const textField = (min, max) => v => typeof v === "string" && v.trim().length >= min && v.length <= max;
const numberField = (min, max) => v => Number.isSafeInteger(v) && v >= min && v <= max;
const translatedText = textField(1, 1200);
const localeField = value => Boolean(value && typeof value === "object" && !Array.isArray(value) &&
  translatedText(value.de) && translatedText(value.en) &&
  Object.entries(value).every(([lang, entry]) => languages.includes(lang) && translatedText(entry)));
const mediaPath = v => typeof v === "string" && /^\/(?:img\/[a-z]+\.webp|media\/[a-f0-9-]{36}\.(png|jpeg|webp))$/.test(v);
const color = v => /^#[0-9a-f]{6}$/i.test(v);
const formSchemas = {
  cart: {
    id: textField(1, 80),
    qty: numberField(0, 99)
  },
  register: {
    name: textField(2, 100)
  },
  checkout: {
    name: textField(2, 100),
    email: v => typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length < 255,
    street: textField(3, 150),
    city: textField(2, 90),
    postal: textField(2, 12),
    country: v => ["DE", "AT", "NL"].includes(v),
    terms: v => v === true,
    key: v => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v)
  },
  product: {
    id: v => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,59}$/.test(v),
    name: textField(1, 75),
    category: v => ["light", "table", "living", "desk"].includes(v),
    kind: localeField,
    description: localeField,
    material: localeField,
    size: textField(1, 65),
    price: numberField(1, 10000000),
    usdPrice: value => value == null || numberField(1, 10000000)(value),
    rank: numberField(0, 10000),
    active: v => typeof v === "boolean",
    image: mediaPath
  },
  design: {
    brand: textField(1, 28),
    logo: v => v === "" || mediaPath(v),
    accent: color,
    ink: color,
    paper: color,
    surface: color,
    font: v => ["system", "serif", "mono"].includes(v),
    fontSize: numberField(14, 22),
    titleSize: numberField(44, 110),
    radius: numberField(0, 32),
    space: numberField(8, 32),
    padding: numberField(8, 40),
    margin: numberField(12, 86),
    shadow: v => ["none", "soft", "deep"].includes(v),
    header: v => ["sticky", "fixed", "normal"].includes(v),
    footer: v => ["sticky", "fixed", "normal"].includes(v),
    side: v => ["auto", "expanded", "rail", "drawer"].includes(v)
  }
};
export function reapGuestCarts(binding) {
  return binding.prepare("DELETE FROM carts WHERE id IN (SELECT id FROM carts WHERE id GLOB 'g:*' AND touched<=unixepoch()-2592000 ORDER BY touched LIMIT 256)").bind().run();
}
async function guestSource(db, source) {
  const codec = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", codec.encode(await db.read("settings", "guestQuotaSecret")),
    {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, codec.encode(source || "local")));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}
export async function makeShop(env, identity, program, seed, baseDesign, queue) {
  const db = database(env.DB, {
      products: "products",
      settings: "settings",
      profiles: "profiles"
    }),
    f = files(env.BUCKET);
  const [role,keys]=await Promise.all([accountRole(env,identity),keyState(env.DB,identity)]);
  const unlocked = keys.verified || (!keys.count && !(identity.shopSession && role));
  const pendingShopKey = Boolean(identity.shopSession && !unlocked);
  const admin=role && unlocked;
  const owner = identity.id && !pendingShopKey ? "u:" + identity.id : "g:" + identity.guest;
  const S = db.stmt;
  const catalogVersion = await db.read("settings", "initialized");
  if (!catalogVersion) {
    await db.batch([...seed.map(p => ["INSERT OR IGNORE INTO products(id,data) VALUES(?,?)", p.id, JSON.stringify(p)]),
      ["INSERT OR IGNORE INTO settings VALUES('revision','0')"], ["INSERT OR IGNORE INTO settings VALUES('initialized','2')"]]);
  } else if (catalogVersion === true) {
    // Older stores may contain edited or replaced products that share a starter ID.
    // Only fill missing translations and prices on otherwise identical starter records.
    const fields = ["kind","material","description"];
    const paths = fields.flatMap(key => ["fr","it","es"].map(lang => "$." + key + "." + lang)).concat("$.usdPrice");
    const slots = paths.map(path => "'" + path + "',?").join(",");
    const update = "UPDATE products SET data=json_insert(data," + slots + ") WHERE id=? AND NOT EXISTS (" +
      "SELECT 1 FROM json_tree(?) AS expected WHERE expected.type NOT IN ('array','object') " +
      "AND json_extract(products.data,expected.fullkey) IS NOT expected.atom)";
    const upgrades = seed.map(product => {
      const prior = {...product};
      delete prior.usdPrice;
      for (const key of fields) prior[key] = {de:product[key].de,en:product[key].en};
      const values = fields.flatMap(key => ["fr","it","es"].map(lang => product[key][lang])).concat(product.usdPrice);
      return [update, ...values, product.id, JSON.stringify(prior)];
    });
    await db.batch([...upgrades, ["UPDATE settings SET data='2' WHERE id='initialized' AND data='true'"]]);
  }
  // Adopt anonymous shopping data exactly once when hosted sign-in returns.
  if (identity.id && identity.guest && !pendingShopKey) {
    const guest = "g:" + identity.guest;
    if (await S("SELECT id FROM carts WHERE id=? UNION ALL SELECT id FROM orders WHERE customer=? LIMIT 1", guest, guest).first()) {
      await db.batch([["INSERT INTO carts(id,data,version) SELECT ?,data,1 FROM carts WHERE id=? AND touched>unixepoch()-2592000 ON CONFLICT(id) DO UPDATE SET data=(SELECT json_group_object(id,qty) FROM (SELECT key AS id,min(99,sum(value)) AS qty FROM (SELECT key,value FROM json_each(carts.data) UNION ALL SELECT key,value FROM json_each(excluded.data)) GROUP BY key)),version=carts.version+1", owner, guest], ["UPDATE orders SET customer=? WHERE customer=?", owner, guest], ["DELETE FROM carts WHERE id=?", guest]]);
    }
  }
  async function cartRecord() {
    const r = await S("SELECT data,version FROM carts WHERE id=? AND (id NOT GLOB 'g:*' OR touched>unixepoch()-2592000)", owner).first();
    return r ? {
      items: JSON.parse(r.data),
      version: r.version
    } : {
      items: {},
      version: 0
    };
  }
  async function products() {
    return (await db.list("products")).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  }
  let snapshot;
  async function cartLines() {
    const revision = await db.read("settings", "revision");
    const cart = await cartRecord();
    const rows = await S("SELECT id,data FROM products WHERE id IN (SELECT key FROM json_each(?))", JSON.stringify(cart.items)).all();
    const catalog = new Map(rows.results.map(row => [row.id, JSON.parse(row.data)]));
    snapshot = {
      revision,
      version: cart.version
    };
    return Object.entries(cart.items).map(([id, qty]) => {
      const p = catalog.get(id);
      if (!p?.active) fail("cartChanged", 409);
      return {
        id,
        name: p.name,
        kind: p.kind,
        price: p.price,
        qty,
        image: p.image
      };
    });
  }
  const shop = {
    count: cart => Object.values(cart).reduce((sum, q) => sum + q, 0),
    async state() {
      const [catalog, cart, design, profile, orders, revision] = await Promise.all([products(), cartRecord(), db.read("settings", "design"), identity.id ? db.read("profiles", owner) : null, S("SELECT id,data,status,created FROM orders WHERE customer=? ORDER BY created DESC LIMIT 50", owner).all(), db.read("settings", "revision")]);
      return {
        products: catalog.filter(x => x.active),
        cart: cart.items,
        design: design || baseDesign,
        profile,
        identity: {
          signed: !!identity.id,
          email: identity.email || "",
          admin
        },
        orders: orders.results.map(x => ({
          ...JSON.parse(x.data),
          id: x.id,
          status: x.status,
          created: x.created
        })),
        revision
      };
    },
    async register(input) {
      if (!identity.id) fail("login", 401);
      return db.save("profiles", owner, {
        name: input.name.trim(),
        ...(identity.shopSession ? {} : {email:identity.email})
      });
    },
    async cart(input) {
      const p = await db.read("products", input.id);
      if (input.qty && (!p || !p.active)) fail("unavailable", 409);
      const op = input.qty ? "json_set(carts.data,?,?)" : "json_remove(carts.data,?)";
      const path = '$."' + input.id.replace(/[^a-z0-9-]/g, "") + '"';
      const first = input.qty ? {
        [input.id]: input.qty
      } : {};
      const args = [owner, JSON.stringify(first), path, ...(input.qty ? [input.qty] : [])];
      if (!identity.id || pendingShopKey) {
        const source = await guestSource(db, identity.source);
        // Reap the caller's expired row before applying any update. Admission
        // and mutation share a transaction, including duplicate concurrent calls.
        const statements = [
          ["DELETE FROM carts WHERE id=? AND touched<=unixepoch()-2592000", owner],
          ["DELETE FROM carts WHERE id IN (SELECT id FROM carts WHERE id GLOB 'g:*' AND touched<=unixepoch()-2592000 ORDER BY touched LIMIT 32)"]
        ];
        if (input.qty) {
          statements.push([
            "INSERT INTO carts(id,data,version,touched,source) SELECT ?,?,1,unixepoch(),? WHERE EXISTS(SELECT 1 FROM carts WHERE id=?) OR ((SELECT count(*) FROM carts WHERE id GLOB 'g:*')<10000 AND (SELECT count(*) FROM carts WHERE source=?)<128) ON CONFLICT(id) DO UPDATE SET data=" + op + ",version=carts.version+1,touched=unixepoch()",
            owner, JSON.stringify(first), source, owner, source, path, input.qty
          ]);
        } else {
          statements.push(["UPDATE carts SET data=" + op + ",version=version+1,touched=unixepoch() WHERE id=?", path, owner],
            ["DELETE FROM carts WHERE id=? AND data='{}'", owner]);
        }
        const changes = await db.batch(statements);
        if (input.qty && !changes.at(-1).meta.changes) fail("busy", 429);
      } else {
        await S("INSERT INTO carts(id,data,version) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET data=" + op + ",version=carts.version+1", ...args).run();
      }
      return (await cartRecord()).items;
    },
    demoVoucher: input => claimDemoVoucher(env.DB,identity.id,input),
    quote: input => demoQuote(env.DB,identity.id,owner,input),
    demoOrder: input => placeDemoOrder(env.DB,identity.id,owner,input),
    addresses: input => saveAddresses(env,identity.id,input),
    lines: cartLines,
    async order(input, lines, total) {
      const previous = await S("SELECT id FROM orders WHERE customer=? AND request_key=?", owner, input.key).first();
      if (previous) return {
        id: previous.id
      };
      if (!lines.length) fail("emptyCart", 409);
      const id = "RGL-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
        created = new Date().toISOString();
      const record = {
        name: input.name.trim(),
        email: input.email.trim(),
        street: input.street.trim(),
        city: input.city.trim(),
        postal: input.postal.trim(),
        country: input.country,
        items: lines,
        total,
        mode: "demo"
      };
      const results = await db.batch([["INSERT OR IGNORE INTO orders(id,customer,request_key,data,status,created) SELECT ?,?,?,?,'new',? WHERE EXISTS(SELECT 1 FROM carts WHERE id=? AND version=?) AND EXISTS(SELECT 1 FROM settings WHERE id='revision' AND data=?)", id, owner, input.key, JSON.stringify(record), created, owner, snapshot.version, JSON.stringify(snapshot.revision)], ["UPDATE carts SET data='{}',version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND customer=?)", owner, snapshot.version, id, owner]]);
      if (!results[0].meta.changes) {
        const found = await S("SELECT id FROM orders WHERE customer=? AND request_key=?", owner, input.key).first();
        if (found) return {
          id: found.id
        };
        fail("cartChanged", 409);
      }
      return {
        id
      };
    },
    ...Object.fromEntries(["dashboard","customers","orderDetail","customerDetail"].map(name =>
      [name, args => { checkAdmin(); return adminReport(env.DB, name, args); }])),
    async adminProducts(args = {}) {
      checkAdmin();
      const page = args.page ?? 1, q = args.q ?? "";
      if (!Number.isInteger(page) || page < 1 || page > 1_000_000 || typeof q !== "string" ||
          new TextEncoder().encode(q).length > 120) fail("form", 400);
      const where = " FROM products WHERE (?1='' OR instr(lower(id),lower(?1))>0 OR instr(lower(json_extract(data,'$.name')),lower(?1))>0)";
      const sql = "SELECT (SELECT count(*)" + where + ") AS n, (SELECT json_group_array(json(data)) FROM (SELECT data" +
        where + " ORDER BY json_extract(data,'$.rank'),json_extract(data,'$.name'),id LIMIT 20 OFFSET ?2)) AS items";
      const r = await S(sql,q.trim(),(page-1)*20).first();
      return {page,pageSize:20,count:r.n,rows:JSON.parse(r.items)};
    },
    async manage() {
      const rows = await S("SELECT id,data,created,status FROM orders ORDER BY created DESC LIMIT 200").all();
      return {
        products: await products(),
        orders: rows.results.map(x => ({
          ...JSON.parse(x.data),
          id: x.id,
          created: x.created,
          status: x.status
        }))
      };
    },
    async product(input) {
      await saveBroadcast("products", input.id, input);
      return true;
    },
    async design(input) {
      await saveBroadcast("settings", "design", input);
      return true;
    },
    async status(input) {
      const r = await S("UPDATE orders SET status=? WHERE id=?", input.status, input.id).run();
      if (!r.meta.changes) fail("missing", 404);
      return true;
    }
  };
  async function saveBroadcast(table, id, obj) {
    await db.batch([["INSERT INTO " + table + "(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data", id, JSON.stringify(obj)], ["UPDATE settings SET data=? WHERE id='revision'", JSON.stringify(crypto.randomUUID())]]);
  }
  const checkAdmin = () => {
    if (!admin) fail("adminOnly", 403);
    return true;
  };
  const commands = [];
  const vm = runtime(program, {
    db,
    file: f,
    ...extensionTools(env,f),
    job: queue ? {enqueue:queue.enqueue,status:queue.get} : {},
    ui: uiCommands(commands),
    form: {
      check: (name, input) => form(formSchemas[name], input),
      fail: code => fail(code)
    },
    auth: {
      customer() { if (!identity.id) fail("login", 401); if(!unlocked)fail("passkeyPending",403);return true; },
      admin: checkAdmin
    },
    upload: {
      save: file => uploadImage(file, f, productImagePolicy(env.RGL_IMAGE_NORMALIZATION))
    },
    shop
  });
  const store = await vm.object("Store", []);
  return {
    admin, role, keys, unlocked,
    commands,
    page: async (route,query,messages) => {
      const result=await pageData(env.DB,{identity,admin,baseDesign,messages,route,query,privateAllowed:unlocked});
      result.state.commerce={...merchantDefault,mode:"preview",checkoutEnabled:false,demoCheckout:true,addressBook:addressBookReady(env)};
      if (identity.id && unlocked && ["account","addresses","checkout"].includes(route.name)) {
        const addresses = await readAddresses(env,identity.id);
        if (addresses) result.state.profile = {...result.state.profile,...addresses};
      }
      return result;
    },
    productForWatch: id => db.read("products", id),
    call: (name,args=[]) => {
      if(!unlocked && !["products","basket","cart","add"].includes(name))fail("passkeyPending",403);
      return vm.invoke(store,name,args);
    },
    revision: () => db.read("settings", "revision")
  };
}
