const categories = ["light","table","living","desk"];
const active = "json_extract(data,'$.active')=1";
const rank = "json_extract(data,'$.rank'),json_extract(data,'$.name'),id";
const contactPages = new Set(["account","login","register","checkout"]);

// Row projections, sort clauses and JSON paths are chosen by the application.
// Values received from the URL are always SQLite parameters.
function card(lang) {
  return `json_object('id',id,'name',json_extract(data,'$.name'),'image',json_extract(data,'$.image'),
    'category',json_extract(data,'$.category'),'price',json_extract(data,'$.price'),'active',json('true'),
    'kind',json_object('${lang}',json_extract(data,'$.kind.${lang}')),
    'material',json_object('${lang}',json_extract(data,'$.material.${lang}')))`;
}

function cardList(selection, lang) {
  return `(SELECT json_group_array(${card(lang)}) FROM (${selection}))`;
}

// D1's SQLite lower() is ASCII-only. Cover the German upper-case letters used
// in the shop as well. INSTR keeps %, _ and quotation marks literal in searches.
function folded(expr) {
  return `replace(replace(replace(replace(lower(${expr}), 'Ä','ä'), 'Ö','ö'), 'Ü','ü'), 'ẞ','ß')`;
}

function pageNumber(value) {
  const num = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(num) && num > 0 && num <= 2147483647 ? num : 1;
}

function listing(plan, route, query, lang, messages) {
  const category = route.name === "category" ? route.params.id : query.category;
  const clauses = [active];
  if (categories.includes(category)) {
    clauses.push("json_extract(data,'$.category')=?");
    plan.args.push(category);
  }
  const q = (query.q || "").trim().toLocaleLowerCase(lang);
  if (q) {
    const matches = ["name","kind."+lang,"material."+lang].map(key => {
      plan.args.push(q);
      return `instr(${folded(`json_extract(data,'$.${key}')`)},?)>0`;
    });
    const translated = categories.filter(key => messages[key][lang].toLocaleLowerCase(lang).includes(q));
    if (translated.length) {
      matches.push(`json_extract(data,'$.category') IN (${translated.map(()=>"?").join(",")})`);
      plan.args.push(...translated);
    }
    clauses.push("(" + matches.join(" OR ") + ")");
  }
  const price = "json_extract(data,'$.price')";
  const sort = query.sort === "low" ? price + " ASC," : query.sort === "high" ? price + " DESC," :
    query.sort === "nameSort" ? folded("json_extract(data,'$.name')") + "," : "";
  const home = route.name === "home", size = home ? 6 : 24;
  plan.ctes.push(`matched AS (SELECT id,data FROM products WHERE ${clauses.join(" AND ")}),
    counts AS (SELECT count(*) AS total FROM matched),
    pages AS (SELECT total,max(1,(total+${size}-1)/${size}) AS pages FROM counts),
    bounds AS (SELECT total,pages,min(pages,?) AS page FROM pages)`);
  plan.args.push(home ? 1 : pageNumber(query.page));
  plan.products = cardList(`SELECT id,data FROM matched ORDER BY ${sort}${rank}
    LIMIT ${size} OFFSET (SELECT (page-1)*${size} FROM bounds)`,lang);
  plan.listing = `(SELECT json_object('total',total,'pages',pages,'page',page,'pageSize',${size}) FROM bounds)`;
}

function productRows(plan, route, query, lang, messages) {
  const name = route.name;
  if (name === "category" && !categories.includes(route.params.id)) return;
  if (["home","catalog","category","search"].includes(name)) {
    listing(plan,route,query,lang,messages);
  } else if (name === "product") {
    plan.ctes.push(`selected AS (SELECT id,data FROM products WHERE id=? AND ${active})`);
    plan.args.push(route.params.id);
    plan.selected = "(SELECT data FROM selected)";
    plan.products = cardList(`SELECT id,data FROM products WHERE ${active}
      AND id != (SELECT id FROM selected) ORDER BY ${rank} LIMIT 3`, lang);
  } else if (name === "cart" || name === "checkout") {
    plan.products = cardList(`SELECT id,data FROM products WHERE id IN
      (SELECT key FROM json_each((SELECT data FROM cart))) AND ${active} ORDER BY ${rank}`, lang);
  } else if (name === "categories") {
    plan.categoryStats = `(SELECT json_group_object(category,json_object('count',n,'image',image)) FROM (
      SELECT category,count(*) AS n,max(CASE WHEN pos=1 THEN image END) AS image FROM (
        SELECT json_extract(data,'$.category') AS category,json_extract(data,'$.image') AS image,
          row_number() OVER (PARTITION BY json_extract(data,'$.category') ORDER BY ${rank}) AS pos
        FROM products WHERE ${active}
      ) GROUP BY category))`;
  } else if (name === "developers") {
    plan.products = cardList(`SELECT id,data FROM products WHERE ${active} ORDER BY ${rank} LIMIT 1`, lang);
  }
}

