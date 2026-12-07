import {escapeHtml as esc} from "../collection.js";
import {renderAdminOrders, renderAdminCustomers, renderAdminOrder, renderAdminCustomer} from "./dashboard.js";

export function management({ctx, call, modal, dialog, t, notify, failure, run}) {
  const events = new AbortController();
  const options = {signal:events.signal};
  const filters = {orders:{},customers:{},products:{}};
  const versions = {orders:0,customers:0,products:0};
  const data = {};
  let host, inventory, detail = 0, inventoryOpen = false;
  const lang = ctx.route.lang;
  const action = {orders:"dashboard",customers:"customers",products:"adminProducts"};

  function slot(group) {
    return group === "products" ? inventory?.querySelector("[data-products-host]") :
      host?.querySelector(group === "orders" ? "[data-orders-host]" : "[data-customers-host]");
  }
  function products(result) {
    const money = new Intl.NumberFormat(lang,{style:"currency",currency:"EUR"});
    const q = filters.products.q || "";
    const rows = result.rows.map(p => '<div class="admin-row"><img loading="lazy" src="'+esc(p.image.startsWith("/img/") ? ctx.assetBase+p.image : p.image)+'" alt=""><div class="grow"><b>'+
      esc(p.name)+'</b><small>'+esc(p.kind[lang])+(p.active ? "" : " · "+esc(t("unavailable")))+'</small></div><b>'+
      esc(money.format(p.price/100))+'</b><button type="button" class="btn" data-edit="'+esc(p.id)+'">'+esc(t("edit"))+'</button></div>').join("");
    const button = (n,k,disabled) => '<button type="button" class="btn" data-admin-page="products" data-page="'+n+'" '+(disabled?"disabled":"")+'>'+esc(t(k))+'</button>';
    return '<form class="rgl-dash-customer-search" data-admin-form="products"><label class="rgl-dash-field"><span>'+esc(t("adminProductSearch"))+
      '</span><input type="search" name="q" maxlength="120" value="'+esc(q)+'"></label><button class="btn">'+esc(t("search"))+'</button></form><div class="admin-list">'+
      (rows || '<p>'+esc(t("emptyProducts"))+'</p>')+'</div><div class="rgl-dash-pager">'+button(result.page-1,"dashPrev",result.page<=1)+
      '<span>'+result.page+' / '+Math.max(1,Math.ceil(result.count/result.pageSize))+'</span>'+button(result.page+1,"dashNext",result.page*result.pageSize>=result.count)+'</div>';
  }
  function paint(group) {
    const target = slot(group), result = data[group];
    if (!target || !result) return;
    if (group === "orders") target.innerHTML = renderAdminOrders(result,lang,t);
    else if (group === "customers") target.innerHTML = renderAdminCustomers({customers:result,customerFilters:result.filters},lang,t);
    else {
      ctx.management = {products:result.rows};
      target.innerHTML = products(result);
    }
    target.removeAttribute("aria-busy");
    if (data.orders && data.customers) host.removeAttribute("aria-busy");
  }
  async function load(group) {
    const version = ++versions[group];
    const target = slot(group);
    if (!target) return;
    target.setAttribute("aria-busy","true");
    try {
      const result = await call(action[group], filters[group]);
      if (events.signal.aborted || version !== versions[group]) return;
      data[group] = result;
      paint(group);
    } catch (error) {
      if (events.signal.aborted || version !== versions[group]) return;
      target.removeAttribute("aria-busy");
      if (!data[group]) target.innerHTML = '<button type="button" class="btn" data-admin-retry="'+group+'">'+esc(t("dashRetry"))+'</button>';
      host?.setAttribute("aria-busy","false");
      failure(error);
    }
  }
  async function show(kind,id) {
    const ticket=++detail;
    const value=await call(kind==="order"?"orderDetail":"customerDetail",{id});
    if (events.signal.aborted || ticket!==detail) return;
    modal(kind==="order"?"dashOrderDetail":"dashCustomerDetail",
      kind==="order"?renderAdminOrder(value,lang,t):renderAdminCustomer(value,lang,t),true);
  }
  document.addEventListener("submit", e => {
    const form=e.target.closest("[data-admin-form]");
    if (!form) return;
    e.preventDefault();
    const group=form.dataset.adminForm;
    const next={...filters[group],...Object.fromEntries(new FormData(form)),page:1};
    if (next.from && next.to && next.from>next.to) {
      form.elements.to.setCustomValidity(t("dashDateRange"));
      form.elements.to.reportValidity();
      form.elements.to.setCustomValidity("");
      return;
    }
    filters[group]=next;
    void load(group);
  },options);
  document.addEventListener("click", e => {
    const b=e.target.closest("button");
    if (!b) return;
    const d=b.dataset;
    if (d.adminPage) {
      filters[d.adminPage]={...filters[d.adminPage],page:Number(d.page)};
      void load(d.adminPage);
    } else if (d.adminClear) {
      filters[d.adminClear]={}; void load(d.adminClear);
    } else if (d.adminRetry) void load(d.adminRetry);
    else if (d.adminOrder) void run(()=>show("order",d.adminOrder));
    else if (d.adminCustomer) void run(()=>show("customer",d.adminCustomer));
    else if (d.adminCustomerOrders) {
      dialog.close(); filters.orders={customerId:d.adminCustomerOrders}; void load("orders");
      host?.scrollIntoView({block:"start"});
    }
  },options);
  document.addEventListener("change", e => {
    const target=e.target.closest("[data-status]");
    if (!target) return;
    void run(async()=>{
      try { await call("orderStatus",{id:target.dataset.status,status:target.value}); }
      catch (err) {
        if (dialog.open) await show("order",target.dataset.status);
        throw err;
      }
      await Promise.all([load("orders"),load("customers")]);
      notify(t("saved"));
    });
  },options);
  return {
    attach(next) {
      if (host === next) return;
      host=next;
      inventory=host.parentElement.querySelector("[data-admin-inventory]");
      inventory.open=inventoryOpen;
      inventory.addEventListener("toggle",()=>{
        inventoryOpen=inventory.open;
        if (inventoryOpen) { if (data.products) paint("products"); else void load("products"); }
      },options);
      for (const group of ["orders","customers",...(inventoryOpen?["products"]:[])]) {
        if (data[group]) paint(group); else void load(group);
      }
    },
    refresh() { return Promise.all(["orders","customers",...(inventoryOpen?["products"]:[])].map(load)); },
    close() { ++detail; events.abort(); }
  };
}
