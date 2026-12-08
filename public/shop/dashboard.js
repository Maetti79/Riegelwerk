import {escapeHtml as esc} from "../collection.js";
import {icon} from "../icons.js";

const statuses = ["new", "prepared", "shipped", "complete", "returned", "canceled"];
// Statuses an administrator sets directly; the others have their own actions.
const manual = ["new", "prepared", "complete"];
const dayMs = 86400000;
const formats = new Map();

function labels(lang, translate, currency = "EUR") {
  const language = ["de","en","fr","it","es"].includes(lang) ? lang : "en";
  if (!formats.has(language)) {
    const locale = {de:"de-DE",en:"en-GB",fr:"fr-FR",it:"it-IT",es:"es-ES"}[language];
    const formatDate = options => new Intl.DateTimeFormat(locale, {...options, timeZone:"UTC"});
    formats.set(language, {
      integer: new Intl.NumberFormat(locale),
      amount: Object.fromEntries(["EUR","USD","GBP","CHF","SEK","DKK","NOK","PLN","CZK"].map(code => [code,new Intl.NumberFormat(locale,{style:"currency",currency:code})])),
      short: formatDate({day:"numeric", month:"short"}),
      month: formatDate({month:"short", year:"numeric"}),
      date: formatDate({year:"numeric", day:"numeric", month:"short"}),
      instant: formatDate({dateStyle:"medium", timeStyle:"short"})
    });
  }
  const f = formats.get(language);
  function date(value, style = "date") {
    const when = new Date(value);
    return value != null && Number.isFinite(when.valueOf()) ? f[style].format(when) : "—";
  }
  return {
    t: (key, values) => esc(translate(key, values)),
    date,
    money: (cents, code = currency) => (f.amount[code] || f.amount.EUR).format(Number(cents || 0) / 100),
    number: value => f.integer.format(Number(value || 0))
  };
}

function statusBadge(status, v) {
  const known = statuses.includes(status);
  return `<span class="rgl-dash-badge rgl-dash-badge--${known ? status : "other"}">${known ? v.t(status) : esc(status || "—")}</span>`;
}

function statusOptions(current, v, includeAll = false) {
  const all = includeAll ? `<option value="">${v.t("dashAllStatus")}</option>` : "";
  const keys = includeAll ? statuses : manual.includes(current) ? manual : [...manual, current];
  return all + keys.map(key => `<option value="${key}" ${key === current ? "selected" : ""}>${v.t(key)}</option>`).join("");
}

function detailButton(kind, id, label) {
  if (!id) return esc(label || "—");
  const attr = kind === "order" ? "data-admin-order" : "data-admin-customer";
  return `<button type="button" class="rgl-dash-link" ${attr}="${esc(id)}">${esc(label || id)}</button>`;
}

function metric(key, label, value, glyph, v) {
  const text = String(value);
  const digits = text.replace(/\D/g, "").length;
  const width = digits >= 13 ? "extra" : digits >= 10 ? "long" : digits >= 8 ? "medium" : "short";
  // Keep the numeric amount together. A long amount may wrap at its currency sign.
  const parts = text.split("€");
  const amount = input => '<span class="rgl-dash-figure">' + esc(input.trim()) + '</span>';
  const content = parts.length === 2 ?
    (parts[0] ? amount(parts[0]) + '<wbr> €' : '€<wbr>' + amount(parts[1])) : amount(text);
  return `<div class="rgl-dash-metric" data-admin-kpi="${key}">
    <dt><span>${v.t(label)}</span><span class="rgl-dash-metric-icon">${icon(glyph)}</span></dt>
    <dd data-figures="${width}">${content}</dd></div>`;
}

function kpis(values, v) {
  return `<dl class="rgl-dash-metrics" aria-label="${v.t("dashMetrics")}">
    ${metric("revenue", "dashRevenue", v.money(values.revenue), "file", v)}
    ${metric("orders", "orders", v.number(values.orders), "bag", v)}
    ${metric("buyers", "dashBuyers", v.number(values.buyers), "user", v)}
    ${metric("average", "dashAverage", v.money(values.average), "tableView", v)}
  </dl>`;
}

