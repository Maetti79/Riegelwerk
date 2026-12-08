import {escapeHtml as esc} from "../collection.js";

const languages = ["de", "en", "fr", "it", "es"];
const copy = {
  keySettings: ["Sicherheitsschlüssel", "Security keys", "Clés de sécurité", "Chiavi di sicurezza", "Llaves de seguridad"],
  addKey: ["Passkey oder Sicherheitsschlüssel hinzufügen", "Add a passkey or security key", "Ajouter une clé d’accès ou de sécurité", "Aggiungi una passkey o una chiave di sicurezza", "Añadir una clave de acceso o de seguridad"],
  verifyKey: ["Sicherheitsschlüssel bestätigen", "Verify a security key", "Vérifier une clé de sécurité", "Verifica una chiave di sicurezza", "Verificar una llave de seguridad"],
  noVat: ["Umsatzsteuer wird nicht ausgewiesen.", "VAT is not charged.", "La TVA n’est pas facturée.", "L’IVA non viene addebitata.", "No se aplica IVA."],
  taxIncluded: ["Enthaltene MwSt.", "VAT included", "TVA incluse", "IVA inclusa", "IVA incluido"],
  loadingFailure: ["Die Oberfläche konnte nicht geladen werden. Bitte lade die Seite erneut.", "The interface could not be loaded. Please reload the page.", "L’interface n’a pas pu être chargée. Rechargez la page.", "Impossibile caricare l’interfaccia. Ricarica la pagina.", "No se pudo cargar la interfaz. Vuelve a cargar la página."],
  tourHome: ["Von hier erreichst du die Kollektion und die vorgestellten Produkte.", "Open the collection or a featured product from here.", "Accédez à la collection ou aux articles à la une.", "Accedi alla collezione o ai prodotti in evidenza.", "Abre la colección o uno de los productos destacados."],
  tourSearch: ["Suche nach Produktname, Material oder Kategorie.", "Search by product, material or category.", "Recherchez un article, un matériau ou une catégorie.", "Cerca per prodotto, materiale o categoria.", "Busca por producto, material o categoría."],
  tourCatalog: ["Filtere nach Kategorie, sortiere nach Preis und wechsle zwischen Karten und Tabelle.", "Filter by category, sort by price and switch between cards and table.", "Filtrez par catégorie, triez par prix et choisissez les cartes ou le tableau.", "Filtra per categoria, ordina per prezzo e passa da schede a tabella.", "Filtra por categoría, ordena por precio y cambia entre tarjetas y tabla."],
  tourAdd: ["Wähle die Menge für den Warenkorb.", "Choose the quantity to add to your basket.", "Choisissez la quantité à ajouter au panier.", "Scegli la quantità da aggiungere al carrello.", "Elige la cantidad que quieres añadir a la cesta."],
  tourCart: ["Öffne den Warenkorb. Vor der Bestellung meldest du dich an oder registrierst dich.", "Open your basket. Sign in or register before placing an order.", "Ouvrez le panier. Connectez-vous ou inscrivez-vous avant de commander.", "Apri il carrello. Accedi o registrati prima di ordinare.", "Abre la cesta. Accede o regístrate antes de realizar el pedido."],
  tourFooter: ["Im Footer findest du Hilfe und rechtliche Informationen.", "Find help and legal information in the footer.", "Retrouvez l’aide et les informations légales en bas de page.", "In fondo alla pagina trovi assistenza e informazioni legali.", "En el pie de página encontrarás ayuda e información legal."],
  currency: ["Währung", "Currency", "Devise", "Valuta", "Moneda"],
  noPrice: ["In dieser Währung nicht erhältlich", "Unavailable in this currency", "Indisponible dans cette devise", "Non disponibile in questa valuta", "No disponible en esta moneda"],
  addresses: ["Meine Adressen", "My addresses", "Mes adresses", "I miei indirizzi", "Mis direcciones"],
  billing: ["Rechnungsadresse", "Billing address", "Adresse de facturation", "Indirizzo di fatturazione", "Dirección de facturación"],
  shippingAddress: ["Lieferadresse", "Shipping address", "Adresse de livraison", "Indirizzo di consegna", "Dirección de envío"],
  same: ["Rechnungsadresse entspricht der Lieferadresse", "Use the shipping address for billing", "Utiliser l’adresse de livraison pour la facturation", "Usa l’indirizzo di consegna per la fatturazione", "Usar la dirección de envío para la facturación"],
  voucher: ["Wertgutschein", "Gift voucher", "Chèque-cadeau", "Buono regalo", "Vale regalo"],
  useDemoVoucher: ["Demogutschein verwenden", "Use demo voucher", "Utiliser le chèque-cadeau de démonstration", "Usa il buono demo", "Usar el vale de demostración"],
  demoBalance: ["Verfügbares Demoguthaben", "Available demo credit", "Crédit de démonstration disponible", "Credito demo disponibile", "Saldo de demostración disponible"],
  demoSpent: ["Dein Demoguthaben ist aufgebraucht. Du kannst die Testbestellung auch ohne Gutschein abschließen.", "Your demo credit has been used up. You can still place a test order without a voucher.", "Votre crédit de démonstration est épuisé. Vous pouvez passer la commande test sans chèque-cadeau.", "Il credito demo è esaurito. Puoi completare l’ordine di prova senza buono.", "Has agotado tu saldo de demostración. Puedes completar el pedido de prueba sin un vale."],
  demoAddress: ["Für diese Testbestellung ist keine Adresseingabe nötig.", "You can place this test order without entering an address.", "Vous pouvez passer cette commande test sans saisir d’adresse.", "Puoi effettuare questo ordine di prova senza inserire un indirizzo.", "Puedes realizar este pedido de prueba sin introducir una dirección."],
  demoConsent: ["Ich möchte eine unverbindliche Testbestellung aufgeben.", "I want to place a non-binding test order.", "Je souhaite passer une commande test sans engagement.", "Voglio effettuare un ordine di prova senza impegno.", "Quiero realizar un pedido de prueba sin compromiso."],
  apply: ["Anwenden", "Apply", "Appliquer", "Applica", "Aplicar"],
  subtotal: ["Warenwert", "Items subtotal", "Sous-total des articles", "Subtotale articoli", "Subtotal de artículos"],
  shipping: ["Versand", "Shipping", "Livraison", "Spedizione", "Envío"],
  credit: ["Gutscheinguthaben", "Voucher credit", "Crédit du chèque-cadeau", "Credito del buono", "Saldo del vale"],
  due: ["Zu zahlen", "Amount due", "Montant à payer", "Totale da pagare", "Total a pagar"],
  paidVoucher: ["Mit Gutschein bestellen", "Place order with voucher", "Commander avec le chèque-cadeau", "Ordina con il buono", "Hacer el pedido con el vale"],
  pay: ["Zahlungspflichtig bestellen", "Order and pay", "Commander et payer", "Ordina e paga", "Comprar y pagar"],
  quotePending: ["Betrag wird berechnet …", "Calculating your total…", "Calcul du total…", "Calcolo del totale…", "Calculando el total…"],
  review: ["Betrag aktualisieren", "Update total", "Actualiser le total", "Aggiorna il totale", "Actualizar el total"],
  quoteChanged: ["Der Betrag hat sich geändert. Bitte prüfe die neue Summe.", "The amount changed. Please review the new total.", "Le montant a changé. Vérifiez le nouveau total.", "L’importo è cambiato. Controlla il nuovo totale.", "El importe ha cambiado. Revisa el nuevo total."],
  voucherInvalid: ["Dieser Gutschein kann für den Warenkorb nicht eingelöst werden.", "This voucher cannot be used with this basket.", "Ce chèque-cadeau ne peut pas être utilisé pour ce panier.", "Questo buono non è utilizzabile per il carrello.", "Este vale no se puede usar con esta cesta."],
  preview: ["Shop-Vorschau · Es werden keine echten Zahlungen ausgelöst.", "Shop preview · No real payments are taken.", "Aperçu de la boutique · Aucun paiement réel.", "Anteprima del negozio · Nessun pagamento reale.", "Vista previa de la tienda · No se realizan pagos reales."],
  previewCheckout: ["Diese Vorschau zeigt den Bestellablauf. Hier kannst du keine verbindliche Bestellung aufgeben.", "This preview shows the checkout flow. Purchases are unavailable here.", "Cet aperçu présente le parcours de commande. Les achats y sont désactivés.", "Questa anteprima mostra la procedura di acquisto. Gli ordini sono disattivati.", "Esta vista previa muestra el proceso de compra. Los pedidos están desactivados."],
  setup: ["Der Händler hat den Verkauf noch nicht freigegeben.", "The merchant has not opened checkout yet.", "Le commerçant n’a pas encore ouvert les ventes.", "Il venditore non ha ancora attivato gli acquisti.", "El vendedor aún no ha activado las compras."],
  technicalStorage: ["Technisch benötigter Speicher", "Essential storage", "Stockage nécessaire", "Archiviazione necessaria", "Almacenamiento necesario"],
  essentialCookie: ["Der Shop verwendet eine Sitzungskennung für Warenkorb und Anmeldung. Die gewählte Sprache und das gewählte Farbschema können im Browser gespeichert werden.", "The shop uses a session identifier for your basket and sign-in. Your selected language and colour scheme may be saved in your browser.", "La boutique utilise un identifiant de session pour le panier et la connexion. La langue et le thème choisis peuvent être mémorisés dans le navigateur.", "Il negozio usa un identificatore di sessione per il carrello e l’accesso. La lingua e il tema scelti possono essere memorizzati nel browser.", "La tienda utiliza un identificador de sesión para la cesta y el acceso. El navegador puede guardar el idioma y el tema seleccionados."],
  noTracking: ["Der Shop setzt keine optionalen Analyse- oder Werbe-Cookies. Stripe öffnet sich erst beim Aufrufen der externen Zahlungsseite.", "The shop sets no optional analytics or advertising cookies. Stripe opens only when you proceed to its hosted payment page.", "La boutique n’utilise aucun cookie publicitaire ou d’analyse facultatif. Stripe ne s’ouvre que lorsque vous accédez à sa page de paiement.", "Il negozio non usa cookie facoltativi di analisi o pubblicità. Stripe si apre solo quando si accede alla sua pagina di pagamento.", "La tienda no usa cookies opcionales de análisis o publicidad. Stripe solo se abre al acceder a su página de pago."],
  vatNumber: ["USt-IdNr.", "VAT ID", "Numéro de TVA", "Partita IVA", "Número de IVA"],
  soldOut: ["Ausverkauft", "Sold out", "Épuisé", "Esaurito", "Agotado"],
  lowStock: ["Nur noch {n} verfügbar", "Only {n} left", "Plus que {n} en stock", "Solo {n} disponibili", "Solo quedan {n}"],
  digitalItem: ["Digitaler Download", "Digital download", "Téléchargement numérique", "Download digitale", "Descarga digital"],
  downloads: ["Meine Downloads", "My downloads", "Mes téléchargements", "I miei download", "Mis descargas"],
  downloadLeft: ["{n} Downloads übrig, gültig bis {date}", "{n} downloads left, valid until {date}", "{n} téléchargements restants, valables jusqu’au {date}", "{n} download rimasti, validi fino al {date}", "{n} descargas restantes, válidas hasta el {date}"],
  fileUploaded: ["Datei hochgeladen. Speichere das Produkt, um sie zu verwenden.", "File uploaded. Save the product to use it.", "Fichier téléversé. Enregistrez le produit pour l’utiliser.", "File caricato. Salva il prodotto per usarlo.", "Archivo subido. Guarda el producto para usarlo."],
  scope: ["Dieser API-Schlüssel hat dafür keine Berechtigung.", "This API key does not have permission for that.", "Cette clé d’API n’a pas cette autorisation.", "Questa chiave API non ha questa autorizzazione.", "Esta clave de API no tiene ese permiso."],
  keyLimit: ["Es gibt schon 20 aktive Schlüssel. Widerrufe zuerst einen.", "There are already 20 active keys. Revoke one first.", "Il existe déjà 20 clés actives. Révoquez-en une d’abord.", "Esistono già 20 chiavi attive. Revocane prima una.", "Ya hay 20 claves activas. Revoca una primero."],
  stepUp: ["Bitte bestätige zuerst dein Passwort.", "Please confirm your password first.", "Veuillez d’abord confirmer votre mot de passe.", "Conferma prima la tua password.", "Confirma primero tu contraseña."],
  stepUpCanceled: ["Nicht bestätigt, nichts wurde geändert.", "Not confirmed; nothing was changed.", "Non confirmé, rien n’a été modifié.", "Non confermato, nulla è stato modificato.", "Sin confirmar; no se ha cambiado nada."],
  tokenInvalid: ["Der Link ist ungültig oder abgelaufen. Fordere einen neuen an.", "The link is invalid or has expired. Request a new one.", "Le lien est invalide ou a expiré. Demandez-en un nouveau.", "Il link non è valido o è scaduto. Richiedine uno nuovo.", "El enlace no es válido o ha caducado. Solicita uno nuevo."],
  orderState: ["In diesem Status geht das nicht mehr.", "This is no longer possible in the order's current state.", "Ce n’est plus possible dans l’état actuel de la commande.", "Non è più possibile nello stato attuale dell’ordine.", "Ya no es posible en el estado actual del pedido."],
  nothingToRefund: ["Es ist nichts mehr zu erstatten.", "There is nothing left to refund.", "Il ne reste rien à rembourser.", "Non resta nulla da rimborsare.", "No queda nada por reembolsar."],
  outOfStock: ["Nicht mehr genug auf Lager.", "Not enough left in stock.", "Stock insuffisant.", "Scorte insufficienti.", "No quedan suficientes existencias."],
  checkoutCountry: ["Für dieses Lieferland ist keine Bestellung möglich.", "Shipping is unavailable for this country.", "La livraison n’est pas disponible pour ce pays.", "La spedizione non è disponibile per questo paese.", "No hay envío disponible para este país."]
};
export function commerceText(lang, key) {
  return copy[key]?.[Math.max(0, languages.indexOf(lang))] ?? key;
}
export function storefrontCurrency(state, query, native) {
  const preferred = native ? state.currency : query?.currency || state.currency;
  const wanted = preferred || state.commerce?.currency;
  const enabled = native && Array.isArray(state.commerce?.currencies) ? state.commerce.currencies : ["EUR","USD"];
  return enabled.includes(wanted) ? wanted : enabled.includes("EUR") ? "EUR" : enabled[0];
}
export function productPrice(product, currency) {
  const value = currency === "USD" ? product?.usdPrice : currency === "EUR" || !currency ? product?.price : product?.prices?.[currency];
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}
// Stock note for a product card or page; empty when stock is unlimited or ample.
export function stockNote(product, lang) {
  if (!Number.isSafeInteger(product?.stock)) return "";
  if (product.stock <= 0) return commerceText(lang,"soldOut");
  return product.stock <= 5 ? commerceText(lang,"lowStock").replace("{n}", product.stock) : "";
}
export function currencySelect(lang, currency, enabled) {
  const list = Array.isArray(enabled) && enabled.length ? enabled : ["EUR","USD"];
  return '<label class="commerce-currency"><span>' + esc(commerceText(lang,"currency")) +
    '</span><select data-currency>' + list.map(code => '<option' + (currency === code ? " selected" : "") +
    ' value="' + code + '">' + code + '</option>').join("") + '</select></label>';
}
const returnRoutes = ["checkout","admin","merchant","editor","addresses"];
export function internalReturn(name, match, lang) {
  if (returnRoutes.includes(name)) return name;
  if (typeof name === "string" && /^\/[a-z]{2}\/[a-z-]+$/.test(name) && match) {
    const route = match(name);
    if (route?.lang === lang && returnRoutes.includes(route.name)) return route.name;
  }
  return "account";
}
// Keep the receipt id when a device must be confirmed before a private page opens.
export function passkeyReturnHint(hint, match, lang, link) {
  if (hint === "register") return hint;
  if (typeof hint === "string" && hint.startsWith("/")) {
    const page = match(hint);
    if (page?.lang === lang && page.name === "receipt") return link("receipt", page.params.id);
  }
  return internalReturn(hint, match, lang);
}
export function checkoutMode(ctx) {
  if (!ctx.native) return ctx.state.commerce?.demoCheckout === true ? "demo" : "preview";
  if (ctx.state.stripeMode === "live") return ctx.state.commerce?.checkoutEnabled === true ? "live" : "closed";
  return "test";
}
export function validQuote(q, currency) {
  return q?.currency === currency && ["subtotal","shipping","discount","total"].every(k => Number.isSafeInteger(q[k]) && q[k] >= 0)
    && q.subtotal + q.shipping - q.discount === q.total;
}
export function quoteRows(quote, lang, money) {
  const row = (key, cents) => '<div class="receipt-line"><span>' + esc(commerceText(lang,key)) + '</span><span>' +
    esc(money(cents,quote.currency)) + '</span></div>';
  // Several tax classes show one line per rate, as on the invoice.
  const rates = Array.isArray(quote.taxes) ? quote.taxes.filter(t => Number.isSafeInteger(t.tax) && t.tax > 0) : [];
  const tax = quote.taxMode === "inclusive_vat" && rates.length > 1 ? rates.map(t => '<div class="receipt-line"><span>' +
      esc(commerceText(lang,"taxIncluded") + " " + (t.rateBps / 100).toLocaleString(lang) + " %") + '</span><span>' + esc(money(t.tax,quote.currency)) + '</span></div>').join("") :
    quote.taxMode === "inclusive_vat" && Number.isSafeInteger(quote.tax) && quote.tax >= 0 ?
    row("taxIncluded",quote.tax) : quote.taxMode === "small_business" ? '<p class="small muted">' + esc(commerceText(lang,"noVat")) + '</p>' : "";
  return row("subtotal",quote.subtotal) + row("shipping",quote.shipping) + tax +
    (quote.discount ? row("credit",-quote.discount) : "") + '<div class="total"><b>' + esc(commerceText(lang,"due")) +
    '</b><b>' + esc(money(quote.total,quote.currency)) + '</b></div>';
}
// Contact details from the merchant settings, plus a form in the native shop.
export function contactPage({r,s,lang,t,native}) {
  const commerce = s.commerce || {};
  const paragraphs = value => String(value || "").trim().split(/\n\s*\n/).filter(Boolean)
    .map(p => '<p>' + esc(p).replace(/\r?\n/g,"<br>") + '</p>').join("");
  const mail = commerce.email ? '<p><a class="under" href="mailto:' + esc(encodeURIComponent(commerce.email).replace("%40","@")) + '">' + esc(commerce.email) + '</a></p>' : "";
  const address = commerce.company ? '<address><strong>' + esc(commerce.company) + '</strong>' + paragraphs(commerce.address) + mail + '</address>' : mail;
  const field = (name, label, attrs) => '<label class="field"><span>' + esc(t(label)) + '</span><input name="' + name + '" ' + attrs + '></label>';
  const form = native ? '<form data-form="contact" class="stack contact-form">' + field("name","name",'required minlength="2" maxlength="100" autocomplete="name"') +
    field("email","email",'type="email" required maxlength="254" autocomplete="email"') +
    '<label class="field"><span>' + esc(t("contactMessage")) + '</span><textarea name="message" required minlength="10" maxlength="4000" rows="6"></textarea></label>' +
    '<label class="contact-trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>' +
    '<p class="small muted">' + esc(t("contactPrivacy")) + '</p><button class="btn primary">' + esc(t("contactSend")) + '</button></form>' : "";
  return '<section class="wrap page narrow"><h1>' + esc(t(r.name)) + '</h1>' + paragraphs(t("contactIntro")) + address + form + '</section>';
}
// Password reset and email confirmation. The token is read from the URL
// fragment by the browser and never sent to the server as part of a URL.
export function recoveryPage({r,t}) {
  const hasToken = typeof location !== "undefined" && /^#[a-f0-9]{64}$/.test(location.hash);
  const head = '<section class="wrap page narrow account-page"><h1>' + esc(t(r.name)) + '</h1><div class="panel stack">';
  if (r.name === "verify")
    return head + '<p data-verify-status role="status">' + esc(t(hasToken ? "verify" : "tokenMissing")) + '</p>' +
      (hasToken ? '<button class="btn primary" type="button" data-act="verifyEmail">' + esc(t("verify")) + '</button>' : "") + '</div></section>';
  const form = hasToken
    ? '<form data-form="resetComplete" class="stack"><label class="field"><span>' + esc(t("newPassword")) +
      '</span><input name="password" type="password" required minlength="12" maxlength="1024" autocomplete="new-password"></label>' +
      '<button class="btn primary">' + esc(t("resetSave")) + '</button></form>'
    : '<p>' + esc(t("resetIntro")) + '</p><form data-form="resetRequest" class="stack"><label class="field"><span>' + esc(t("email")) +
      '</span><input name="email" type="email" required maxlength="254" autocomplete="email"></label>' +
      '<button class="btn primary">' + esc(t("resetSend")) + '</button></form>';
  return head + form + '</div></section>';
}
// A static page from the back office: title and paragraphs per language.
export function customPage({s,lang}) {
  const page = s.commerce?.page;
  const pick = value => value?.[lang] || value?.en || value?.de || Object.values(value || {})[0] || "";
  const paragraphs = String(pick(page?.body)).trim().split(/\n\s*\n/).filter(Boolean)
    .map(p => '<p>' + esc(p).replace(/\r?\n/g,"<br>") + '</p>').join("");
  return '<section class="wrap page narrow"><article class="legal">' + '<h1>' + esc(pick(page?.title)) + '</h1>' + paragraphs + '</article></section>';
}
export function legalPage({r,s,lang,t}) {
  const title = '<h1>' + esc(t(r.name)) + '</h1>';
  const commerce=s.commerce || {}, policy=commerce.legal?.[r.name];
  const text = typeof policy === "object" ? policy?.[lang] : policy;
  const paragraphs = value => String(value || "").trim().split(/\n\s*\n/).filter(Boolean)
    .map(p => '<p>' + esc(p).replace(/\r?\n/g,"<br>") + '</p>').join("");
  const company = r.name === "imprint" && commerce.company ?
    '<address><strong>' + esc(commerce.company) + '</strong>' + paragraphs(commerce.address) +
    (commerce.email ? '<p><a class="under" href="mailto:' + esc(encodeURIComponent(commerce.email).replace("%40","@")) + '">' +
      esc(commerce.email) + '</a></p>' : "") + (commerce.vatId ? '<p>' + esc(commerceText(lang,"vatNumber")) + ' ' + esc(commerce.vatId) + '</p>' : "") + '</address>' : "";
  const storage = r.name === "cookies" ? '<h2>' + esc(commerceText(lang,"technicalStorage")) + '</h2>' +
    paragraphs(commerceText(lang,"essentialCookie")) + paragraphs(commerceText(lang,"noTracking")) + '<div data-rgl-cookie-preferences></div>' : "";
  const template = {imprint:"demoImprintPolicy",terms:"demoTermsPolicy",privacy:"demoPrivacyPolicy",cookies:"demoCookiesPolicy"}[r.name];
  const published = typeof text === "string" && text.trim();
  const body = published ? paragraphs(text) : '<div class="commerce-policy-template"><h2>' + esc(t("demoPolicyLabel")) +
    '</h2>' + paragraphs(t(template)) + '</div>';
  return '<section class="wrap page narrow"><article class="legal commerce-legal">' + title + company + body + storage + '</article></section>';
}