function orderRows(plan, route, signed) {
  if (!signed) return;
  if (route.name === "receipt") {
    plan.ctes.push(`receipt AS (SELECT id,data,status,created FROM orders
      WHERE customer=(SELECT owner FROM visitor) AND id=?)`);
    plan.args.push(route.params.id);
    plan.orders = `(SELECT json_group_array(json_patch(data,json_object('id',id,'status',status,'created',created)))
                    FROM receipt)`;
  } else if (route.name === "account") {
    plan.orders = `(SELECT json_group_array(json_object('id',id,'status',status,'created',created,'total',total)) FROM (
      SELECT id,status,created,json_extract(data,'$.total') AS total FROM orders
      WHERE customer=(SELECT owner FROM visitor) ORDER BY created DESC,id DESC LIMIT 50))`;
  }
}

// The signed identity and admin flag are resolved by makeShop, never by URL data.
// A single SELECT also binds cart line data, catalog prices and the revision to
// the same database snapshot during concurrent checkouts or product edits.
export async function pageData(binding, {identity,admin,baseDesign,messages,route,query={}}) {
  const signed = Boolean(identity.id), lang = route.lang === "en" ? "en" : "de";
  const owner = signed ? "u:" + identity.id : "g:" + identity.guest;
  const contact = signed && contactPages.has(route.name);
  const plan = {
    ctes:["visitor AS (SELECT ? AS owner)",
      `cart AS (SELECT data FROM carts WHERE id=(SELECT owner FROM visitor)
       AND (id NOT GLOB 'g:*' OR touched>unixepoch()-2592000))`],
    args:[owner], products:"'[]'", selected:"NULL", orders:"'[]'", listing:"NULL", categoryStats:"NULL"
  };
  productRows(plan,route,query,lang,messages);
  orderRows(plan,route,signed);
  const profile = contact ? "(SELECT data FROM profiles WHERE id=(SELECT owner FROM visitor))" : "NULL";
  const row = await binding.prepare(`WITH ${plan.ctes.join(", ")}
    SELECT (SELECT data FROM cart) AS cart, (SELECT data FROM settings WHERE id='design') AS design,
      (SELECT data FROM settings WHERE id='revision') AS revision, ${profile} AS profile,
      ${plan.products} AS products, ${plan.selected} AS selected, ${plan.orders} AS orders,
      ${plan.listing} AS listing, ${plan.categoryStats} AS categoryStats
  `).bind(...plan.args).first();
  const products = JSON.parse(row.products), orders = JSON.parse(row.orders);
  if (row.selected !== null) products.unshift(JSON.parse(row.selected));
  const state = {
    products, orders, cart:JSON.parse(row.cart || "{}"), design:row.design ? JSON.parse(row.design) : baseDesign,
    revision:row.revision ? JSON.parse(row.revision) : 0, profile:row.profile ? JSON.parse(row.profile) : null,
    identity:{signed,admin:Boolean(admin),email:contact ? (identity.email || "") : ""}
  };
  if (row.listing !== null) state.listing = JSON.parse(row.listing);
  if (row.categoryStats !== null) state.categoryStats = JSON.parse(row.categoryStats);
  let status = 200;
  if (route.name === "missing" || (route.name === "product" && row.selected === null) ||
      (route.name === "receipt" && !orders.length) ||
      (route.name === "category" && !categories.includes(route.params.id))) status = 404;
  if ((route.name === "admin" || route.name === "editor") && !admin) status = 403;
  return {state, status};
}