function periodNumber(text, monthly) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text || "")) return NaN;
  const time = Date.parse(text + "T00:00:00Z");
  if (!Number.isFinite(time)) return NaN;
  if (!monthly) return time / dayMs;
  const date = new Date(time);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

// Fill absent periods and preserve each period’s place on the time axis.
function series(trend, filters, monthly) {
  const periods = trend.map(row => ({...row, period:periodNumber(row.day, monthly)}))
    .filter(row => Number.isFinite(row.period));
  if (!periods.length) return {bins:[], step:1};
  const earliest = periods.reduce((a, row) => Math.min(a, row.period), Infinity);
  const latest = periods.reduce((a, row) => Math.max(a, row.period), -Infinity);
  const from = periodNumber(filters.from, monthly);
  const to = periodNumber(filters.to, monthly);
  const first = Number.isFinite(from) ? from : earliest;
  const last = Number.isFinite(to) ? to : latest;
  const length = last - first + 1;
  if (length < 1) return {bins:[], step:1};
  const step = Math.ceil(length / 32);
  const time = period => monthly ? Date.UTC(Math.floor(period / 12), period % 12, 1) : period * dayMs;
  const bins = Array.from({length:Math.ceil(length / step)}, (_, index) => {
    const start = first + index * step;
    return {start:time(start), end:time(Math.min(start + step - 1, last)), orders:0, revenue:0};
  });
  for (const row of periods) {
    if (row.period < first || row.period > last) continue;
    const bin = bins[Math.floor((row.period - first) / step)];
    bin.revenue += Number(row.revenue) || 0;
    bin.orders += Number(row.orders) || 0;
  }
  return {bins, step};
}

function trendChart(model, v) {
  const monthly = model.interval === "month";
  const {bins, step} = series(model.trend || [], model.filters || {}, monthly);
  const heading = v.t("dashTrend");
  const empty = `<p class="rgl-dash-empty">${v.t("dashEmptyTrend")}</p>`;
  if (!bins.some(bin => bin.orders || bin.revenue))
    return `<section class="rgl-dash-panel" data-admin-chart="revenue"><h2>${heading}</h2>${empty}</section>`;
  const maximum = Math.max(1, ...bins.map(bin => bin.revenue));
  const unit = step === 1 ? v.t(monthly ? "dashUnitMonth" : "dashUnitDay") :
    v.t(monthly ? "dashUnitMonths" : "dashUnitDays", {periods:v.number(step)});
  const width = 512, height = 114, slot = width / bins.length;
  const barWidth = Math.min(42, slot * .72);
  function binLabel(bin) {
    const style = monthly ? "month" : "date";
    return bin.start === bin.end ? v.date(bin.start, style) : v.date(bin.start, style) + " – " + v.date(bin.end, style);
  }
  const bars = bins.map((bin, index) => {
    const size = Math.max(0, bin.revenue) / maximum * height;
    const x = slot * (index + .5) - barWidth / 2;
    return `<rect x="${x.toFixed(2)}" y="${(height - size).toFixed(2)}" width="${barWidth.toFixed(2)}" height="${size.toFixed(2)}" rx="1.5"><title>${esc(binLabel(bin))} · ${esc(v.money(bin.revenue))}</title></rect>`;
  }).join("");
  const first = bins[0], last = bins[bins.length - 1];
  const details = bins.map(bin => `<tr><th scope="row">${esc(binLabel(bin))}</th>
    <td class="rgl-dash-num">${v.number(bin.orders)}</td><td class="rgl-dash-num">${v.money(bin.revenue)}</td></tr>`).join("");
  return `<section class="rgl-dash-panel" data-admin-chart="revenue">
    <div class="rgl-dash-panel-head"><h2>${heading}</h2><span>${unit}</span></div>
    <div class="rgl-dash-plot" aria-hidden="true">
      <div class="rgl-dash-y"><span>${v.money(maximum)}</span><span>${v.money(maximum / 2)}</span><span>${v.money(0)}</span></div>
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" focusable="false">
        <path class="rgl-dash-gridline" d="M0 1H512 M0 57H512 M0 113H512"/>${bars}
      </svg>
      <div class="rgl-dash-x"><span>${v.date(first.start, monthly ? "month" : "short")}</span>${first.start === last.end ? "" : `<span>${v.date(last.end, monthly ? "month" : "short")}</span>`}</div>
    </div>
    <details class="rgl-dash-chart-data"><summary>${v.t("dashChartData")}</summary><div class="rgl-dash-scroll"><table aria-label="${heading}">
      <thead><tr><th scope="col">${v.t("dashDays")}</th><th scope="col" class="rgl-dash-num">${v.t("orders")}</th><th scope="col" class="rgl-dash-num">${v.t("dashRevenue")}</th></tr></thead>
      <tbody>${details}</tbody></table></div></details>
    </section>`;
}

