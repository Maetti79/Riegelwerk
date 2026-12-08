import {escapeHtml as esc} from "../collection.js";
import {icon} from "../icons.js";
import {checkoutMode, commerceText, currencySelect, internalReturn, passkeyReturnHint, productPrice, quoteRows, validQuote} from "./commerce.js";

const helpLocales = {de:"de-de", en:"en", fr:"fr-fr", it:"it-it", es:"es-es"};

export function shopOrders({asset, context, r, s, query, lang, items, A, T, L, t, money, i18n, formInput, missing, currency, priceLink, matchRoute}) {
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
    const total = atCheckout ?
      '<div class="commerce-totals" data-quote-summary aria-live="polite">' + esc(c("quotePending")) + '</div>' :
      '<div class="total"><b>' + esc(c("subtotal")) + '</b><b>' + (available ? price(subtotal) : "—") + '</b></div>';
    return '<aside class="panel summary"><h2>' + esc(t("checkoutSummary")) + '</h2>' + lines + total + '</aside>';
  }
  function cart() {
    const heading = '<div class="commerce-heading"><h1>' + esc(t("cart")) + '</h1>' + currencySelect(lang,currency,s.commerce?.currencies) + '</div>';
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
  const addressBookEnabled = context.native || s.commerce?.addressBook === true;
  const addressBookLocked = !context.native && s.hostedKeys?.count > 0 && !s.hostedKeys.verified;
  function accountAddresses() {
    const {shipping, billing} = s.profile || {};
    const saved = shipping?.street || billing?.street;
    const empty = esc(t("addressEmpty"));
    function details(label, address) {
      let lines = empty;
      if (address?.street) {
        const country = /^[A-Z]{2}$/.test(address.country) ?
          new Intl.DisplayNames([lang], {type:"region"}).of(address.country) : address.country;
        const city = [address.postal, address.city].filter(Boolean).join(" ");
        lines = [address.name, address.street, city, country].filter(Boolean).map(esc).join("<br>");
      }
      return '<div><dt>' + esc(c(label)) + '</dt><dd>' + lines + '</dd></div>';
    }
    return '<section class="panel account-addresses"><h2>' + esc(t("addresses")) + '</h2>' +
      (saved ? '<dl>' + details("shippingAddress", shipping) + details("billing", billing) + '</dl>' : '<p>' + empty + '</p>') +
      A("addresses", esc(t(saved ? "addressEdit" : "addressAdd")), "btn") + '</section>';
  }
  function addresses() {
    if (!s.identity.signed) return account("addresses");
    if (!addressBookEnabled) return missing();
    if (addressBookLocked) return '<section class="wrap page narrow account-page"><h1>' + esc(t("addresses")) +
      '</h1>' + A("account",esc(c("verifyKey")),"btn primary") + '</section>';
    return '<section class="wrap page narrow account-page"><h1>' + esc(c("addresses")) +
      '</h1><form data-form="addresses" class="stack panel">' + addressBlocks(false) +
      '<div class="kit-actions"><button class="btn primary" type="submit">' + esc(t("save")) + '</button>' +
      T("account","btn") + '</div></form></section>';
  }
  const checkoutReturn = "?next=checkout" + (!context.native && currency === "USD" ? "&amp;currency=USD" : "");
  const customerGate = () => '<section class="wrap page narrow"><h1>' + esc(t("checkout")) +
    '</h1><p>' + esc(t("checkoutLogin")) + '</p><div class="kit-actions"><a class="btn primary" href="' + L("login") + checkoutReturn +
    '">' + esc(t("login")) + '</a><a class="btn" href="' + L("register") + checkoutReturn + '">' +
    esc(t("register")) + '</a></div></section>';
  function checkout() {
    if (!rows.length || !available) return cart();
    const mode = checkoutMode(context);
    const heading = '<h1>' + esc(t("checkout")) + '</h1>';
    if (mode === "preview" || mode === "closed") return '<section class="wrap page">' + heading +
      '<div class="split"><div class="panel stack"><p>' + esc(c(mode==="closed"?"setup":"previewCheckout")) + '</p>' +
      T("cart","btn") + '</div>' + summary() + '</div></section>';
    if (!s.identity.signed) return customerGate();
    const hostedDemo = mode === "demo";
    const stripe = !hostedDemo && s.stripeMode;
    const info = stripe ? t(stripe === "test" ? "stripeTestNote" : "stripeNote") : t("demoNote");
    const button = mode === "live" ? c("pay") : t(stripe ? "stripeContinue" : "demoPay");
    const address = hostedDemo ? '<p>' + esc(c("demoAddress")) + '</p>' :
      formInput("email","email","email",s.identity.email || "",'required autocomplete="email"') + addressBlocks(true);
    const demoVoucher = stripe ? "" : '<div class="kit-actions"><button class="btn" type="button" data-demo-voucher>' +
      esc(c("useDemoVoucher")) + '</button><output data-demo-balance aria-live="polite"></output></div>';
    return '<section class="wrap page">' + heading + '<div class="split"><form class="stack" data-form="checkout">' +
      address + '<div class="commerce-voucher"><label class="field"><span>' + esc(c("voucher")) +
      '</span><input name="voucher" maxlength="80" autocomplete="off" spellcheck="false"></label>' +
      '<button class="btn" type="button" data-quote>' + esc(c("apply")) + '</button></div>' + demoVoucher +
      '<div class="panel commerce-payment"><b>' + esc(t("payment")) + '</b><p>' + esc(t(stripe ? "stripeMethod" : "demoMethod")) +
      '</p><small>' + esc(info) + '</small></div><label class="checkbox"><input type="checkbox" name="terms" required>' +
      esc(hostedDemo ? c("demoConsent") : t("accept")) + '</label>' + T("terms","under") + '<button type="submit" class="btn primary" data-rgl-element="checkout.place" data-place disabled>' +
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
    const code = order.currency || "EUR";
    const demo = !context.native || !order.paymentStatus || order.paymentStatus === "demo";
    const unsettled = !demo && order.paymentStatus !== "paid";
    const status = demo ? t("demoNote") : paymentLabel(order);
    const pay = unsettled && order.paymentStatus !== "canceled" ? '<div class="kit-actions"><button class="btn primary" data-pay-order="' + esc(order.id) + '">' +
      esc(t("stripeContinue")) + '</button><button class="btn" data-payment-refresh>' + esc(t("stripeRefresh")) + '</button></div>' : "";
    const invoice = context.native && !unsettled && order.status !== "canceled" ? '<div class="kit-actions"><a class="btn" download href="/api/invoices/' +
      esc(encodeURIComponent(order.id)) + '.pdf">' + esc(t("invoicePdf")) + '</a><button class="btn" data-invoice="' + esc(order.id) +
      '">' + esc(t("emailInvoice")) + '</button></div>' : "";
    const quote = {...order,currency:code};
    const shipment = order.shipment && (order.shipment.tracking || order.shipment.carrier) ? '<p class="small">' +
      esc([order.shipment.carrier, order.shipment.tracking && t("tracking") + " " + order.shipment.tracking].filter(Boolean).join(" · ")) + '</p>' : "";
    const refund = order.refunded > 0 ? '<div class="receipt-line"><span>' + esc(t("refunded")) + '</span>' + price(-order.refunded,code) + '</div>' : "";
    const totals = validQuote(quote,code) ? quoteRows(quote,lang,money) : '<div class="total"><b>' + esc(t("sum")) + '</b><b>' +
      price(order.total,code) + '</b></div>';
    return '<section class="wrap page narrow"><div class="eyebrow">' + esc(t("receipt")) + '</div><h1>' +
      esc(t(unsettled ? "stripeOrderReceived" : "thanks")) + '</h1><section class="panel"><h2>' + esc(order.id) + '</h2><p>' +
      esc(i18n.date(order.created)) + ' · ' + esc(t(order.status)) + '</p>' + order.items.map(line =>
        '<div class="receipt-line"><span>' + esc(line.name) + ' × ' + line.qty + '</span>' + price(line.price*line.qty,code) + '</div>').join("") +
      totals + refund + shipment + '<p role="status">' + esc(status) + '</p>' + pay + invoice + A("account",esc(t("goAccount")),"btn") + '</section></section>';
  }
  function passwordReset() {
    const email = () => formInput("email","email","email","","required autocomplete=email");
    const password = () => formInput("password","newPassword","password","","required minlength=12 autocomplete=new-password");
    const submit = key => '<button class="btn primary">' + esc(t(key)) + '</button>';
    const mail = s.resetMail === true ? '<form data-form="shopResetMail" class="stack" method="post" action="/api/v1/actions/password.reset.request"><p>' + esc(t("resetIntro")) +
      '</p>' + email() + submit("resetSend") + '</form>' : "";
    const code = '<form data-form="shopResetCode" class="stack" method="post" action="/api/v1/actions/password.reset.complete"><p>' + esc(t("recoveryUse")) + '</p>' + email() +
      formInput("recoveryCode","recoveryCode","text","","required autocomplete=off autocapitalize=none spellcheck=false") +
      password() + submit("resetSave") + '</form>';
    return '<section class="wrap page narrow account-page" data-shop-reset><h1>' + esc(t("forgotPassword")) +
      '</h1><div class="panel account-panel"><div class="stack" data-reset-options>' + mail +
      (mail ? '<details><summary>' + esc(t("recoveryCode")) + '</summary>' + code + '</details>' : code) +
      '</div><form data-form="shopResetToken" class="stack" method="post" action="/api/v1/actions/password.reset.complete" hidden>' + password() + submit("resetSave") +
      '</form></div></section>';
  }
  function recoveryBackup(title) {
    return '<div class="panel account-panel"><h2 id="recovery-title">' + esc(t(title)) +
      '</h2><p id="recovery-instructions">' + esc(t("recoverySave")) +
      '</p><label class="field"><span>' + esc(t("recoveryCode")) +
      '</span><input type="text" readonly autocomplete="off" spellcheck="false" aria-describedby="recovery-instructions"></label>' +
      '<button class="btn primary" type="button" data-code-saved>' + esc(t("recoverySaved")) + '</button></div>';
  }
  function account(protectedRoute) {
    const {signed, email} = s.identity;
    const signup = r.name === "register";
    const shopAuth = !context.native && s.shopAuth === true;
    const next = internalReturn(protectedRoute || query.next,matchRoute,lang);
    const suffix = next !== "account" ? "?next=" + next : "";
    const adminLogin = ["admin","merchant","editor"].includes(next);
    const keyNext = passkeyReturnHint(protectedRoute || query.next, matchRoute, lang, L);
    const accountParams = new URLSearchParams();
    if (keyNext !== "account") accountParams.set("next", keyNext);
    if (currency === "USD") accountParams.set("currency", currency);
    const accountQuery = accountParams.size ? "?" + accountParams : "";
    const accountURL = esc((s.passkeyOrigin || "") + L("account") + accountQuery);
    const directLink = (attribute, visible) => '<a class="btn" ' + attribute + ' target="_blank" rel="noopener noreferrer" href="' +
      accountURL + '"' + (visible ? "" : " hidden") + '>' + esc(t("passkeyOpenAccount")) + '</a>';
    function keyPanel(title,mode,controls) {
      return '<section class="account-security stack" data-passkey-panel="' + mode + '"><h3>' + esc(title) +
        '</h3><div data-passkey-actions' + (controls ? "" : " hidden") + '>' + controls + '</div><p data-passkey-note' +
        (controls ? ' hidden></p>' : '>' + esc(t("passkeyDirect")) + '</p>') + directLink("data-passkey-direct",!controls) + '</section>';
    }
    const actions = content => '<div class="account-actions">' + content + '</div>';
    let body;
    if (signed && signup) {
      body = (shopAuth ? "" : '<p>' + t("signupInfo") + '</p>') + '<form data-form="register" class="stack">' +
        formInput("name", "name", "text", s.profile?.name || "", 'required minlength="2" autocomplete="name"') +
        '<p class="account-email">' + esc(email) + '</p><button class="btn primary" data-rgl-element="profile.save">' + t("saveProfile") + '</button></form>';
    } else if (signed) {
      const profile = s.profile?.name ? '<h2>' + esc(s.profile.name) + '</h2>' : "";
      const edit = context.native || shopAuth ? A("register",t("saveProfile"),"btn") :
        s.profile ? "" : A("register", t("accountNew"), "btn primary");
      const signout = context.native || shopAuth ? '<button class="btn" data-act="logout">' + t("signout") + '</button>' :
        '<a class="btn" target="_top" href="/signout-with-chatgpt?return_to=' + encodeURIComponent(L("home")) + '">' + t("signout") + '</a>';
      body = '<div class="account-identity">' + profile + '<p>' + t("signed") +
        ' <strong class="account-email">' + esc(email) + '</strong></p></div>' + actions(edit + signout);
      if (context.native && r.name === "account" && s.identity.verified === false)
        body += '<div class="rgl-inline-note account-verify"><p>' + esc(t("verifyPending")) + '</p><button type="button" class="btn" data-act="verifyResend">' +
          esc(t("verifyResend")) + '</button></div>';
      if (context.native && r.name === "account" && s.downloads?.length) {
        const until = value => new Intl.DateTimeFormat(lang,{dateStyle:"medium"}).format(new Date(value * 1000));
        body += '<section class="account-downloads stack"><h3>' + esc(c("downloads")) + '</h3><ul class="admin-list">' +
          s.downloads.map(d => '<li class="admin-row"><div class="grow"><b>' + esc(d.name) + '</b><small>' +
            esc(c("downloadLeft").replace("{n}", d.remaining).replace("{date}", until(d.expires))) + ' · ' + esc(d.order) +
            '</small></div>' + (d.remaining > 0 ? '<a class="btn" download href="' + esc(d.url) + '">' + icon("download") + '</a>' : '') + '</li>').join("") +
          '</ul></section>';
      }
      if (context.native && r.name === "account") {
        const controls = '<form class="stack" data-form="passkey">' +
          formInput("password", "password", "password", "", "required autocomplete=current-password") +
          '<button class="btn">' + t("addPasskey") + '</button></form>';
        body += keyPanel(t("addPasskey"),"register",controls);
      }
      if (!context.native && (s.hostedKeys || s.passkeyOrigin) && r.name === "account") {
        const needsKey = s.hostedKeys?.count > 0 && !s.hostedKeys.verified;
        const setup = shopAuth && s.hostedKeys?.ownerSetup === true;
        const setupURL = s.hostedKeys?.setupURL;
        const approval = typeof setupURL === "string" && /^\/[a-z0-9]/i.test(setupURL) && !setupURL.includes("\\")
          ? '<a class="btn primary" target="_top" href="' + esc(setupURL) + '">' + esc(t("ownerSetupGo")) + '</a>' : "";
        const controls = setup ? '<p>' + esc(t("ownerSetupInfo")) + '</p>' + approval :
          s.hostedKeys ? '<div class="kit-actions">' +
          (needsKey ? '<button type="button" class="btn primary" data-act="verifyHostedKey">' + esc(c("verifyKey")) + '</button>' : "") +
          '<button type="button" class="btn" data-act="enrollHostedKey"' + (needsKey ? " disabled" : "") + '>' +
          esc(c("addKey")) + '</button></div>' : "";
        body += keyPanel(c("keySettings"),needsKey ? "verify" : "register",controls);
      }
      if (shopAuth && r.name === "account" && s.recoveryAllowed === true) {
        body += '<details class="account-security"><summary>' + esc(t("recoveryManage")) +
          '</summary><form data-form="shopRecoveryRotate" class="stack" method="post" action="/api/v1/actions/account.recovery.rotate">' +
          '<p>' + esc(t("recoveryRotateInfo")) + '</p>' +
          formInput("password","currentPassword","password","","required autocomplete=current-password") +
          '<button class="btn">' + esc(t("recoveryGenerate")) + '</button></form></details>';
      }
    } else if (context.native || shopAuth) {
      const post = shopAuth ? ' method="post" action="/api/v1/actions/' + (signup ? "account.register" : "account.login") + '"' : "";
      body = '<form data-form="' + (signup ? "signup" : "login") + '" class="stack"' + post + '>' +
        (signup && !shopAuth ? formInput("name","name","text","","required minlength=2 maxlength=100 autocomplete=name") : "") +
        formInput("email","email","email","","required autocomplete=email") +
        formInput("password","password","password","",signup ? "required minlength=12 autocomplete=new-password" : "required autocomplete=current-password") +
        '<button class="btn primary">' + t(signup ? "register" : "login") + '</button></form>' +
        (adminLogin ? "" : '<p><a class="under" href="' + esc(L(signup ? "login" : "register") + (shopAuth ? accountQuery : suffix)) +
        '">' + t(signup ? "login" : "register") + '</a></p>') +
        // The hosted shop resets with a recovery code, the native shop by email.
        (shopAuth || !signup ? '<p><a class="under" href="' + esc(L("reset") + (shopAuth ? accountQuery : "")) + '">' + esc(t("forgotPassword")) + '</a></p>' : "");
    } else {
      const signin = '<a class="btn primary" target="_top" href="/signin-with-chatgpt?return_to=' +
        encodeURIComponent(priceLink(next)) + '">' + t("authGo") + '</a>';
      const other = signup ? "login" : "register";
      const returnQuery = next === "account" ? "" : (currency === "USD" ? "&amp;" : "?") + "next=" + next;
      const switchForm = '<a class="btn" href="' + esc(priceLink(other)) + returnQuery + '">' + esc(t(other)) + '</a>';
      const direct = r.name === "account" && s.passkeyOrigin ? directLink("data-account-direct",false) : "";
      body = '<p>' + t("authInfo") + '</p>' + actions(signin + (adminLogin ? "" : switchForm) + direct);
    }
    if (!context.native && !shopAuth && s.chatgptAuth === true && ["account","login","register"].includes(r.name)) {
      body += '<p><a class="under" target="_blank" rel="noopener noreferrer" href="https://help.openai.com/' +
        (helpLocales[lang] || "en") + '/articles/4936828-resetting-or-changing-your-chatgpt-password">' +
        esc(t("forgotPassword")) + '</a></p>';
    }
    const savedAddresses = r.name === "account" && signed && addressBookEnabled && !addressBookLocked ? accountAddresses() : "";
    const orders = r.name === "account" ? '<section class="account-orders"><h2>' + t("orders") + '</h2>' +
      (s.orders.length ? '<div>' + s.orders.map(orderCard).join("") + '</div>' :
        '<div class="account-orders-empty">' + icon("bag") + '<p>' + t("noOrders") + '</p></div>') + '</section>' : "";
    return '<section class="wrap page narrow account-page"><h1>' + t(protectedRoute ? "login" : r.name) + '</h1><div class="panel account-panel">' +
      body + '</div>' + savedAddresses + orders + '</section>';
  }
  return {cart, checkout, receipt, account, addresses, passwordReset, recoveryBackup};
}
