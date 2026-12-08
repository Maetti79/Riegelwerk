import {escapeHtml as esc} from "../collection.js";

const languages = ["de", "en", "fr", "it", "es"];
const currencies = ["EUR", "USD", "GBP", "CHF", "SEK", "DKK", "NOK", "PLN", "CZK"];
const policies = ["imprint", "terms", "privacy", "cookies"];
const copy = {
  business: ["Händler", "Merchant", "Vendeur", "Venditore", "Vendedor"],
  company: ["Firmenname", "Legal business name", "Raison sociale", "Ragione sociale", "Razón social"],
  address: ["Geschäftsanschrift", "Business address", "Adresse de l’entreprise", "Sede legale", "Domicilio social"],
  email: ["Kontakt-E-Mail", "Contact email", "E-mail de contact", "E-mail di contatto", "Correo de contacto"],
  vatId: ["USt-IdNr.", "VAT identification number", "Numéro de TVA", "Partita IVA", "Número de IVA"],
  currency: ["Standardwährung", "Default currency", "Devise par défaut", "Valuta predefinita", "Moneda predeterminada"],
  voucherCurrency: ["Währung", "Currency", "Devise", "Valuta", "Moneda"],
  countries: ["Lieferländer", "Delivery countries", "Pays de livraison", "Paesi di consegna", "Países de envío"],
  countryHelp: ["Zweistellige Ländercodes mit Kommas trennen, z. B. DE, AT.", "Separate two-letter country codes with commas, e.g. DE, AT.", "Séparez les codes pays à deux lettres par des virgules, par ex. DE, AT.", "Separa con virgole i codici paese di due lettere, ad es. DE, AT.", "Separa con comas los códigos de país de dos letras, p. ej., DE, AT."],
  delivery: ["Versand und Steuern", "Shipping and tax", "Livraison et taxes", "Spedizione e imposte", "Envíos e impuestos"],
  shipping: ["Versandpauschale", "Flat shipping fee", "Frais de port fixes", "Spese di spedizione fisse", "Gastos de envío fijos"],
  taxMode: ["Umsatzsteuerregelung", "VAT treatment", "Régime de TVA", "Regime IVA", "Régimen de IVA"],
  unset: ["Bitte auswählen", "Select an option", "Choisir une option", "Seleziona un’opzione", "Selecciona una opción"],
  inclusive_vat: ["Preise inklusive Umsatzsteuer", "Prices include VAT", "Prix TTC", "Prezzi IVA inclusa", "Precios con IVA incluido"],
  small_business: ["Kleinunternehmerregelung", "Small business VAT exemption", "Franchise de TVA pour petites entreprises", "Esenzione IVA per piccole imprese", "Exención de IVA para pequeñas empresas"],
  vat: ["Enthaltene Umsatzsteuer (%)", "VAT included (%)", "TVA incluse (%)", "IVA inclusa (%)", "IVA incluido (%)"],
  selling: ["Verkauf freigeben", "Enable sales", "Autoriser les ventes", "Abilita le vendite", "Habilitar ventas"],
  publishHint: ["Vor der Freigabe Preise, Versand, Steuerangaben und alle Rechtstexte prüfen.", "Review prices, shipping, tax information and all policies before enabling sales.", "Vérifiez les prix, la livraison, la TVA et les textes juridiques avant d’autoriser les ventes.", "Verifica prezzi, spedizione, imposte e testi legali prima di abilitare le vendite.", "Revisa precios, envíos, impuestos y textos legales antes de habilitar las ventas."],
  legal: ["Rechtstexte", "Legal pages", "Pages juridiques", "Pagine legali", "Páginas legales"],
  categories: ["Kategorien", "Categories", "Catégories", "Categorie", "Categorías"],
  content: ["Shop-Texte", "Shop texts", "Textes de la boutique", "Testi del negozio", "Textos de la tienda"],
  contentHelp: ["Leere Felder zeigen den Standardtext.", "Empty fields show the default text.", "Les champs vides affichent le texte par défaut.", "I campi vuoti mostrano il testo predefinito.", "Los campos vacíos muestran el texto predeterminado."],
  heroSmall: ["Startseite · Überzeile", "Home page · eyebrow", "Accueil · surtitre", "Home · occhiello", "Inicio · antetítulo"],
  heroTitle: ["Startseite · Titel", "Home page · title", "Accueil · titre", "Home · titolo", "Inicio · título"],
  heroItalic: ["Startseite · Titel kursiv", "Home page · italic title", "Accueil · titre en italique", "Home · titolo in corsivo", "Inicio · título en cursiva"],
  heroText: ["Startseite · Einleitung", "Home page · introduction", "Accueil · introduction", "Home · introduzione", "Inicio · introducción"],
  footerLine: ["Untertitel (Fußzeile)", "Subtitle (footer)", "Sous-titre (pied de page)", "Sottotitolo (piè di pagina)", "Subtítulo (pie de página)"],
  contactIntro: ["Kontaktseite · Einleitung", "Contact page · introduction", "Page contact · introduction", "Pagina contatti · introduzione", "Página de contacto · introducción"],
  shopName: ["Den Shopnamen und das Logo änderst du im Layout-Editor.", "Change the shop name and logo in the layout editor.", "Modifiez le nom et le logo dans l’éditeur de mise en page.", "Nome e logo si modificano nell’editor di layout.", "Cambia el nombre y el logotipo en el editor de diseño."],
  heroImage: ["Startseite · Bild (leer = Standardbild)", "Home page · image (empty = default)", "Accueil · image (vide = image par défaut)", "Home · immagine (vuoto = predefinita)", "Inicio · imagen (vacío = predeterminada)"],
  upload: ["Bild hochladen", "Upload image", "Téléverser une image", "Carica immagine", "Subir imagen"],
  messages: ["Nachrichten", "Messages", "Messages", "Messaggi", "Mensajes"],
  noMessages: ["Keine offenen Nachrichten.", "No open messages.", "Aucun message en attente.", "Nessun messaggio aperto.", "No hay mensajes pendientes."],
  showAll: ["Erledigte anzeigen", "Show handled", "Afficher les messages traités", "Mostra gestiti", "Mostrar gestionados"],
  markDone: ["Erledigt", "Done", "Traité", "Gestito", "Gestionado"],
  reopen: ["Wieder öffnen", "Reopen", "Rouvrir", "Riapri", "Reabrir"],
  remove: ["Löschen", "Delete", "Supprimer", "Elimina", "Eliminar"],
  reply: ["Antworten", "Reply", "Répondre", "Rispondi", "Responder"],
  enabledCurrencies: ["Angebotene Währungen", "Currencies offered", "Devises proposées", "Valute offerte", "Monedas ofrecidas"],
  currencyHelp: ["Produkte brauchen einen Preis je Währung. Ohne Preis erscheinen sie in dieser Währung nicht.", "Products need a price per currency. Without one they are hidden in that currency.", "Chaque produit a besoin d’un prix par devise. Sans prix, il est masqué dans cette devise.", "Ogni prodotto richiede un prezzo per valuta. Senza prezzo non appare in quella valuta.", "Cada producto necesita un precio por moneda. Sin precio no aparece en esa moneda."],
  taxClasses: ["Steuerklassen", "Tax classes", "Catégories de TVA", "Aliquote IVA", "Tipos de IVA"],
  taxClassHelp: ["Die erste Klasse gilt auch für den Versand.", "The first class also applies to shipping.", "La première catégorie s’applique aussi à la livraison.", "La prima aliquota vale anche per la spedizione.", "El primer tipo también se aplica al envío."],
  taxClassId: ["Kennung", "Identifier", "Identifiant", "Identificativo", "Identificador"],
  addTaxClass: ["Steuerklasse hinzufügen", "Add tax class", "Ajouter une catégorie", "Aggiungi aliquota", "Añadir tipo"],
  removeTaxClass: ["Steuerklasse entfernen", "Remove tax class", "Supprimer la catégorie", "Rimuovi aliquota", "Eliminar tipo"],
  downloadDays: ["Download gültig (Tage)", "Download valid for (days)", "Validité du téléchargement (jours)", "Validità del download (giorni)", "Validez de la descarga (días)"],
  downloadLimit: ["Downloads pro Kauf", "Downloads per purchase", "Téléchargements par achat", "Download per acquisto", "Descargas por compra"],
  demoOrders: ["Demo-Betrieb. Bestellungen und Gutscheine werden als Testdaten geführt.", "Demo mode. Orders and vouchers are recorded as test data.", "Mode démo. Les commandes et les chèques-cadeaux sont enregistrés comme données de test.", "Modalità demo. Ordini e buoni sono registrati come dati di prova.", "Modo de demostración. Los pedidos y vales se registran como datos de prueba."],
  stripeTest: ["Stripe-Testbetrieb. Der Checkout verwendet die Stripe-Testumgebung.", "Stripe test mode. Checkout uses the Stripe testing environment.", "Mode test Stripe. Le paiement utilise l’environnement de test de Stripe.", "Modalità di prova Stripe. Il checkout utilizza l’ambiente di test di Stripe.", "Modo de prueba de Stripe. El pago utiliza el entorno de pruebas de Stripe."],
  liveVouchers: ["Gutscheine gelten für den Live-Shop.", "Vouchers are issued for the live shop.", "Les chèques-cadeaux sont émis pour la boutique en production.", "I buoni vengono emessi per il negozio in produzione.", "Los vales se emiten para la tienda en producción."],
  categoryId: ["URL-Kennung", "URL identifier", "Identifiant d’URL", "Identificatore URL", "Identificador de URL"],
  addCategory: ["Kategorie hinzufügen", "Add category", "Ajouter une catégorie", "Aggiungi categoria", "Añadir categoría"],
  removeCategory: ["Kategorie entfernen", "Remove category", "Retirer la catégorie", "Rimuovi categoria", "Quitar categoría"],
  vouchers: ["Wertgutscheine", "Gift vouchers", "Chèques-cadeaux", "Buoni regalo", "Vales de regalo"],
  amount: ["Nennwert", "Face value", "Valeur initiale", "Valore nominale", "Valor inicial"],
  balance: ["Restguthaben", "Balance", "Solde", "Saldo residuo", "Saldo"],
  code: ["Gutscheincode", "Voucher code", "Code du chèque", "Codice del buono", "Código del vale"],
  issue: ["Gutschein ausstellen", "Issue voucher", "Émettre un chèque-cadeau", "Emetti buono", "Emitir vale"],
  remember: ["Kopiere den vollständigen Code jetzt für den Empfänger. Die Liste zeigt nur die letzten vier Zeichen.", "Copy the full code for the recipient now. The list shows only its last four characters.", "Copiez maintenant le code complet pour le destinataire. La liste affiche uniquement les quatre derniers caractères.", "Copia ora il codice completo per il destinatario. Nell’elenco appariranno solo gli ultimi quattro caratteri.", "Copia ahora el código completo para el destinatario. La lista muestra solo sus cuatro últimos caracteres."],
  empty: ["Noch keine Gutscheine ausgestellt.", "No vouchers issued yet.", "Aucun chèque-cadeau émis.", "Nessun buono emesso.", "Aún no se han emitido vales."],
  enabled: ["Aktiv", "Active", "Actif", "Attivo", "Activo"],
  disabled: ["Deaktiviert", "Disabled", "Désactivé", "Disattivato", "Desactivado"],
  disable: ["Deaktivieren", "Disable", "Désactiver", "Disattiva", "Desactivar"],
  disableConfirm: ["Deaktivierung bestätigen", "Confirm deactivation", "Confirmer la désactivation", "Conferma disattivazione", "Confirmar desactivación"],
  cancel: ["Abbrechen", "Cancel", "Annuler", "Annulla", "Cancelar"],
  runtime: ["Serverbetrieb", "Server configuration", "Configuration du serveur", "Configurazione del server", "Configuración del servidor"],
  storage: ["Datei- und Arbeitsverzeichnis", "File storage and working directory", "Stockage et répertoire de travail", "Archiviazione e directory di lavoro", "Almacenamiento y directorio de trabajo"],
  database: ["Datenbank", "Database", "Base de données", "Database", "Base de datos"],
  imageNormalization: ["Bildnormalisierung", "Image normalization", "Normalisation des images", "Normalizzazione delle immagini", "Normalización de imágenes"],
  configured: ["Konfiguriert", "Configured", "Configuré", "Configurato", "Configurado"],
  unconfigured: ["Nicht eingerichtet", "Not configured", "Non configuré", "Non configurato", "Sin configurar"],
  unavailable: ["Keine Angabe", "Not reported", "Non renseigné", "Non disponibile", "Sin datos"],
  test: ["Testmodus", "Test mode", "Mode test", "Modalità test", "Modo de prueba"],
  live: ["Live-Modus", "Live mode", "Mode production", "Modalità produzione", "Modo real"],
  stripeSetup: ["Stripe-Testmodus einrichten", "Set up Stripe test mode", "Configurer le mode test Stripe", "Configurare la modalità di prova Stripe", "Configurar el modo de prueba de Stripe"],
  ops: ["SMTP, Stripe-Schlüssel und Datenbankverzeichnis werden in der privaten Serverkonfiguration RGL_CONFIG gesetzt. Das Datenverzeichnis lässt sich auch mit --data auswählen.", "Set SMTP, Stripe keys and the database directory in the private RGL_CONFIG server file. The --data flag also selects the data directory.", "Configurez SMTP, les clés Stripe et le répertoire de la base dans le fichier serveur privé RGL_CONFIG. L’option --data permet aussi de définir le répertoire de données.", "Configura SMTP, le chiavi Stripe e la directory del database nel file privato RGL_CONFIG del server. Puoi anche scegliere la directory dati con --data.", "Configura SMTP, las claves de Stripe y el directorio de la base de datos en el archivo privado RGL_CONFIG del servidor. También puedes indicar el directorio de datos con --data."],
  docs: ["Betriebshandbuch", "Operations guide", "Guide d’exploitation", "Guida operativa", "Guía de operaciones"],
  tooLong: ["Höchstens 8.000 UTF-8-Bytes pro Text.", "Use at most 8,000 UTF-8 bytes per text.", "Maximum 8 000 octets UTF-8 par texte.", "Massimo 8.000 byte UTF-8 per testo.", "Máximo de 8.000 bytes UTF-8 por texto."],
  duplicate: ["Jede Kategorie braucht eine eigene Kennung.", "Give each category a unique identifier.", "Chaque catégorie doit avoir un identifiant unique.", "Ogni categoria deve avere un identificatore univoco.", "Cada categoría debe tener un identificador único."],
  changed: ["Eine andere Sitzung hat die Einstellungen geändert. Lade sie vor dem Speichern neu.", "Another session changed the settings. Reload them before saving.", "Une autre session a modifié les paramètres. Rechargez-les avant d’enregistrer.", "Un’altra sessione ha modificato le impostazioni. Ricaricale prima di salvare.", "Otra sesión modificó los ajustes. Vuelve a cargarlos antes de guardar."],
  quality: ["Qualität", "Quality", "Qualité", "Qualità", "Calidad"],
  reload: ["Einstellungen neu laden", "Reload settings", "Recharger les paramètres", "Ricarica impostazioni", "Volver a cargar ajustes"]
};
const languageNames = {de:"Deutsch", en:"English", fr:"Français", it:"Italiano", es:"Español"};