function statusChart(counts, v) {
  const index = new Map(counts.map(row => [row.status, Number(row.count) || 0]));
  const total = statuses.reduce((n, key) => n + (index.get(key) || 0), 0);
  let progress = 0;
  const rings = total ? statuses.map(key => {
    const length = (index.get(key) || 0) / total * 100;
    const start = progress;
    progress += length;
    return length ? `<circle class="rgl-dash-slice--${key}" cx="60" cy="60" r="48" pathLength="100" stroke-dasharray="${length} ${100 - length}" stroke-dashoffset="${-start}"/>` : "";
  }).join("") : "";
  const legend = statuses.map(key => `<div><dt><i class="rgl-dash-dot--${key}" aria-hidden="true"></i>${v.t(key)}</dt><dd>${v.number(index.get(key) || 0)}</dd></div>`).join("");
  return `<section class="rgl-dash-panel" data-admin-chart="status">
    <h2>${v.t("dashStatusChart")}</h2><div class="rgl-dash-distribution">
      <div class="rgl-dash-ring" aria-hidden="true"><svg viewBox="0 0 120 120" focusable="false"><circle class="rgl-dash-ring-track" cx="60" cy="60" r="48"/>${rings}</svg><strong>${v.number(total)}</strong></div>
      <dl class="rgl-dash-legend">${legend}</dl>
    </div></section>`;
}

function orderFilters(filters, v, showCurrency) {
  return `<form class="rgl-dash-filters" data-admin-form="orders" aria-label="${v.t("dashFilters")}">
    <label class="rgl-dash-field rgl-dash-search"><span>${v.t("dashOrderSearch")}</span><input type="search" name="q" value="${esc(filters.q)}" placeholder="${v.t("dashOrderHint")}" autocomplete="off"></label>
    <label class="rgl-dash-field"><span>${v.t("dashFrom")} <small>UTC</small></span><input type="date" name="from" value="${esc(filters.from)}"></label>
    <label class="rgl-dash-field"><span>${v.t("dashTo")} <small>UTC</small></span><input type="date" name="to" value="${esc(filters.to)}"></label>
    <label class="rgl-dash-field"><span>${v.t("status")}</span><select name="status">${statusOptions(filters.status, v, true)}</select></label>
    ${showCurrency ? `<label class="rgl-dash-field"><span>${v.t("currency")}</span><select name="currency">
      <option value="EUR" ${filters.currency !== "USD" ? "selected" : ""}>EUR</option><option value="USD" ${filters.currency === "USD" ? "selected" : ""}>USD</option></select></label>` : ""}
    <div class="rgl-dash-actions"><button type="submit" class="btn primary">${v.t("dashApply")}</button>
    <button type="button" class="rgl-dash-clear" data-admin-clear="orders">${v.t("dashClear")}</button></div>
  </form>`;
}

function pager(group, result, v) {
  const {count, page, pageSize} = result;
  if (!count) return "";
  const from = (page - 1) * pageSize + 1, to = Math.min(page * pageSize, count);
  const summary = v.t("dashCount", {from:v.number(from), to:v.number(to), total:v.number(count)});
  const previous = page > 1, next = to < count;
  const buttons = count > pageSize ? `<span class="rgl-dash-page-buttons">
    <button type="button" class="btn" data-admin-page="${group}" data-page="${previous ? page - 1 : 1}" ${previous ? "" : "disabled"}>${v.t("dashPrev")}</button>
    <button type="button" class="btn" data-admin-page="${group}" data-page="${next ? page + 1 : page}" ${next ? "" : "disabled"}>${v.t("dashNext")}</button></span>` : "";
  return `<nav class="rgl-dash-pager" aria-label="${v.t(group === "orders" ? "dashOrderNav" : "dashCustomersNav")}"><span role="status">${summary}</span>${buttons}</nav>`;
}

