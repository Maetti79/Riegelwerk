import {escapeHtml as esc} from "../collection.js";
import {icon} from "../icons.js";

export function shopOrders({asset, context, r, s, query, lang, items, A, T, L, t, money, i18n, formInput, select, missing}) {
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
    }) => '<div class="cart-row">' + (p ? '<img src="' + esc(asset(p.image)) + '" alt="">' : "") + '<div class="grow">' + (p ? A("product", esc(p.name), "card-name", p.id) : t("unavailable")) + '<p>' + esc(p?.kind[lang] || "") + '</p><button class="text-btn" data-rgl-element="cart.remove" data-qty="0" data-id="' + esc(id) + '">' + t("remove") + '</button></div><div class="stepper"><button data-rgl-element="cart.decrease" aria-label="' + t("minus") + '" data-id="' + esc(id) + '" data-qty="' + (qty - 1) + '">−</button><span>' + qty + '</span><button data-rgl-element="cart.increase" aria-label="' + t("plus") + '" data-id="' + esc(id) + '" data-qty="' + (qty + 1) + '" ' + (qty >= 99 ? "disabled" : "") + '>+</button></div><b>' + money((p?.price || 0) * qty) + '</b></div>').join("") + '</div><div>' + summary() + A("checkout", t("continue"), "btn primary full") + '</div></div>') + '</section>';
  }
  function paymentLabel(order) {
    return order.paymentStatus ? t("stripeState_" + order.paymentStatus) : "";
  }
  function checkout() {
    if (!cartRows().length) return cart();
    if (!s.identity.signed) return '<section class="wrap page narrow"><h1>'+t("checkout")+'</h1><p>'+t("checkoutLogin")+'</p><a class="btn primary" href="'+L("login")+'?next=checkout">'+t("login")+'</a> <a class="btn" href="'+L("register")+'?next=checkout">'+t("register")+'</a></section>';
    const method = s.stripeMode ? t("stripeMethod") : t("demoMethod");
    const note = s.stripeMode ? t(s.stripeMode === "test" ? "stripeTestNote" : "stripeNote") : t("demoNote");
    return '<section class="wrap page"><h1>' + t("checkout") + '</h1><div class="split"><form class="stack" data-form="checkout"><h2>' + t("delivery") + '</h2>' + formInput("name", "name", "text", s.profile?.name || "", 'required autocomplete="name"') + formInput("email", "email", "email", s.identity.email || "", 'required autocomplete="email"') + formInput("street", "street", "text", "", 'required autocomplete="street-address"') + '<div class="fields-two">' + formInput("postal", "postal", "text", "", 'required autocomplete="postal-code"') + formInput("city", "city", "text", "", 'required autocomplete="address-level2"') + '</div>' + select("country", "country", ["DE", "AT", "NL"], "DE") + '<div class="panel"><b>' + t("payment") + '</b><p>' + method + '</p><small>' + note + '</small></div><label class="checkbox"><input type="checkbox" required name="terms">' + t("accept") + '</label>' + T("terms", "under") + '<button class="btn primary" data-rgl-element="checkout.place">' + t(s.stripeMode ? "stripeContinue" : "demoPay") + '</button></form>' + summary() + '</div></section>';
  }
  const orderCard = o => '<div class="order-card">' + A("receipt", esc(o.id), "card-name", o.id) + '<span>' + i18n.date(o.created) + '</span><span>' + esc(paymentLabel(o) || t(o.status)) + '</span><b>' + money(o.total) + '</b></div>';
  function receipt() {
    const o = s.orders.find(x => x.id === r.params.id);
    if (!o) return missing();
    const unsettled = Boolean(o.paymentStatus && o.paymentStatus !== "paid");
    const status = o.paymentStatus ? '<p role="status">' + esc(paymentLabel(o)) + '</p>' : '<p>' + t("demoNote") + '</p>';
    const pay = unsettled ? '<div class="kit-actions"><button class="btn primary" data-pay-order="' + esc(o.id) + '">' +
      t("stripeContinue") + '</button><button class="btn" data-payment-refresh>' + t("stripeRefresh") + '</button></div>' : "";
    const invoice=context.native&&!unsettled?'<div class="kit-actions"><a class="btn" download href="/api/invoices/'+esc(o.id)+'.pdf">'+t("invoicePdf")+'</a><button class="btn" data-invoice="'+esc(o.id)+'">'+t("emailInvoice")+'</button></div>':"";
    return '<section class="wrap page narrow"><div class="eyebrow">' + t("receipt") + '</div><h1>' + t(unsettled ? "stripeOrderReceived" : "thanks") + '</h1><section class="panel"><h2>' + esc(o.id) + '</h2><p>' + i18n.date(o.created) + ' · ' + t(o.status) + '</p>' + o.items.map(x => '<div class="receipt-line"><span>' + esc(x.name) + ' × ' + x.qty + '</span>' + money(x.price * x.qty) + '</div>').join("") + '<div class="total"><b>' + t("sum") + '</b><b>' + money(o.total) + '</b></div>' + status + pay + invoice + A("account", t("goAccount"), "btn") + '</section></section>';
  }
  function account() {
    const {signed, admin, email} = s.identity;
    const signup = r.name === "register";
    const next = query.next === "checkout" ? "checkout" : signup ? "register" : "account";
    const actions = content => '<div class="account-actions">' + content + '</div>';
    let body;
    if (signed && signup) {
      body = '<p>' + t("signupInfo") + '</p><form data-form="register" class="stack">' +
        formInput("name", "name", "text", s.profile?.name || "", 'required minlength="2" autocomplete="name"') +
        '<p class="account-email">' + esc(email) + '</p><button class="btn primary" data-rgl-element="profile.save">' + t("saveProfile") + '</button></form>';
    } else if (signed) {
      const profile = s.profile?.name ? '<h2>' + esc(s.profile.name) + '</h2>' : "";
      const edit = context.native ? T("register", "btn") :
        s.profile ? "" : A("register", t("accountNew"), "btn primary");
      const signout = context.native ? '<button class="btn" data-act="logout">' + t("signout") + '</button>' :
        '<a class="btn" target="_top" href="/signout-with-chatgpt?return_to=' + encodeURIComponent(L("home")) + '">' + t("signout") + '</a>';
      body = '<div class="account-identity">' + profile + '<p>' + t("signed") +
        ' <strong class="account-email">' + esc(email) + '</strong></p></div>' + actions(edit + signout);
      if (context.native && r.name === "account") {
        body += '<form class="stack account-security" data-form="passkey"><h3>' + t("addPasskey") + '</h3>' +
          formInput("password", "password", "password", "", "required autocomplete=current-password") +
          '<button class="btn">' + t("addPasskey") + '</button></form>';
      }
    } else if (context.native) {
      body = '<form data-form="' + (signup ? "signup" : "login") + '" class="stack">' +
        (signup ? formInput("name","name","text","","required minlength=2 maxlength=100 autocomplete=name") : "") +
        formInput("email","email","email","","required autocomplete=email") +
        formInput("password","password","password","",signup ? "required minlength=12 autocomplete=new-password" : "required autocomplete=current-password") +
        '<button class="btn primary">' + t(signup ? "register" : "login") + '</button></form>' +
        '<p><a class="under" href="' + L(signup ? "login" : "register") + (query.next === "checkout" ? "?next=checkout" : "") +
        '">' + t(signup ? "login" : "register") + '</a></p>';
    } else {
      const signin = '<a class="btn primary" target="_top" href="/signin-with-chatgpt?return_to=' +
        encodeURIComponent(L(next)) + '">' + t("authGo") + '</a>';
      body = '<p>' + t("authInfo") + '</p>' + actions(signin + T(signup ? "login" : "register", "btn"));
    }
    const management = admin ? '<nav class="account-management" aria-label="' + esc(t("admin")) + '">' +
      T("admin", "under") + T("editor", "under") + '</nav>' : "";
    const orders = r.name === "account" ? '<section class="account-orders"><h2>' + t("orders") + '</h2>' +
      (s.orders.length ? '<div>' + s.orders.map(orderCard).join("") + '</div>' :
        '<div class="account-orders-empty">' + icon("bag") + '<p>' + t("noOrders") + '</p></div>') + '</section>' : "";
    return '<section class="wrap page narrow account-page"><h1>' + t(r.name) + '</h1><div class="panel account-panel">' +
      body + management + '</div>' + orders + '</section>';
  }
  return {cart, checkout, receipt, account};
}