function translation(lang, t) {
  const pos = languages.indexOf(lang);
  return key => copy[key]?.[pos < 0 ? 1 : pos] ?? t(key);
}
function input(name, label, value, attrs = "") {
  return `<label class="field"><span>${esc(label)}</span><input name="${esc(name)}" value="${esc(value)}" ${attrs}></label>`;
}
function textarea(name, label, value, attrs) {
  return `<label class="field"><span>${esc(label)}</span><textarea name="${esc(name)}" ${attrs}>${esc(value)}</textarea></label>`;
}
function select(name, label, entries, value) {
  const options = entries.map(([id,text]) => `<option value="${esc(id)}" ${id === value ? "selected" : ""}>${esc(text)}</option>`);
  return `<label class="field"><span>${esc(label)}</span><select name="${esc(name)}">${options.join("")}</select></label>`;
}
function displayAmount(cents) {
  return Number.isSafeInteger(cents) ? (cents / 100).toFixed(2) : "";
}
function money(value) {
  return Math.round(Number(value) * 100);
}
function moveButtons(text) {
  return `<button class="text-btn" type="button" data-move="-1">↑ ${esc(text("moveUp"))}</button>
    <button class="text-btn" type="button" data-move="1">↓ ${esc(text("moveDown"))}</button>`;
}
function categoryGroup(category, text, count) {
  const field = input("categoryId", text("categoryId"), category.id,
    'required type="text" maxlength="60" pattern="[a-z][a-z0-9\\-]*"');
  const translations = languages.map(code => input(code, languageNames[code], category.labels?.[code], `lang="${code}" required maxlength="90"`));
  const about = languages.map(code => textarea("description_" + code, languageNames[code], category.descriptions?.[code],
    `lang="${code}" rows="2" maxlength="600"`));
  const used = Number.isInteger(count) ? ` · ${esc(text("productCount").replace("{n}", count))}` : "";
  return `<fieldset class="rgl-merchant-category" data-category><legend>${esc(text("category"))}${used}</legend>
    ${field}<div class="rgl-merchant-locales">${translations.join("")}</div>
    <details class="rgl-merchant-legal"><summary>${esc(text("categoryDescription"))}</summary><div class="stack">${about.join("")}</div></details>
    <div class="actions">${moveButtons(text)}<button class="text-btn" type="button" data-remove-category>${esc(text("removeCategory"))}</button></div></fieldset>`;
}
function pageGroup(page, text, lang) {
  const field = input("pageId", text("pageId"), page.id, 'required type="text" maxlength="60" pattern="[a-z][a-z0-9\\-]*"');
  const flags = `<label class="checkbox"><input type="checkbox" name="pagePublished" ${page.published ? "checked" : ""}>${esc(text("pagePublished"))}</label>
    <label class="checkbox"><input type="checkbox" name="pageFooter" ${page.footer ? "checked" : ""}>${esc(text("pageFooter"))}</label>`;
  const locales = languages.map(code => `<details class="rgl-merchant-legal" ${code === lang ? "open" : ""}><summary lang="${code}">${languageNames[code]}</summary>
    <div class="stack">${input("pageTitle_" + code, text("pageTitle"), page.title?.[code], `lang="${code}" maxlength="120"`)}
    ${textarea("pageBody_" + code, text("pageBody"), page.body?.[code], `lang="${code}" rows="8" maxlength="20000" data-bytes="20000"`)}</div></details>`).join("");
  return `<fieldset class="rgl-merchant-category" data-page><legend>${esc(text("page"))}</legend>
    <div class="fields-two">${field}<div class="stack">${flags}</div></div>${locales}
    <div class="actions">${moveButtons(text)}<button class="text-btn" type="button" data-remove-page>${esc(text("removePage"))}</button></div></fieldset>`;
}
function taxClassGroup(entry, text, first) {
  const translations = languages.map(code => input("label_" + code, languageNames[code], entry.labels?.[code], `lang="${code}" required maxlength="60"`));
  return `<fieldset class="rgl-merchant-category" data-tax-class><legend>${esc(text("taxClasses"))}</legend>
    <div class="fields-two">${input("taxClassId",text("taxClassId"),entry.id,'required type="text" maxlength="40" pattern="[a-z][a-z0-9\\-]*"')}
    ${input("taxClassRate",text("vat"),displayAmount(entry.rateBps ?? 0),'type="number" min="0" max="100" step=".01" required')}</div>
    <div class="rgl-merchant-locales">${translations.join("")}</div>
    ${first ? "" : `<button class="text-btn" type="button" data-remove-tax-class>${esc(text("removeTaxClass"))}</button>`}</fieldset>`;
}
const contentKeys = [["heroSmall",80,false],["heroTitle",80,false],["heroItalic",80,false],["heroText",400,true],["contactIntro",1000,true]];
function contentPages(value, text, lang) {
  const image = value?.heroImage || "";
  const upload = `<div class="upload-box"><span>${esc(text("heroImage"))}</span><input type="hidden" name="heroImage" value="${esc(image)}">
    <img data-upload-preview src="${esc(image || "/img/hero-640.webp")}" alt="" ${image ? "" : "hidden"}><label class="upload-control">${esc(text("upload"))}
    <input type="file" accept="image/png,image/webp,image/jpeg" data-upload="heroImage"></label></div>`;
  return `<p class="muted small">${esc(text("contentHelp"))}</p>` + upload + languages.map(code => `<details class="rgl-merchant-legal" ${code === lang ? "open" : ""}>
    <summary lang="${code}">${languageNames[code]}</summary><div class="stack">${contentKeys.map(([key,max,long]) => long ?
      textarea("content_" + key + "_" + code, text(key), value?.[key]?.[code], `lang="${code}" rows="3" maxlength="${max}"`) :
      input("content_" + key + "_" + code, text(key), value?.[key]?.[code], `lang="${code}" maxlength="${max}"`)).join("")}</div></details>`).join("");
}
// Panels with their own module, loaded when first opened.
// Panels that are part of the one settings form and saved together.
const formPanels = ["shop","business","delivery","categories","content","legal","pages"];
const lazyPanels = {emails:"./mail-admin.js", invoiceTemplate:"./mail-admin.js", outbox:"./mail-admin.js", apiKeys:"./keys-admin.js"};
const lazyPanelNames = Object.keys(lazyPanels);
function lazySections() {
  return lazyPanelNames.map(key => `<section class="rgl-dash-panel stack" data-merchant-panel="${key}" data-mail-panel hidden></section>`).join("");
}
function messagesPanel(text) {
  return `<section class="rgl-dash-panel stack" data-merchant-panel="messages" hidden><h2>${esc(text("messages"))}</h2>
    <label class="checkbox"><input type="checkbox" data-messages-all>${esc(text("showAll"))}</label><div data-message-list aria-live="polite"></div></section>`;
}
function messageRows(list, text, lang) {
  if (!list.length) return `<p>${esc(text("noMessages"))}</p>`;
  const when = v => new Intl.DateTimeFormat(lang,{dateStyle:"medium",timeStyle:"short"}).format(new Date(v * 1000));
  return list.map(m => `<article class="rgl-merchant-message stack" data-message="${esc(m.id)}"><header><b>${esc(m.name)}</b>
    <a href="mailto:${encodeURIComponent(m.email)}">${esc(m.email)}</a> <small class="muted">${esc(when(m.created))}</small></header>
    <p class="rgl-merchant-message-body">${esc(m.message)}</p><div class="actions">
    <a class="btn" href="mailto:${encodeURIComponent(m.email)}">${esc(text("reply"))}</a>
    <button type="button" class="btn" data-message-state="${m.state === "new" ? "done" : "new"}">${esc(text(m.state === "new" ? "markDone" : "reopen"))}</button>
    <button type="button" class="text-btn" data-message-state="deleted">${esc(text("remove"))}</button></div></article>`).join("");
}
function legalPages(value, text, lang) {
  return languages.map(code => `<details class="rgl-merchant-legal" ${code === lang ? "open" : ""}>
    <summary lang="${code}">${languageNames[code]}</summary>
    <div class="stack">${policies.map(page => textarea(page + "_" + code, text(page), value?.[page]?.[code],
      `data-policy lang="${code}" rows="5" maxlength="8000"`)).join("")}</div></details>`).join("");
}
function modeNote(mode, text) {
  return `<p class="muted small">${esc(text(mode === "live" ? "liveVouchers" : mode === "test" ? "stripeTest" : "demoOrders"))}</p>`;
}
function shopPanel(settings, text, brand) {
  return `<section data-merchant-panel="shop" class="rgl-dash-panel stack" hidden><h2>${esc(text("shopIdentity"))}</h2>
    ${input("brand", text("shopTitle"), brand, 'required maxlength="28" autocomplete="organization"')}
    <p class="muted small">${esc(text("shopTitleHelp"))}</p>
    <fieldset class="stack"><legend>${esc(text("shopSubtitle"))}</legend><p class="muted small">${esc(text("shopSubtitleHelp"))}</p>
      ${languages.map(code => input("content_footerLine_" + code, languageNames[code], settings.content?.footerLine?.[code], `lang="${code}" maxlength="200"`)).join("")}
    </fieldset></section>`;
}
function shopForm(settings, text, lang, extra = {}) {
  const shipping = currencies.map(code => input("shipping" + code, text("shipping") + " · " + code,
    displayAmount(settings.shippingCents?.[code] ?? 0), 'type="number" step=".01" min="0" max="10000" required'));
  const taxModes = ["unset","inclusive_vat","small_business"].map(key => [key,text(key)]);
  return `<form data-merchant-settings novalidate>
    ${shopPanel(settings, text, extra.brand || "")}
    <section class="rgl-dash-panel stack" data-merchant-panel="business" hidden><h2>${esc(text("business"))}</h2>
      <div class="fields-two">${input("company",text("company"),settings.company,'maxlength="160" autocomplete="organization"')}
        ${input("email",text("email"),settings.email,'type="email" maxlength="254" autocomplete="email"')}</div>
      ${textarea("address",text("address"),settings.address,'rows="3" maxlength="500" autocomplete="street-address"')}
      ${input("vatId",text("vatId"),settings.vatId,'maxlength="80"')}
      <label class="checkbox"><input type="checkbox" name="selling" ${settings.selling ? "checked" : ""}>${esc(text("selling"))}</label>
      <p class="muted small">${esc(text("publishHint"))}</p>
      ${settings.mode === "live" ? "" : modeNote(settings.mode,text)}
    </section>
    <section class="rgl-dash-panel stack" data-merchant-panel="delivery" hidden><h2>${esc(text("delivery"))}</h2>
      <div class="fields-two">${select("currency",text("currency"),currencies.map(code => [code,code]),settings.currency)}
        ${input("countries",text("countries"),(settings.countries || []).join(", "),'aria-describedby="rgl-country-help" maxlength="1300"')}</div>
      <p class="muted small" id="rgl-country-help">${esc(text("countryHelp"))}</p>
      <fieldset><legend>${esc(text("enabledCurrencies"))}</legend><div class="rgl-currency-options">${currencies.map(code =>
        `<label class="checkbox"><input type="checkbox" name="currency_${code}" ${(settings.currencies || ["EUR","USD"]).includes(code) ? "checked" : ""}>${code}</label>`).join("")}</div>
        <p class="muted small">${esc(text("currencyHelp"))}</p></fieldset>
      <div class="fields-two">${shipping.join("")}</div>
      ${select("taxMode",text("taxMode"),taxModes,settings.taxMode || "unset")}
      <fieldset><legend>${esc(text("taxClasses"))}</legend><p class="muted small">${esc(text("taxClassHelp"))}</p>
        <div data-tax-class-list class="stack">${(settings.taxClasses || [{id:"standard",labels:{},rateBps:settings.taxRateBps || 0}]).map((c,i) => taxClassGroup(c,text,i === 0)).join("")}</div>
        <button type="button" class="btn" data-add-tax-class>${esc(text("addTaxClass"))}</button></fieldset>
      <div class="fields-two">${input("downloadDays",text("downloadDays"),settings.downloads?.days ?? 7,'type="number" min="1" max="365" step="1" required')}
        ${input("downloadLimit",text("downloadLimit"),settings.downloads?.limit ?? 5,'type="number" min="1" max="100" step="1" required')}</div>
    </section>
    <section data-merchant-panel="categories" class="rgl-dash-panel stack" hidden><h2>${esc(text("categories"))}</h2>
      <div data-category-list class="stack">${(settings.categories || []).map(c => categoryGroup(c,text,extra.counts?.[c.id] ?? 0)).join("")}</div>
      <button type="button" class="btn" data-add-category>${esc(text("addCategory"))}</button>
    </section>
    <section data-merchant-panel="content" class="rgl-dash-panel stack" hidden><h2>${esc(text("content"))}</h2>
      ${contentPages(settings.content,text,lang)}</section>
    <section data-merchant-panel="legal" class="rgl-dash-panel stack" hidden><h2>${esc(text("legal"))}</h2>
      ${legalPages(settings.legal,text,lang)}</section>
    <section data-merchant-panel="pages" class="rgl-dash-panel stack" hidden><h2>${esc(text("pages"))}</h2>
      <p class="muted small">${esc(text("pagesHelp"))}</p>
      <div data-page-list class="stack">${(settings.pages || []).map(p => pageGroup(p,text,lang)).join("")}</div>
      <button type="button" class="btn" data-add-page>${esc(text("addPage"))}</button></section>
    <div class="actions rgl-merchant-save"><button type="submit" class="btn primary">${esc(text("save"))}</button>
      <button type="button" class="btn" data-merchant-reload>${esc(text("reload"))}</button></div>
  </form>`;
}
function runtimeValue(value, text, field) {
  if (field === "storage" && typeof value === "string" && value.startsWith("/") && !value.includes("..") && /^[a-zA-Z0-9_/. -]{1,250}$/.test(value)) return value;
  if (field === "imageNormalization" && value && typeof value === "object") {
    const format = {webp:"WebP",png:"PNG",jpeg:"JPEG"}[value.format];
    if (!format) return text("unavailable");
    const parts = [format];
    if (Number.isSafeInteger(value.maxEdge)) parts.push(value.maxEdge + " px");
    if (Number.isSafeInteger(value.quality)) parts.push(text("quality") + " " + value.quality);
    return parts.join(" · ");
  }
  if (typeof value === "boolean") return text(value ? "configured" : "unconfigured");
  if (value === null || value === undefined) return text("unavailable");
  if (typeof value === "object") return runtimeValue(value.mode ?? value.configured ?? value.enabled, text);
  const known = {live:"live",test:"test",off:"unconfigured",disabled:"unconfigured",unconfigured:"unconfigured",configured:"configured",private:"configured",active:"configured"};
  const key = String(value).toLowerCase();
  if (Object.hasOwn(known,key)) return text(known[key]);
  return ({sqlite:"SQLite",webp:"WebP",png:"PNG"})[key] ?? text("unavailable");
}
function runtimePanel(runtime, text, lang) {
  const name = key => ({stripe:"Stripe", smtp:"SMTP"})[key] || text(key);
  return `<section class="rgl-dash-panel stack" data-merchant-panel="runtime" hidden>
    <h2>${esc(text("runtime"))}</h2><dl class="rgl-merchant-status">
      ${["stripe","smtp","database","storage","imageNormalization"].map(key => `<div><dt>${esc(name(key))}</dt><dd>${esc(runtimeValue(runtime?.[key],text,key))}</dd></div>`).join("")}</dl>
    <p>${esc(text("ops"))}</p>
    <p><a class="under" href="https://github.com/Maetti79/Riegelwerk/blob/main/docs/payments${lang === "de" ? ".de" : ""}.md">${esc(text("stripeSetup"))}</a></p>
    <p class="muted small">${esc(text("docs"))} · <code>docs/operations${lang === "de" ? ".de" : ""}.md</code></p>
  </section>`;
}
function voucherRows(list, text, lang) {
  if (!list.length) return `<p class="muted">${esc(text("empty"))}</p>`;
  const format = (v,code) => new Intl.NumberFormat(lang,{style:"currency",currency:currencies.includes(code) ? code : "EUR"}).format(v / 100);
  return `<div class="rgl-dash-scroll"><table><thead><tr>${["code","amount","balance","status"].map(k => `<th scope="col">${esc(text(k))}</th>`).join("")}</tr></thead>
  <tbody>${list.map(v => `<tr><th scope="row"><code>•••• ${esc(v.last4)}</code></th><td>${esc(format(v.issued,v.currency))}</td>
    <td>${esc(format(v.remaining,v.currency))}</td><td>${esc(text(v.active ? "enabled" : "disabled"))}
    ${v.active ? `<button type="button" class="text-btn" data-voucher-disable="${esc(v.id)}">${esc(text("disable"))}</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
}
function vouchers(text, currency, mode) {
  return `<section class="rgl-dash-panel stack" data-merchant-panel="vouchers" hidden><h2>${esc(text("vouchers"))}</h2>${modeNote(mode,text)}
    <form class="rgl-merchant-issue" data-voucher-issue>
      ${input("value",text("amount"),"",'type="number" step=".01" min=".01" max="100000" required')}
      ${select("currency",text("voucherCurrency"),currencies.map(code => [code,code]),currency)}
      <button class="btn primary" type="submit">${esc(text("issue"))}</button>
    </form>
    <div class="rgl-merchant-code" role="status" data-issued-code hidden></div>
    <div data-voucher-list></div>
  </section>`;
}
export function merchantAdmin({host, ctx, call, t, notify, failure, run}) {
  const events = new AbortController();
  const options = {signal:events.signal};
  const text = translation(ctx.route.lang,t);
  const lang = ctx.route.lang;
  let model, generation = 0, pending = false;
  function selectPanel(key) {
    for (const section of host.querySelectorAll("[data-merchant-panel]")) section.hidden = section.dataset.merchantPanel !== key;
    host.querySelector("[data-merchant-settings]").hidden = !formPanels.includes(key);
    if (key === "messages") void messages();
    if (lazyPanelNames.includes(key)) void mountLazy(key);
  }
  async function mountLazy(key) {
    const section = host.querySelector(`[data-merchant-panel="${key}"]`);
    if (!section || section.dataset.mounted) return;
    section.dataset.mounted = "true";
    section.setAttribute("aria-busy","true");
    try {
      const {mountPanel} = await import(lazyPanels[key]);
      if (!events.signal.aborted) await mountPanel(section, key, {call, text, notify, failure, lang, signal:events.signal});
    } catch (error) {
      delete section.dataset.mounted;
      failure(error);
    } finally { section.removeAttribute("aria-busy"); }
  }
  function showInvalid(field) {
    const panel = field.closest("[data-merchant-panel]");
    if (panel) selectPanel(panel.dataset.merchantPanel);
    if (field.closest("details")) field.closest("details").open = true;
    field.reportValidity();
  }
  async function messages() {
    const list = host.querySelector("[data-message-list]");
    if (!list) return;
    list.setAttribute("aria-busy","true");
    try {
      const all = host.querySelector("[data-messages-all]")?.checked;
      list.innerHTML = messageRows(await call("contact.list",{state: all ? "all" : "open"}),text,lang);
    } catch (error) { failure(error); }
    finally { list.removeAttribute("aria-busy"); }
  }
  function voucherList() {
    host.querySelector("[data-voucher-list]").innerHTML = voucherRows(model.vouchers || [],text,lang);
  }
  async function load() {
    const ticket = ++generation;
    host.setAttribute("aria-busy","true");
    try {
      const result = await call("merchant.settings",{});
      if (events.signal.aborted || ticket !== generation) return;
      model = result;
      host.innerHTML = shopForm(model.settings,text,lang,{brand:ctx.state.design?.brand,counts:model.categoryCounts}) + vouchers(text,model.settings.currency,model.settings.mode) + messagesPanel(text) + lazySections() + runtimePanel(model.runtime,text,lang);
      const section = ctx.query?.section;
      selectPanel([...formPanels,"vouchers","messages","runtime",...lazyPanelNames].includes(section) ? section : "business");
      voucherList(); taxField(); categoryButtons();
    } catch (error) {
      if (events.signal.aborted || ticket !== generation) return;
      if (!model) host.innerHTML = `<button type="button" class="btn" data-merchant-reload>${esc(t("dashRetry"))}</button>`;
      failure(error);
    } finally { if (ticket === generation) host.removeAttribute("aria-busy"); }
  }
  function readSettings(form) {
    const fields = form.elements;
    const value = name => fields.namedItem(name).value.trim();
    const countries = value("countries").toUpperCase().split(",").map(s => s.trim()).filter(Boolean);
    const badCountry = countries.some(code => !/^[A-Z]{2}$/.test(code));
    fields.countries.setCustomValidity(badCountry ? text("countryHelp") : "");
    const usedIds = new Set();
    const categories = Array.from(form.querySelectorAll("[data-category]"),row => {
      const idField = row.querySelector('[name="categoryId"]'), id = idField.value.trim();
      idField.setCustomValidity(usedIds.has(id) ? text("duplicate") : "");
      usedIds.add(id);
      const labels = Object.fromEntries(languages.map(l => [l,row.querySelector(`[name="${l}"]`).value.trim()]));
      const descriptions = Object.fromEntries(languages.map(l => [l,row.querySelector(`[name="description_${l}"]`)?.value.trim() || ""]));
      return {id,labels,descriptions};
    });
    const pageIds = new Set();
    const pages = Array.from(form.querySelectorAll("[data-page]"),row => {
      const idField = row.querySelector('[name="pageId"]'), id = idField.value.trim();
      idField.setCustomValidity(pageIds.has(id) ? text("duplicate") : "");
      pageIds.add(id);
      return {id, published: row.querySelector('[name="pagePublished"]').checked, footer: row.querySelector('[name="pageFooter"]').checked,
        title: Object.fromEntries(languages.map(l => [l,row.querySelector(`[name="pageTitle_${l}"]`).value.trim()])),
        body: Object.fromEntries(languages.map(l => [l,row.querySelector(`[name="pageBody_${l}"]`).value]))};
    });
    const bytes = new TextEncoder();
    for (const field of form.querySelectorAll("[data-policy]")) {
      field.setCustomValidity(bytes.encode(field.value).byteLength > 8000 ? text("tooLong") : "");
    }
    for (const field of form.querySelectorAll("[data-bytes]")) {
      field.setCustomValidity(bytes.encode(field.value).byteLength > Number(field.dataset.bytes) ? text("tooLong") : "");
    }
    for (const row of form.querySelectorAll("[data-page]")) {
      // A published page needs a title in at least one language.
      const titles = languages.map(l => row.querySelector(`[name="pageTitle_${l}"]`));
      titles[0].setCustomValidity(row.querySelector('[name="pagePublished"]').checked && titles.every(f => !f.value.trim()) ? text("pageTitle") : "");
    }
    const enabled = currencies.filter(code => fields.namedItem("currency_" + code)?.checked);
    fields.currency.setCustomValidity(enabled.includes(fields.currency.value) ? "" : text("currencyHelp"));
    const vat = value("taxMode") === "inclusive_vat";
    const taxClasses = Array.from(form.querySelectorAll("[data-tax-class]"),row => ({
      id: row.querySelector('[name="taxClassId"]').value.trim(),
      rateBps: vat ? money(row.querySelector('[name="taxClassRate"]').value) : 0,
      labels: Object.fromEntries(languages.map(l => [l,row.querySelector(`[name="label_${l}"]`).value.trim()]))
    }));
    const invalid = Array.from(fields).find(f => f.willValidate && !f.validity.valid);
    if (invalid) { showInvalid(invalid); return null; }
    const legal = Object.fromEntries(policies.map(page => [page,Object.fromEntries(languages.map(l => [l,value(page + "_" + l)]))]));
    const content = Object.fromEntries([...contentKeys.map(([key]) => key),"footerLine"].map(key => [key,Object.fromEntries(languages.map(l => [l,value("content_" + key + "_" + l)]))]));
    content.heroImage = value("heroImage");
    return {
      company:value("company"), address:value("address"), email:value("email"), vatId:value("vatId"),
      currency:value("currency"), countries:[...new Set(countries)], taxMode:value("taxMode"), taxClasses, currencies:enabled,
      downloads:{days:Number(value("downloadDays")),limit:Number(value("downloadLimit"))},
      selling:fields.selling.checked, shippingCents:Object.fromEntries(enabled.map(code => [code,money(value("shipping" + code))])),
      categories, legal, content, pages, revision:model.settings.revision
    };
  }
  async function save(form) {
    const settings = readSettings(form);
    if (!settings) return;
    let result;
    try { result = await call("merchant.save",settings); }
    catch (error) {
      if (error?.message !== "cartChanged") throw error;
      if (!events.signal.aborted) notify(text("changed"),true);
      return;
    }
    if (events.signal.aborted) return;
    model.settings = result?.settings || result;
    if (!model.settings?.revision && model.settings?.revision !== 0) model.settings = (await call("merchant.settings",{})).settings;
    if (events.signal.aborted) return;
    if (ctx.state.commerce) for (const key of ["categories","currencies","taxClasses","currency","content"]) ctx.state.commerce[key] = model.settings[key];
    // The shop name is part of the design, so it has one source for the header, SEO and emails.
    const brand = form.elements.brand?.value.trim();
    if (brand && ctx.state.design && brand !== ctx.state.design.brand) {
      await call("design", {...ctx.state.design, brand});
      ctx.state.design = {...ctx.state.design, brand};
    }
    notify(t("saved"));
  }
  // Persist only the retry identity. The redeemable code lives in this page's DOM until dismissed.
  const keyName = "rgl-voucher-issue-retry";
  let retry;
  try { retry = JSON.parse(sessionStorage.getItem(keyName)); } catch {}
  async function issue(form) {
    const value = money(form.elements.value.value), currency = form.elements.currency.value;
    if (!retry || retry.value !== value || retry.currency !== currency) retry = {value,currency,key:crypto.randomUUID()};
    try { sessionStorage.setItem(keyName,JSON.stringify(retry)); } catch {}
    const answer = await call("voucher.issue",retry);
    if (events.signal.aborted) return;
    retry = null;
    try { sessionStorage.removeItem(keyName); } catch {}
    const {code,...row} = answer;
    model.vouchers = [row,...(model.vouchers || []).filter(v => v.id !== row.id)];
    const notice = host.querySelector("[data-issued-code]");
    notice.innerHTML = `<strong>${esc(text("code"))}</strong><code tabindex="0">${esc(code)}</code><p>${esc(text("remember"))}</p>
      <button class="text-btn" type="button" data-dismiss-code>${esc(t("close"))}</button>`;
    notice.hidden = false;
    form.reset();
    voucherList();
  }
  async function act(task) {
    if (pending) return;
    pending = true;
    try { await run(task); } finally { pending = false; }
  }
  host.classList.add("rgl-dashboard","rgl-merchant");
  function taxField() {
    const mode = host.querySelector('[name="taxMode"]');
    for (const rate of host.querySelectorAll('[name="taxClassRate"]')) rate.disabled = mode?.value !== "inclusive_vat";
  }
  function categoryButtons() {
    const rows = host.querySelectorAll("[data-category]");
    for (const row of rows) row.querySelector("[data-remove-category]").disabled = rows.length <= 1;
    host.querySelector("[data-add-category]").disabled = rows.length >= 50;
  }
  host.addEventListener("change",event => {
    if (event.target.name === "taxMode") taxField();
    if (event.target.matches("[data-messages-all]")) void messages();
  },options);
  host.addEventListener("submit",event => {
    event.preventDefault();
    const form = event.target;
    if (form.matches("[data-merchant-settings]")) void act(() => save(form));
    else if (form.matches("[data-voucher-issue]")) void act(() => issue(form));
  },options);
  host.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || pending) return;
    const d = button.dataset;
    if (button.hasAttribute("data-merchant-reload")) void act(load);
    else if (button.hasAttribute("data-add-category")) {
      const list = host.querySelector("[data-category-list]");
      list.insertAdjacentHTML("beforeend",categoryGroup({id:"",labels:{}},text));
      categoryButtons(); list.lastElementChild.querySelector("input").focus();
    } else if (button.hasAttribute("data-add-page")) {
      const list = host.querySelector("[data-page-list]");
      list.insertAdjacentHTML("beforeend",pageGroup({id:"",title:{},body:{},published:false,footer:true},text,lang));
      list.lastElementChild.querySelector("input").focus();
      button.disabled = list.children.length >= 30;
    } else if (button.hasAttribute("data-remove-page")) {
      button.closest("[data-page]").remove();
      host.querySelector("[data-add-page]").disabled = false;
    } else if (d.move) {
      const row = button.closest("[data-category],[data-page]");
      const other = d.move === "-1" ? row.previousElementSibling : row.nextElementSibling;
      if (other) { d.move === "-1" ? other.before(row) : other.after(row); button.focus(); }
    } else if (button.hasAttribute("data-remove-category")) {
      button.closest("[data-category]").remove(); categoryButtons();
      host.querySelector("[data-add-category]").focus();
    } else if (button.hasAttribute("data-add-tax-class")) {
      const list = host.querySelector("[data-tax-class-list]");
      list.insertAdjacentHTML("beforeend",taxClassGroup({id:"",labels:{},rateBps:0},text,false));
      list.lastElementChild.querySelector("input").focus();
      button.disabled = list.children.length >= 20;
    } else if (button.hasAttribute("data-remove-tax-class")) {
      button.closest("[data-tax-class]").remove();
      host.querySelector("[data-add-tax-class]").disabled = false;
      host.querySelector("[data-add-tax-class]").focus();
    } else if (d.messageState) {
      const id = button.closest("[data-message]").dataset.message;
      void act(async () => { await call("contact.update",{id,state:d.messageState}); await messages(); });
    } else if (button.hasAttribute("data-dismiss-code")) {
      const notice = host.querySelector("[data-issued-code]");
      notice.replaceChildren(); notice.hidden = true;
    } else if (d.voucherDisable) {
      button.outerHTML = `<span><button type="button" class="btn" data-confirm-disable="${esc(d.voucherDisable)}">${esc(text("disableConfirm"))}</button>
        <button type="button" class="text-btn" data-cancel-disable>${esc(text("cancel"))}</button></span>`;
      host.querySelector("[data-confirm-disable]")?.focus();
    } else if (button.hasAttribute("data-cancel-disable")) voucherList();
    else if (d.confirmDisable) void act(async () => {
      await call("voucher.disable",{id:d.confirmDisable});
      if (events.signal.aborted) return;
      const row = model.vouchers.find(v => v.id === d.confirmDisable);
      if (row) row.active = false;
      voucherList(); notify(t("saved"));
    });
  },options);
  return {load, close() { ++generation; events.abort(); host.querySelector("[data-issued-code]")?.replaceChildren(); }};
}
