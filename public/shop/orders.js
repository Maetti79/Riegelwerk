import {escapeHtml as esc} from "../collection.js";
import {icon} from "../icons.js";
import {checkoutMode, commerceText, currencySelect, internalReturn, productPrice, quoteRows, validQuote} from "./commerce.js";

export function shopOrders({asset, context, r, s, query, lang, items, A, T, L, t, money, i18n, formInput, missing, currency, matchRoute}) {
  const c = key => commerceText(lang,key);
  const rows = Object.entries(s.cart || {}).map(([id,qty]) => {
    const p = items.find(product => product.id === id);
    return {id,qty,p,cents:productPrice(p,currency)};
  });
  const available = rows.every(row => row.cents !== null);
  const formatRow = row => row.cents === null ? esc(c("noPrice")) : esc(money(row.cents * row.qty));
  const price = (value,code) => esc(money(value, code));
  function summary(atCheckout = false) {
    const lines = rows.map(row => '<div class="receipt-line"><span>' + esc(row.p?.name || t("unavailable")) +
      ' × ' + row.qty + '</span><b>' + formatRow(row) + '</b></div>').join("");
    const subtotal = rows.reduce((sum,row) => sum + (row.cents ?? 0)*row.qty,0);
    const total = atCheckout && context.native ?
      '<div class="commerce-totals" data-quote-summary aria-live="polite">' + esc(c("quotePending")) + '</div>' :
      '<div class="total"><b>' + esc(c("subtotal")) + '</b><b>' + (available ? price(subtotal) : "—") + '</b></div>';
    return '<aside class="panel summary"><h2>' + esc(t("checkoutSummary")) + '</h2>' + lines + total + '</aside>';
  }
  function cart() {
    const heading = '<div class="commerce-heading"><h1>' + esc(t("cart")) + '</h1>' + currencySelect(lang,currency) + '</div>';
    if (!rows.length) return '<section class="wrap page">' + heading + '<div class="empty">' + icon("bag") + '<h2>' +
      esc(t("empty")) + '</h2>' + A("catalog",esc(t("shopAgain")),"btn primary") + '</div></section>';
    const lines = rows.map(row => {
      const {id,qty,p} = row;
      const button = (n,label,body) => '<button data-rgl-element="cart.' + (n<qty ? "decrease" : "increase") +
        '" aria-label="' + esc(t(label)) + '" data-id="' + esc(id) + '" data-qty="' + n + '"' +
        (n > 99 ? " disabled" : "") + '>' + body + '</button>';
      return '<div class="cart-row">' + (p ? '<img src="' + esc(asset(p.image)) + '" alt="">' : "") +
        '<div class="grow">' + (p ? A("product",esc(p.name),"card-name",p.id) : esc(t("unavailable"))) +
        '<p>' + esc(p?.kind?.[lang] || p?.kind?.en || "") + '</p><button class="text-btn" data-rgl-element="cart.remove" data-qty="0" data-id="' +
        esc(id) + '">' + esc(t("remove")) + '</button></div><div class="stepper">' + button(qty-1,"minus","−") +
        '<span>' + qty + '</span>' + button(qty+1,"plus","+") + '</div><b>' + formatRow(row) + '</b></div>';
    }).join("");
    return '<section class="wrap page">' + heading + '<div class="split"><div>' + lines + '</div><div>' + summary() +
      (available ? A("checkout",esc(t("continue")),"btn primary full") : '<p class="commerce-note">' + esc(c("noPrice")) +
        '</p>') + '</div></div></section>';
  }
  function addressFields(prefix, address, billing = false) {
    const defaults = s.commerce?.countries?.length ? s.commerce.countries : ["DE","AT","NL"];
    const auto = billing ? "billing" : "shipping";
    const field = (key,type,min,max,complete) => formInput(prefix+key,key,type,address?.[key] || "",
      'required minlength="' + min + '" maxlength="' + max + '" autocomplete="' + auto + ' ' + complete + '"');
    const countries = defaults;
    if (billing) {
      // A billing address may differ from the shipping destination.
      return field("name","text",2,100,"name") + field("street","text",3,150,"street-address") +
        '<div class="fields-two">' + field("postal","text",2,12,"postal-code") + field("city","text",2,90,"address-level2") + '</div>' +
        formInput(prefix+"country","country","text",address?.country || defaults[0], 'required maxlength="2" pattern="[A-Za-z]{2}" autocomplete="billing country" placeholder="DE" autocapitalize="characters"');
    }
    const display = new Intl.DisplayNames([lang],{type:"region"});
    return field("name","text",2,100,"name") + field("street","text",3,150,"street-address") +
      '<div class="fields-two">' + field("postal","text",2,12,"postal-code") + field("city","text",2,90,"address-level2") + '</div>' +
      '<label class="field"><span>' + esc(t("country")) + '</span><select name="' + esc(prefix) + 'country" autocomplete="shipping country">' +
      countries.filter(code=>/^[A-Z]{2}$/.test(code)).map(code=>'<option value="' + code + '"' +
        (address?.country === code ? " selected" : "") + '>' + esc(display.of(code)) + '</option>').join("") + '</select></label>';
  }
  function addressBlocks(checkout) {
    const shipping = s.profile?.shipping || {name:s.profile?.name}, billing = s.profile?.billing;
    const same = !billing || ["name","street","city","postal","country"].every(key=>billing[key]===shipping[key]);
    return '<fieldset class="commerce-address stack"><legend>' + esc(c("shippingAddress")) + '</legend>' +
      addressFields(checkout ? "" : "shipping.",shipping) + '</fieldset>' +
      '<label class="checkbox"><input type="checkbox" name="sameBilling" data-billing-toggle' + (same?" checked":"") + '>' +
      esc(c("same")) + '</label><fieldset class="commerce-address stack" data-billing-fields' + (same?" hidden disabled":"") +
        '><legend>' + esc(c("billing")) + '</legend>' + addressFields("billing.",billing || shipping,true) + '</fieldset>';
  }
  function addresses() {
    if (!s.identity.signed || !context.native) return account("addresses");
    return '<section class="wrap page narrow account-page"><h1>' + esc(c("addresses")) +
      '</h1><form data-form="addresses" class="stack panel">' + addressBlocks(false) +
      '<div class="kit-actions"><button class="btn primary" type="submit">' + esc(t("saveProfile")) + '</button>' +
      T("account","btn") + '</div></form></section>';
  }
  const customerGate = () => '<section class="wrap page narrow"><h1>' + esc(t("checkout")) +
    '</h1><p>' + esc(t("checkoutLogin")) + '</p><div class="kit-actions"><a class="btn primary" href="' + L("login") +
    '?next=checkout">' + esc(t("login")) + '</a><a class="btn" href="' + L("register") + '?next=checkout">' +
    esc(t("register")) + '</a></div></section>';
  function checkout() {
    if (!rows.length || !available) return cart();
    const mode = checkoutMode(context);
    const heading = '<h1>' + esc(t("checkout")) + '</h1>';
    if (mode === "preview" || mode === "closed") return '<section class="wrap page">' + heading +
      '<div class="split"><div class="panel stack"><p>' + esc(c(mode==="closed"?"setup":"previewCheckout")) + '</p>' +
      T("cart","btn") + '</div>' + summary() + '</div></section>';
    if (!s.identity.signed) return customerGate();
    const info = s.stripeMode ? t(s.stripeMode === "test" ? "stripeTestNote" : "stripeNote") : t("demoNote");
    const button = mode === "live" ? c("pay") : t(s.stripeMode ? "stripeContinue":"demoPay");
    return '<section class="wrap page">' + heading + '<div class="split"><form class="stack" data-form="checkout">' +
      formInput("email","email","email",s.identity.email || "",'required autocomplete="email"') +
      addressBlocks(true) + '<div class="commerce-voucher"><label class="field"><span>' + esc(c("voucher")) +
      '</span><input name="voucher" maxlength="80" autocomplete="off" spellcheck="false"></label>' +
      '<button class="btn" type="button" data-quote>' + esc(c("apply")) + '</button></div>' +
      '<div class="panel commerce-payment"><b>' + esc(t("payment")) + '</b><p>' + esc(s.stripeMode ? t("stripeMethod") : t("demoMethod")) +
      '</p><small>' + esc(info) + '</small></div><label class="checkbox"><input type="checkbox" name="terms" required>' +
      esc(t("accept")) + '</label>' + T("terms","under") + '<button type="submit" class="btn primary" data-rgl-element="checkout.place" data-place disabled>' +
      esc(button) + '</button></form>' + summary(true) + '</div></section>';
  }
  function paymentLabel(order) {
    return order.paymentStatus ? t("stripeState_" + order.paymentStatus) : "";
  }
  const orderCard = o => '<div class="order-card">' + A("receipt",esc(o.id),"card-name",o.id) +
    '<span>' + esc(i18n.date(o.created)) + '</span><span>' + esc(paymentLabel(o) || t(o.status)) +
    '</span><b>' + price(o.total,o.currency || "EUR") + '</b></div>';
  function receipt() {
    const order = s.orders.find(x=>x.id===r.params.id);
    if (!order) return missing();
    const code = order.currency || "EUR", unsettled = Boolean(order.paymentStatus && order.paymentStatus !== "paid");
    const status = order.paymentStatus ? paymentLabel(order) : t("demoNote");
    const pay = unsettled && order.paymentStatus !== "canceled" ? '<div class="kit-actions"><button class="btn primary" data-pay-order="' + esc(order.id) + '">' +
      esc(t("stripeContinue")) + '</button><button class="btn" data-payment-refresh>' + esc(t("stripeRefresh")) + '</button></div>' : "";
    const invoice = context.native && !unsettled ? '<div class="kit-actions"><a class="btn" download href="/api/invoices/' +
      esc(encodeURIComponent(order.id)) + '.pdf">' + esc(t("invoicePdf")) + '</a><button class="btn" data-invoice="' + esc(order.id) +
      '">' + esc(t("emailInvoice")) + '</button></div>' : "";
    const quote = {...order,currency:code};
    const totals = validQuote(quote,code) ? quoteRows(quote,lang,money) : '<div class="total"><b>' + esc(t("sum")) + '</b><b>' +
      price(order.total,code) + '</b></div>';
    return '<section class="wrap page narrow"><div class="eyebrow">' + esc(t("receipt")) + '</div><h1>' +
      esc(t(unsettled ? "stripeOrderReceived" : "thanks")) + '</h1><section class="panel"><h2>' + esc(order.id) + '</h2><p>' +
      esc(i18n.date(order.created)) + ' · ' + esc(t(order.status)) + '</p>' + order.items.map(line =>
        '<div class="receipt-line"><span>' + esc(line.name) + ' × ' + line.qty + '</span>' + price(line.price*line.qty,code) + '</div>').join("") +
      totals + '<p role="status">' + esc(status) + '</p>' + pay + invoice + A("account",esc(t("goAccount")),"btn") + '</section></section>';
  }
  function account(protectedRoute) {
    const {signed, admin, email} = s.identity;
    const signup = r.name === "register";
    const next = internalReturn(protectedRoute || query.next,matchRoute,lang);
    const suffix = next !== "account" ? "?next=" + next : "";
    const adminLogin = ["admin","merchant","editor"].includes(next);
    const actions = content => '<div class="account-actions">' + content + '</div>';
    let body;
    if (signed && signup) {
      body = '<p>' + t("signupInfo") + '</p><form data-form="register" class="stack">' +
        formInput("name", "name", "text", s.profile?.name || "", 'required minlength="2" autocomplete="name"') +
        '<p class="account-email">' + esc(email) + '</p><button class="btn primary" data-rgl-element="profile.save">' + t("saveProfile") + '</button></form>';
    } else if (signed) {
      const profile = s.profile?.name ? '<h2>' + esc(s.profile.name) + '</h2>' : "";
      const edit = context.native ? A("register",t("saveProfile"),"btn") :
        s.profile ? "" : A("register", t("accountNew"), "btn primary");
      const signout = context.native ? '<button class="btn" data-act="logout">' + t("signout") + '</button>' :
        '<a class="btn" target="_top" href="/signout-with-chatgpt?return_to=' + encodeURIComponent(L("home")) + '">' + t("signout") + '</a>';
      body = '<div class="account-identity">' + profile + '<p>' + t("signed") +
        ' <strong class="account-email">' + esc(email) + '</strong></p></div>' + actions(edit + (context.native ? A("addresses",c("addresses"),"btn") : "") + signout);
      if (context.native && r.name === "account") {
        body += '<form class="stack account-security" data-form="passkey"><h3>' + t("addPasskey") + '</h3>' +
          formInput("password", "password", "password", "", "required autocomplete=current-password") +
          '<button class="btn">' + t("addPasskey") + '</button></form>';
      }
      if (!context.native && s.hostedKeys && r.name === "account") {
        const needsKey = s.hostedKeys.count > 0 && !s.hostedKeys.verified;
        body += '<section class="account-security stack"><h3>' + esc(c("keySettings")) + '</h3><div class="kit-actions">' +
          (needsKey ? '<button type="button" class="btn primary" data-act="verifyHostedKey">' + esc(c("verifyKey")) + '</button>' : "") +
          '<button type="button" class="btn" data-act="enrollHostedKey"' + (needsKey ? " disabled" : "") + '>' +
          esc(c("addKey")) + '</button></div></section>';
      }
    } else if (context.native) {
      body = '<form data-form="' + (signup ? "signup" : "login") + '" class="stack">' +
        (signup ? formInput("name","name","text","","required minlength=2 maxlength=100 autocomplete=name") : "") +
        formInput("email","email","email","","required autocomplete=email") +
        formInput("password","password","password","",signup ? "required minlength=12 autocomplete=new-password" : "required autocomplete=current-password") +
        '<button class="btn primary">' + t(signup ? "register" : "login") + '</button></form>' +
        (adminLogin ? "" : '<p><a class="under" href="' + L(signup ? "login" : "register") + suffix +
        '">' + t(signup ? "login" : "register") + '</a></p>');
    } else {
      const signin = '<a class="btn primary" target="_top" href="/signin-with-chatgpt?return_to=' +
        encodeURIComponent(L(next)) + '">' + t("authGo") + '</a>';
      body = '<p>' + t("authInfo") + '</p>' + actions(signin + (adminLogin ? "" : T(signup ? "login" : "register", "btn")));
    }
    const management = admin ? '<nav class="account-management" aria-label="' + esc(t("admin")) + '">' +
      T("admin", "under") + T("editor", "under") + '</nav>' : "";
    const orders = r.name === "account" ? '<section class="account-orders"><h2>' + t("orders") + '</h2>' +
      (s.orders.length ? '<div>' + s.orders.map(orderCard).join("") + '</div>' :
        '<div class="account-orders-empty">' + icon("bag") + '<p>' + t("noOrders") + '</p></div>') + '</section>' : "";
    return '<section class="wrap page narrow account-page"><h1>' + t(protectedRoute ? "login" : r.name) + '</h1><div class="panel account-panel">' +
      body + management + '</div>' + orders + '</section>';
  }
  return {cart, checkout, receipt, account, addresses};
}