function cell(label, content, numeric = false) {
  return `<td${numeric ? ' class="rgl-dash-num"' : ""}><span class="rgl-dash-mobile-label" aria-hidden="true">${label}</span>${content}</td>`;
}

function table(label, columns, rows, empty, v) {
  if (!rows.length) return `<p class="rgl-dash-empty">${v.t(empty)}</p>`;
  const headers = columns.map(([label, numeric]) => `<th scope="col"${numeric ? ' class="rgl-dash-num"' : ""}>${v.t(label)}</th>`).join("");
  return `<div class="rgl-dash-scroll"><table class="rgl-dash-table" role="table" aria-label="${v.t(label)}"><thead><tr>${headers}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

function orderTable(orders, v, withCustomer) {
  const columns = [["dashOrderId"]];
  if (withCustomer) columns.push(["dashCustomer"]);
  columns.push(["date"], ["status"], ["dashReceiptAmount", true]);
  const rows = orders.map(o => `<tr>
    <th scope="row" class="rgl-dash-id">${detailButton("order", o.id, o.id)}</th>
    ${withCustomer ? cell(v.t("dashCustomer"), detailButton("customer", o.customerId, o.customerName || o.customerId)) : ""}
    ${cell(v.t("date"), v.date(o.created))}
    ${cell(v.t("status"), statusBadge(o.status, v))}
    ${cell(v.t("dashReceiptAmount"), v.money(o.gross ?? o.total,o.currency), true)}</tr>`);
  return table("orders", columns, rows, "dashNoOrders", v);
}

function invoiceLink(order, v) {
  if (order.invoiceAvailable !== true) return order.paymentStatus ? v.t("stripeState_" + order.paymentStatus) : "—";
  return `<a class="under" href="/api/invoices/${encodeURIComponent(order.id)}.pdf" download>${v.t("invoicePdf")}</a>`;
}

export function renderAdminOrders(model, lang, t, section = "overview", showCurrency = false) {
  const v = labels(lang,t,model.filters?.currency || model.currency);
  const filters = orderFilters(model.filters || {},v,showCurrency);
  const figures = kpis(model.kpis,v) + `<div class="rgl-dash-charts">${trendChart(model,v)}${statusChart(model.statuses,v)}</div>`;
  let report = "";
  if (section === "invoices") {
    const rows = model.orders.rows.map(o => `<tr><th scope="row">${detailButton("order",o.id,o.id)}</th>
      ${cell(v.t("date"),v.date(o.created))}${cell(v.t("status"),invoiceLink(o,v))}</tr>`);
    report = table("orders",[["dashOrderId"],["date"],["invoicePdf"]],rows,"dashNoOrders",v);
  } else if (section !== "statistics") report = orderTable(model.orders.rows,v,true);
  return `<div class="rgl-dashboard" data-admin-region="orders">${filters}
    ${section === "statistics" || section === "overview" ? figures : ""}
    ${report ? `<section class="rgl-dash-panel rgl-dash-data"><h2>${v.t(section === "invoices" ? "invoicePdf" : "orders")}</h2>
      ${report}${pager("orders",model.orders,v)}</section>` : ""}</div>`;
}

function customerRevenue(customer,v) {
  if (!customer.revenueByCurrency) return v.money(customer.revenue);
  const amounts = Object.keys(customer.revenueByCurrency || {}).filter(code => customer.revenueByCurrency[code]);
  return (amounts.length ? amounts : ["EUR"]).map(code => v.money(customer.revenueByCurrency[code],code)).join(" · ");
}

export function renderAdminCustomers(model, lang, t) {
  const v = labels(lang, t);
  const rows = model.customers.rows.map(c => `<tr>
    <th scope="row"><span class="rgl-dash-contact">${detailButton("customer", c.id, c.name || c.email || c.id)}
    ${c.name && c.email ? `<small>${esc(c.email)}</small>` : ""}</span></th>
    ${cell(v.t("orders"), v.number(c.orders), true)}
    ${cell(v.t("dashRevenue"), customerRevenue(c,v), true)}</tr>`);
  return `<section class="rgl-dashboard rgl-dash-panel rgl-dash-data" data-admin-region="customers">
    <h2>${v.t("dashCustomers")}</h2>
    <form class="rgl-dash-customer-search" data-admin-form="customers" aria-label="${v.t("dashSearchCustomers")}">
      <label class="rgl-dash-field"><span>${v.t("dashSearchCustomers")}</span>
      <input type="search" name="q" value="${esc(model.customerFilters?.q)}" placeholder="${v.t("dashCustomerHint")}" autocomplete="off"></label>
      <div class="rgl-dash-actions"><button type="submit" class="btn">${icon("search")}${v.t("search")}</button>
      ${model.customerFilters?.q ? `<button type="button" class="rgl-dash-clear" data-admin-clear="customers">${v.t("dashClear")}</button>` : ""}</div>
    </form>
    ${table("dashCustomers", [["dashTableContact"],["orders",true],["dashRevenue",true]], rows, "dashNoCustomers", v)}
    ${pager("customers", model.customers, v)}
  </section>`;
}

export function renderAdminDashboard(model, lang, t) {
  return renderAdminOrders(model, lang, t) + renderAdminCustomers(model, lang, t);
}

export function renderAdminOrder(order, lang, t) {
  const v = labels(lang,t,order.currency);
  const lines = (order.items || []).map(item => `<tr>
    <th scope="row">${esc(item.name || item.id)}</th>
    ${cell(v.t("qty"), v.number(item.qty), true)}
    ${cell(v.t("dashUnitPrice"), v.money(item.price), true)}
    ${cell(v.t("sum"), v.money(item.qty * item.price), true)}
  </tr>`);
  function address(place) {
    return [place.name,place.street,[place.postal,place.city].filter(Boolean).join(" "),place.country].filter(Boolean).map(esc).join("<br>");
  }
  const adjustments = [["subtotal","subtotal"],["shipping","shipping"],["discount","voucher"]].filter(([key]) => Number.isInteger(order[key]));
  const unpaid = order.paymentStatus && !["paid","demo"].includes(order.paymentStatus);
  const locked = unpaid || !manual.includes(order.status);
  return `<article class="rgl-dashboard rgl-dash-detail" data-admin-detail="order">
    <div class="rgl-dash-detail-head"><div class="rgl-dash-receipt"><strong>${esc(order.id)}</strong>
      <span>${v.t("dashOrderedAt")} · ${v.date(order.created, "instant")} UTC</span>
      ${order.paymentStatus ? `<span>${v.t("stripeState_" + order.paymentStatus)}</span>` : ""}</div>
      <label class="rgl-dash-field"><span>${v.t("status")}</span><select data-status="${esc(order.id)}" ${locked ? "disabled" : ""}>${statusOptions(order.status, v)}</select></label></div>
    <section><h3>${v.t("dashItems")}</h3>
      ${table("dashItems", [["product"],["qty",true],["dashUnitPrice",true],["sum",true]], lines, "dashNoItems", v)}
      ${adjustments.map(([key,label]) => `<div class="receipt-line"><span>${v.t(label)}</span><b>${v.money(key === "discount" ? -order[key] : order[key])}</b></div>`).join("")}
      <p class="rgl-dash-detail-total"><span>${v.t("dashPaymentAmount")}</span><strong>${v.money(order.total)}</strong></p>
      ${order.refunded > 0 ? `<div class="receipt-line"><span>${v.t("refunded")}</span><b>${v.money(-order.refunded)}</b></div>` : ""}
      ${order.invoiceAvailable ? invoiceLink(order,v) : ""}</section>
    ${orderActions(order, v)}
    <section><h3>${v.t("dashAddress")}</h3><address>${address(order.shippingAddress || order)}</address>
      ${order.billing ? `<h3>${v.t("invoiceAddress")}</h3><address>${address(order.billing)}</address>` : ""}
      ${order.email ? `<p class="rgl-dash-email">${esc(order.email)}</p>` : ""}
      ${order.customerId ? `<button type="button" class="btn" data-admin-customer="${esc(order.customerId)}">${v.t("dashOpenCustomer")}</button>` : ""}
    </section></article>`;
}

// Cancel, ship, return and refund. Each form calls one action; the server
// checks the order state again.
function orderActions(order, v) {
  const paid = ["paid","demo"].includes(order.paymentStatus || "demo");
  const open = !["canceled","cancelled","shipped","complete","returned"].includes(order.status);
  const left = Math.max(0, Number(order.total || 0) - Number(order.refunded || 0));
  const box = (name, legend, body) => `<details class="rgl-dash-action"><summary>${legend}</summary>
    <form class="stack" data-order-action="${name}" data-id="${esc(order.id)}">${body}</form></details>`;
  const check = (name, label, on) => `<label class="checkbox"><input type="checkbox" name="${name}" ${on ? "checked" : ""}>${label}</label>`;
  const text = (name, label, attrs = "") => `<label class="field"><span>${label}</span><input name="${name}" ${attrs}></label>`;
  const reason = `<label class="field"><span>${v.t("reason")}</span><textarea name="reason" rows="2" maxlength="500"></textarea></label>`;
  const forms = [];
  if (paid && !["canceled","cancelled","returned"].includes(order.status))
    forms.push(box("order.ship", v.t("orderShip"), text("carrier", v.t("carrier"), 'maxlength="60"') +
      text("tracking", v.t("tracking"), 'maxlength="80" pattern="[A-Za-z0-9 ._/\\-]*"') + check("notify", v.t("notifyCustomer"), true) +
      `<button class="btn primary">${v.t("orderShip")}</button>`));
  if (["shipped","complete"].includes(order.status))
    forms.push(box("order.return", v.t("orderReturn"), check("restock", v.t("restock"), true) + check("notify", v.t("notifyCustomer"), true) +
      `<button class="btn">${v.t("orderReturn")}</button>`));
  if (paid && left > 0)
    forms.push(box("order.refund", v.t("orderRefund"), text("amount", v.t("refundAmount") + " (" + esc(order.currency || "EUR") + ")",
      `type="number" min="0.01" step="0.01" max="${(left / 100).toFixed(2)}" value="${(left / 100).toFixed(2)}" required`) + reason +
      `<button class="btn">${v.t("orderRefund")}</button>`));
  if (open)
    forms.push(box("order.cancel", v.t("orderCancel"), reason + (paid && left > 0 ? check("refund", v.t("refundOnCancel"), true) : "") +
      `<button class="btn danger">${v.t("orderCancel")}</button>`));
  const history = (order.history || []).map(h => `<li><small>${v.date(h.at * 1000, "instant")}</small> ${v.t("history_" + h.name)}${
    h.detail?.amount ? " · " + v.money(h.detail.amount) : ""}${h.detail?.tracking ? " · " + esc(h.detail.tracking) : ""}${
    h.detail?.reason ? " · " + esc(h.detail.reason) : ""}</li>`).join("");
  return `<section class="rgl-dash-actions-panel"><h3>${v.t("orderActions")}</h3>${forms.join("")}
    ${history ? `<h3>${v.t("orderHistory")}</h3><ul class="rgl-dash-history">${history}</ul>` : ""}</section>`;
}

export function renderAdminCustomer(customer, lang, t) {
  const v = labels(lang, t);
  return `<article class="rgl-dashboard rgl-dash-detail" data-admin-detail="customer">
    <div class="rgl-dash-receipt"><strong>${esc(customer.name || customer.email || customer.id)}</strong>
      ${customer.email ? `<span>${esc(customer.email)}</span>` : ""}
      <span>${v.t("dashCustomerId")} · ${esc(customer.id)}</span></div>
    <dl class="rgl-dash-customer-totals"><div><dt>${v.t("orders")}</dt><dd>${v.number(customer.orders)}</dd></div>
      <div><dt>${v.t("dashRevenue")}</dt><dd>${customerRevenue(customer,v)}</dd></div></dl>
    <section><h3>${v.t("dashRecent")}</h3>${orderTable(customer.recent || [], v, false)}
      ${customer.orders > (customer.recent || []).length ? `<button class="btn" type="button" data-admin-customer-orders="${esc(customer.id)}">${v.t("dashAllOrders")}</button>` : ""}
    </section></article>`;
}
