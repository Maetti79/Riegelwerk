import {fail} from "../framework/storage.mjs";

const pageSize = 20;
const dayMs = 86_400_000;
const statuses = ["new", "prepared", "complete"];
const utf8 = new TextEncoder();

function textField(input, key, max) {
  const value = input[key] === undefined ? "" : input[key];
  if (typeof value !== "string" || utf8.encode(value).length > max ||
      /[\u0000-\u001f\u007f]/u.test(value)) fail("field." + key);
  return value.trim();
}

function pageNumber(input) {
  const value = input.page === undefined ? 1 : input.page;
  if (!Number.isInteger(value) || value < 1 || value > 1_000_000) fail("field.page");
  return value;
}

function dateField(input, key) {
  const value = textField(input, key, 10);
  if (!value) return "";
  const time = Date.parse(value + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(time) ||
      new Date(time).toISOString().slice(0, 10) !== value) fail("field." + key);
  return value;
}

// All expressions and field names interpolated into SQL are internal constants.
// INSTR treats %, _ and quotation marks in user searches as literal characters.
function contains(expressions) {
  const fields = expressions.map(expr => `coalesce(${expr}, '')`).join(" || char(10) || ");
  // Built-in SQLite lower() folds ASCII. Handle German capitals as well.
  return `instr(replace(replace(replace(replace(lower(${fields}), 'Ä','ä'), 'Ö','ö'), 'Ü','ü'), 'ẞ','ß'), ?) > 0`;
}

function rowArray(columns, query) {
  const pairs = columns.map(col => `'${col}', ${col}`).join(", ");
  return `(SELECT json_group_array(json_object(${pairs})) FROM (${query}))`;
}

const saleName = "json_extract(o.data, '$.name')";
const saleEmail = "json_extract(o.data, '$.email')";
const profileName = "json_extract(p.data, '$.name')";
const profileEmail = "json_extract(p.data, '$.email')";
const cents = "CAST(json_extract(o.data, '$.total') AS INTEGER)";

const orderCurrency = "coalesce(json_extract(o.data,'$.currency'),'EUR')";

async function dashboard(db, input) {
  const currency = textField(input,"currency",3) || "EUR";
  if (!["EUR","USD"].includes(currency)) fail("field.currency");
  const from = dateField(input, "from"), to = dateField(input, "to");
  const q = textField(input, "q", 120), status = textField(input, "status", 16);
  const customerId = textField(input, "customerId", 160), page = pageNumber(input);
  if (from && to && from > to) fail("field.to");
  if (status && !statuses.includes(status)) fail("field.status");
  const days = from && to ? (Date.parse(to) - Date.parse(from)) / dayMs + 1 : Infinity;
  const interval = days <= 93 ? "day" : "month";
  const bucket = interval === "day" ? "substr(created,1,10)" : "substr(created,1,7) || '-01'";
  const clauses = [orderCurrency + " = ?"], values = [currency];
  if (from) { clauses.push("o.created >= ?"); values.push(from); }
  if (to && to !== "9999-12-31") {
    clauses.push("o.created < ?");
    values.push(new Date(Date.parse(to) + dayMs).toISOString().slice(0, 10));
  }
  if (status) { clauses.push("o.status = ?"); values.push(status); }
  if (customerId) { clauses.push("o.customer = ?"); values.push("u:" + customerId); }
  if (q) {
    clauses.push(contains(["o.id", "substr(o.customer,3)", profileName, profileEmail, saleName, saleEmail]));
    values.push(q.toLowerCase());
  }
  const where = clauses.length ? "WHERE " + clauses.join(" AND ") : "";
  const trend = rowArray(["day","orders","revenue"],
    `SELECT ${bucket} AS day, count(*) AS orders, sum(total) AS revenue FROM filtered GROUP BY day ORDER BY day`);
  const counts = rowArray(["status","count"], "SELECT status, count(*) AS count FROM filtered GROUP BY status");
  const rows = rowArray(["id","created","status","total","customerId","customerName"],
    "SELECT * FROM filtered ORDER BY created DESC, id DESC LIMIT ? OFFSET ?");
  const result = await db.prepare(`
    WITH filtered AS (
      SELECT o.id, o.created, o.status, o.customer, ${cents} AS total,
             CASE WHEN o.customer GLOB 'u:*' THEN substr(o.customer,3) ELSE '' END AS customerId,
             coalesce(nullif(${profileName}, ''), ${saleName}, '') AS customerName
      FROM orders o LEFT JOIN profiles p ON p.id=o.customer ${where}
    )
    SELECT count(*) AS n, coalesce(sum(total),0) AS revenue, count(DISTINCT customer) AS buyers,
           ${trend} AS trend, ${counts} AS statuses, ${rows} AS rows FROM filtered
  `).bind(...values, pageSize, (page - 1) * pageSize).first();
  const {n, revenue, buyers} = result;
  const countsByStatus = new Map(JSON.parse(result.statuses).map(s => [s.status, s.count]));
  return {
    filters:{from, to, status, q, page, customerId, currency}, interval,
    kpis:{orders:n, revenue, buyers, average:n ? Math.round(revenue / n) : 0},
    trend:JSON.parse(result.trend),
    statuses:statuses.map(s => ({status:s, count:countsByStatus.get(s) || 0})),
    orders:{rows:JSON.parse(result.rows), count:n, page, pageSize}
  };
}

