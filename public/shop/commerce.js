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
  checkoutCountry: ["Für dieses Lieferland ist keine Bestellung möglich.", "Shipping is unavailable for this country.", "La livraison n’est pas disponible pour ce pays.", "La spedizione non è disponibile per questo paese.", "No hay envío disponible para este país."]
};
export function commerceText(lang, key) {
  return copy[key]?.[Math.max(0, languages.indexOf(lang))] ?? key;
}
export function storefrontCurrency(state, query, native) {
  const preferred = native ? state.currency : query?.currency || state.currency;
  return (preferred || state.commerce?.currency) === "USD" ? "USD" : "EUR";
}
export function productPrice(product, currency) {
  const value = currency === "USD" ? product?.usdPrice : product?.price;
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}
export function currencySelect(lang, currency) {
  return '<label class="commerce-currency"><span>' + esc(commerceText(lang,"currency")) +
    '</span><select data-currency>' + ["EUR","USD"].map(code => '<option' + (currency === code ? " selected" : "") +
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
  const tax = quote.taxMode === "inclusive_vat" && Number.isSafeInteger(quote.tax) && quote.tax >= 0 ?
    row("taxIncluded",quote.tax) : quote.taxMode === "small_business" ? '<p class="small muted">' + esc(commerceText(lang,"noVat")) + '</p>' : "";
  return row("subtotal",quote.subtotal) + row("shipping",quote.shipping) + tax +
    (quote.discount ? row("credit",-quote.discount) : "") + '<div class="total"><b>' + esc(commerceText(lang,"due")) +
    '</b><b>' + esc(money(quote.total,quote.currency)) + '</b></div>';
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
