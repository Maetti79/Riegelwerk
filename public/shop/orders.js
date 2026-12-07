import {escapeHtml as esc} from "../collection.js";
import {icon} from "../icons.js";

export function shopOrders({context, r, s, query, lang, items, A, T, L, t, money, i18n, formInput, select, missing}) {
  function cartRows() {
    return Object.entries(s.cart).map(([id, qty]) => ({
      id,
      qty,
      p: items.find(x => x.id === id)
    }));
  }
  function total() {
    return cartRows().reduce((n, x) => n + (x.p?.price || 0) * x.qty, 0);
  }
  function summary() {
    return '<aside class="panel summary"><h2>' + t("checkoutSummary") + '</h2>' + cartRows().map(({
      p,
      qty
    }) => '<div class="receipt-line"><span>' + esc(p?.name || t("unavailable")) + ' × ' + qty + '</span><b>' + money((p?.price || 0) * qty) + '</b></div>').join("") + '<div class="total"><b>' + t("sum") + '</b><b>' + money(total()) + '</b></div></aside>';
  }
  function cart() {
    const rows = cartRows();
    return '<section class="wrap page"><h1>' + t("cart") + '</h1>' + (!rows.length ? '<div class="empty">' + icon("bag") + '<h2>' + t("empty") + '</h2>' + A("catalog", t("shopAgain"), "btn primary") + '</div>' : '<div class="split"><div>' + rows.map(({
      p,
      id,
      qty
    }) => '<div class="cart-row">' + (p ? '<img src="' + esc(p.image) + '" alt="">' : "") + '<div class="grow">' + (p ? A("product", esc(p.name), "card-name", p.id) : t("unavailable")) + '<p>' + esc(p?.kind[lang] || "") + '</p><button class="text-btn" data-qty="0" data-id="' + esc(id) + '">' + t("remove") + '</button></div><div class="stepper"><button aria-label="' + t("minus") + '" data-id="' + esc(id) + '" data-qty="' + (qty - 1) + '">−</button><span>' + qty + '</span><button aria-label="' + t("plus") + '" data-id="' + esc(id) + '" data-qty="' + (qty + 1) + '" ' + (qty >= 99 ? "disabled" : "") + '>+</button></div><b>' + money((p?.price || 0) * qty) + '</b></div>').join("") + '</div><div>' + summary() + A("checkout", t("continue"), "btn primary full") + '</div></div>') + '</section>';
  }
  function checkout() {
    if (!cartRows().length) return cart();
    if (!s.identity.signed) return '<section class="wrap page narrow"><h1>'+t("checkout")+'</h1><p>'+t("checkoutLogin")+'</p><a class="btn primary" href="'+L("login")+'?next=checkout">'+t("login")+'</a> <a class="btn" href="'+L("register")+'?next=checkout">'+t("register")+'</a></section>';
    return '<section class="wrap page"><h1>' + t("checkout") + '</h1><div class="split"><form class="stack" data-form="checkout"><h2>' + t("delivery") + '</h2>' + formInput("name", "name", "text", s.profile?.name || "", 'required autocomplete="name"') + formInput("email", "email", "email", s.identity.email || "", 'required autocomplete="email"') + formInput("street", "street", "text", "", 'required autocomplete="street-address"') + '<div class="fields-two">' + formInput("postal", "postal", "text", "", 'required autocomplete="postal-code"') + formInput("city", "city", "text", "", 'required autocomplete="address-level2"') + '</div>' + select("country", "country", ["DE", "AT", "NL"], "DE") + '<div class="panel"><b>' + t("payment") + '</b><p>' + t("demoMethod") + '</p><small>' + t("demoNote") + '</small></div><label class="checkbox"><input type="checkbox" required name="terms">' + t("accept") + '</label>' + T("terms", "under") + '<button class="btn primary">' + t("demoPay") + '</button></form>' + summary() + '</div></section>';
  }
  const orderCard = o => '<div class="order-card">' + A("receipt", esc(o.id), "card-name", o.id) + '<span>' + i18n.date(o.created) + '</span><span>' + esc(t(o.status)) + '</span><b>' + money(o.total) + '</b></div>';
  function receipt() {
    const o = s.orders.find(x => x.id === r.params.id);
    const invoice=context.native&&o?'<div class="kit-actions"><a class="btn" download href="/api/invoices/'+esc(o.id)+'.pdf">'+t("invoicePdf")+'</a><button class="btn" data-invoice="'+esc(o.id)+'">'+t("emailInvoice")+'</button></div>':"";
    if (!o) return missing();
    return '<section class="wrap page narrow"><div class="eyebrow">' + t("receipt") + '</div><h1>' + t("thanks") + '</h1><section class="panel"><h2>' + esc(o.id) + '</h2><p>' + i18n.date(o.created) + ' · ' + t(o.status) + '</p>' + o.items.map(x => '<div class="receipt-line"><span>' + esc(x.name) + ' × ' + x.qty + '</span>' + money(x.price * x.qty) + '</div>').join("") + '<div class="total"><b>' + t("sum") + '</b><b>' + money(o.total) + '</b></div><p>' + t("demoNote") + '</p>'+invoice+'' + A("account", t("goAccount"), "btn") + '</section></section>';
  }
  function account() {
    const authLink = '<a class="btn primary" target="_top" href="/signin-with-chatgpt?return_to=' + encodeURIComponent(L(query.next==="checkout"?"checkout":r.name === "register" ? "register" : "account")) + '">' + t("authGo") + '</a>';
    let body = "";
    if (r.name === "register" && s.identity.signed) body = '<p>' + t("signupInfo") + '</p><form data-form="register" class="stack">' + formInput("name", "name", "text", s.profile?.name || "", 'required minlength="2" autocomplete="name"') + '<p>' + esc(s.identity.email) + '</p><button class="btn primary">' + t("saveProfile") + '</button></form>';else if (!s.identity.signed) body = '<p>' + t("authInfo") + '</p>' + authLink + ' ' + (r.name === "register" ? T("login", "btn") : T("register", "btn"));else body = '<p>' + t("signed") + ' <b>' + esc(s.identity.email) + '</b></p>' + (s.profile ? '<h2>' + esc(s.profile.name) + '</h2>' : A("register", t("accountNew"), "btn primary")) + ' <a class="btn" target="_top" href="/signout-with-chatgpt?return_to=' + encodeURIComponent(L("home")) + '">' + t("signout") + '</a>';
    if(context.native && !s.identity.signed){
      const signup=r.name==="register";
      body='<form data-form="'+(signup?"signup":"login")+'" class="stack">'+(signup?formInput("name","name","text","","required minlength=2 maxlength=100 autocomplete=name"):"")+formInput("email","email","email","","required autocomplete=email")+formInput("password","password","password","",signup?'required minlength=12 autocomplete=new-password':'required autocomplete=current-password')+'<button class="btn primary">'+t(signup?"register":"login")+'</button></form><p>'+'<a class="under" href="'+L(signup?"login":"register")+(context.query?.next==="checkout"?"?next=checkout":"")+'">'+t(signup?"login":"register")+'</a>'+'</p>';
    }else if(context.native && s.identity.signed && r.name!=="register"){
      body='<p>'+esc(s.identity.email)+'</p><h2>'+esc(s.profile?.name)+'</h2>'+T("register","btn")+' <button class="btn" data-act="logout">'+t("signout")+'</button>';
    }
    if(context.native&&s.identity.signed&&r.name==="account")body+='<form class="stack" data-form="passkey"><h3>'+t("addPasskey")+'</h3>'+formInput("password","password","password","","required autocomplete=current-password")+'<button class="btn">'+t("addPasskey")+'</button></form>';
    return '<section class="wrap page narrow"><h1>' + t(r.name) + '</h1><div class="panel">' + body + (s.identity.admin ? '<p>' + T("admin", "under") + ' · ' + T("editor", "under") + '</p>' : "") + '</div>' + (r.name === "account" ? '<h2 class="related-title">' + t("orders") + '</h2>' + (s.orders.map(orderCard).join("") || '<p>' + t("noOrders") + '</p>') : "") + '</section>';
  }
  return {cart, checkout, receipt, account};
}