// A verified buyer can place an order before creating an optional hosted shop
// profile. For those accounts the latest receipt supplies contact display fields.
function directory(single) {
  const owner = single ? "= (SELECT owner FROM target)" : "GLOB 'u:*'";
  return `WITH ${single ? "target AS (SELECT ? AS owner)," : ""}
    totals AS (
      SELECT o.customer AS owner, count(*) AS orders,
        sum(CASE WHEN ${orderCurrency}='EUR' THEN ${cents} ELSE 0 END) AS revenue,
        sum(CASE WHEN ${orderCurrency}='USD' THEN ${cents} ELSE 0 END) AS usd
      FROM orders o WHERE o.customer ${owner} GROUP BY o.customer
    ), owners AS (
      SELECT id AS owner FROM profiles WHERE id ${owner} UNION SELECT owner FROM totals
    ), directory AS (
      SELECT substr(k.owner,3) AS id,
             coalesce(nullif(${profileName},''), json_extract(last.data,'$.name'),'') AS name,
             coalesce(nullif(${profileEmail},''), json_extract(last.data,'$.email'),'') AS email,
             coalesce(t.orders,0) AS orders, coalesce(t.revenue,0) AS revenue,coalesce(t.usd,0) AS usd
      FROM owners k LEFT JOIN totals t ON t.owner=k.owner LEFT JOIN profiles p ON p.id=k.owner
      LEFT JOIN orders last ON last.id=CASE WHEN coalesce(${profileName},'')='' OR coalesce(${profileEmail},'')=''
        THEN (SELECT o.id FROM orders o WHERE o.customer=k.owner ORDER BY o.created DESC, o.id DESC LIMIT 1) END
    )`;
}

function amountsByCurrency({usd,...row}) {
  return {...row,revenueByCurrency:{EUR:row.revenue,USD:usd}};
}

async function customers(db, input) {
  const q = textField(input, "q", 120), page = pageNumber(input);
  const where = q ? "WHERE " + contains(["id","name","email"]) : "";
  const args = q ? [q.toLowerCase()] : [];
  const rows = rowArray(["id","name","email","orders","revenue","usd"],
    "SELECT * FROM matched ORDER BY id LIMIT ? OFFSET ?");
  const result = await db.prepare(`${directory(false)},
    matched AS (SELECT * FROM directory ${where})
    SELECT count(*) AS n, ${rows} AS rows FROM matched
  `).bind(...args, pageSize, (page - 1) * pageSize).first();
  return {rows:JSON.parse(result.rows).map(amountsByCurrency), count:result.n, page, pageSize, filters:{q, page}};
}

async function customerDetail(db, id) {
  const recent = rowArray(["id","created","status","total","currency"],
    `SELECT o.id, o.created, o.status, ${orderCurrency} AS currency, ${cents} AS total
     FROM orders o WHERE o.customer=(SELECT owner FROM target)
     ORDER BY o.created DESC, o.id DESC LIMIT 10`);
  const row = await db.prepare(`${directory(true)}
    SELECT id, name, email, orders, revenue, usd, ${recent} AS recent FROM directory
  `).bind("u:" + id).first();
  if (!row) fail("missing", 404);
  return {...amountsByCurrency(row), recent:JSON.parse(row.recent)};
}

async function orderDetail(db, id) {
  const row = await db.prepare(`
    SELECT id, created, status, ${cents} AS total, ${orderCurrency} AS currency,
           CASE WHEN customer GLOB 'u:*' THEN substr(customer,3) ELSE '' END AS customerId,
           ${saleName} AS name, ${saleEmail} AS email,
           json_extract(data,'$.street') AS street, json_extract(data,'$.postal') AS postal,
           json_extract(data,'$.city') AS city, json_extract(data,'$.country') AS country,
           json_extract(data,'$.items') AS items
    FROM orders o WHERE id=?
  `).bind(id).first();
  if (!row) fail("missing", 404);
  const items = JSON.parse(row.items).map(({id, name, qty, price}) => ({id, name, qty, price}));
  return {...row, items};
}

export async function adminReport(binding, action, input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("form");
  if (action === "dashboard") return dashboard(binding, input);
  if (action === "customers") return customers(binding, input);
  if (action !== "orderDetail" && action !== "customerDetail") fail("missing", 404);
  const id = textField(input, "id", 160);
  if (!id) fail("field.id");
  return action === "orderDetail" ? orderDetail(binding, id) : customerDetail(binding, id);
}
