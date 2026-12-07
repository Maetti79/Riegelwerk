const copy = {
  de: {
    title: "Sprache und Darstellung merken?",
    intro: "Du kannst den Shop mit den notwendigen Einstellungen nutzen. Mit deiner Erlaubnis merken wir uns auch Sprache und Hell- oder Dunkelmodus für den nächsten Besuch.",
    allow: "Einstellungen erlauben", decline: "Nur notwendige", change: "Cookie-Einstellungen",
    details: "Die Sitzung verbindet Anmeldung und Warenkorb. Auf dem nativen Server gilt sie bis zu sieben Tage, in der gehosteten Vorschau der Gastwarenkorb bis zu 30 Tage. Der Tab speichert beim Anmelden mit Passkey kurzzeitig ein Ticket und bei einem gestarteten Katalogexport dessen Auftragsnummer.",
    preference: "Deine Auswahl gilt für 180 Tage. Bei Zustimmung speichern wir die Sprache in einem Cookie und die Darstellung im lokalen Browserspeicher. Hier kannst du die Erlaubnis jederzeit widerrufen. Der Shop lädt keine Analyse- oder Werbedienste.",
    yes: "Optionale Einstellungen sind erlaubt.", no: "Nur notwendige Einstellungen sind aktiv.", unset: "Du hast noch keine Auswahl gespeichert."
  },
  en: {
    title: "Remember your language and appearance?",
    intro: "You can shop using only essential settings. With your permission, we will also remember your language and light or dark mode for your next visit.",
    allow: "Allow preferences", decline: "Essential only", change: "Cookie preferences",
    details: "The session keeps your sign-in and basket together. It lasts up to seven days on the native server. The hosted preview keeps the guest basket for up to 30 days. This tab temporarily stores a ticket during passkey sign-in and a job ID when you request a catalog export.",
    preference: "Your choice lasts 180 days. If you allow preferences, we save your language in a cookie and your appearance in local browser storage. You can withdraw permission here at any time. The shop loads no analytics or advertising services.",
    yes: "Optional preferences are allowed.", no: "Only essential settings are active.", unset: "You have not saved a choice yet."
  },
  fr: {
    title: "Mémoriser votre langue et votre thème ?",
    intro: "Vous pouvez utiliser la boutique avec les seuls réglages nécessaires. Avec votre accord, nous mémorisons aussi votre langue et votre thème clair ou sombre pour votre prochaine visite.",
    allow: "Autoriser les préférences", decline: "Réglages nécessaires uniquement", change: "Préférences des cookies",
    details: "La session associe votre connexion et votre panier. Elle dure jusqu’à sept jours sur le serveur natif. Dans l’aperçu hébergé, le panier invité est conservé jusqu’à 30 jours. Cet onglet conserve temporairement un ticket de connexion par clé d’accès et le numéro des exports de catalogue que vous demandez.",
    preference: "Votre choix est conservé 180 jours. Avec votre accord, votre langue est enregistrée dans un cookie et le thème dans le stockage local du navigateur. Vous pouvez retirer cet accord ici à tout moment. La boutique ne charge aucun service de mesure d’audience ni de publicité.",
    yes: "Les préférences facultatives sont autorisées.", no: "Seuls les réglages nécessaires sont actifs.", unset: "Vous n’avez pas encore enregistré de choix."
  },
  it: {
    title: "Memorizzare lingua e aspetto?",
    intro: "Puoi usare il negozio con le sole impostazioni necessarie. Con il tuo consenso memorizzeremo anche la lingua e il tema chiaro o scuro per la prossima visita.",
    allow: "Consenti le preferenze", decline: "Solo impostazioni necessarie", change: "Preferenze dei cookie",
    details: "La sessione collega l’accesso e il carrello. Sul server nativo dura fino a sette giorni. Nell’anteprima ospitata il carrello degli ospiti viene conservato fino a 30 giorni. Questa scheda memorizza temporaneamente un ticket per l’accesso con passkey e l’identificativo delle esportazioni del catalogo richieste.",
    preference: "La scelta vale 180 giorni. Con il tuo consenso salviamo la lingua in un cookie e l’aspetto nella memoria locale del browser. Puoi revocare il consenso qui in qualsiasi momento. Il negozio non carica servizi di analisi o pubblicità.",
    yes: "Le preferenze facoltative sono consentite.", no: "Sono attive solo le impostazioni necessarie.", unset: "Non hai ancora salvato una scelta."
  },
  es: {
    title: "¿Recordar el idioma y la apariencia?",
    intro: "Puedes utilizar la tienda solo con los ajustes necesarios. Con tu permiso también recordaremos el idioma y el tema claro u oscuro para tu próxima visita.",
    allow: "Permitir preferencias", decline: "Solo ajustes necesarios", change: "Preferencias de cookies",
    details: "La sesión vincula el inicio de sesión con la cesta. Dura hasta siete días en el servidor nativo. En la vista previa alojada, la cesta de invitado se conserva hasta 30 días. Esta pestaña guarda temporalmente un ticket para el acceso con llave de acceso y el identificador de las exportaciones del catálogo que solicites.",
    preference: "Tu elección se conserva durante 180 días. Con tu permiso guardamos el idioma en una cookie y la apariencia en el almacenamiento local del navegador. Puedes retirar el permiso aquí en cualquier momento. La tienda no carga servicios de analítica ni de publicidad.",
    yes: "Las preferencias opcionales están permitidas.", no: "Solo están activos los ajustes necesarios.", unset: "Todavía no has guardado ninguna elección."
  }
};
const duration = 180 * 24 * 60 * 60;
let currentLanguage = "en";
let memoryChoice = "";
let listening = false;
function cookies() {
  try { return document.cookie; } catch { return ""; }
}
function choice() {
  const match = /(?:^|;\s*)rgl_preferences=v1\.(allow|deny)(?:;|$)/.exec(cookies());
  return match?.[1] || memoryChoice;
}
function writeCookie(name, value, maxAge) {
  try {
    document.cookie = name + "=" + value + "; Path=/; Max-Age=" + maxAge + "; SameSite=Lax" +
      (location.protocol === "https:" ? "; Secure" : "");
  } catch { /* A closed cookie store leaves the choice in this document. */ }
}
export function rememberLanguage(lang) {
  if (Object.hasOwn(copy, lang) && choice() === "allow")
    writeCookie("rgl_lang", lang, duration);
}
function choose(next) {
  writeCookie("rgl_preferences", "v1." + next, duration);
  memoryChoice = /(?:^|;\s*)rgl_preferences=v1\.(?:allow|deny)(?:;|$)/.test(cookies()) ? "" : next;
  if (next === "allow") {
    rememberLanguage(currentLanguage);
  } else {
    for (const name of ["rgl_lang","wa_lang"]) writeCookie(name, "", 0);
    try {
      localStorage.removeItem("riegelwerk-theme");
      localStorage.removeItem("webassembler-theme");
    } catch {}
  }
  window.dispatchEvent(new CustomEvent("rgl:preferences",{detail:next}));
  installConsent(currentLanguage);
}
function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function fill(container, labels, full, saved) {
  const heading = element(full ? "h2" : "strong", full ? labels.change : labels.title);
  container.className = full ? "rgl-preference-panel" : "rgl-preference-notice";
  container.setAttribute("aria-label", labels.change);
  const description = element("div", "", "rgl-preference-copy");
  description.append(heading, element("p", labels.intro));
  if (full) description.append(element("p", labels.details), element("p", labels.preference));
  const controls = element("div", "", "rgl-preference-controls");
  for (const [action, label] of [["allow",labels.allow],["deny",labels.decline]]) {
    const button = element("button", label, "btn small");
    button.type = "button";
    button.dataset.preferenceChoice = action;
    if (full) button.setAttribute("aria-pressed", String(action === saved));
    button.onclick = () => {
      choose(action);
      if (full) container.querySelector('[data-preference-choice="' + action + '"]')?.focus();
    };
    controls.append(button);
  }
  if (!full) {
    const href = document.querySelector("footer [data-cookie-link], footer a[href$='/cookies']");
    if (href) {
      const link = element("a", labels.change);
      link.href = href.href;
      controls.append(link);
    }
  }
  container.replaceChildren(description, controls);
  if (full) {
    const status = element("p", saved === "allow" ? labels.yes : saved === "deny" ? labels.no : labels.unset, "rgl-preference-status");
    status.setAttribute("role","status");
    container.append(status);
  }
}
export function installConsent(lang) {
  currentLanguage = Object.hasOwn(copy,lang) ? lang : "en";
  const labels = copy[currentLanguage], saved = choice();
  const panel = document.querySelector("[data-rgl-cookie-preferences]");
  const prior = document.querySelector("[data-rgl-consent-notice]");
  if (!listening) {
    listening = true;
    window.addEventListener("focus", () => installConsent(currentLanguage));
    window.addEventListener("pageshow", () => installConsent(currentLanguage));
  }
  if (!panel && saved) { prior?.remove(); return; }
  if (!document.querySelector("link[data-consent-style]")) {
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = new URL("consent.css", import.meta.url).href;
    style.dataset.consentStyle = "";
    document.head.append(style);
  }
  let container = panel || prior;
  if (panel) prior?.remove();
  if (!container) {
    const header = document.querySelector("#shop > header");
    if (!header) return;
    container = element("aside");
    container.dataset.rglConsentNotice = "";
    header.after(container);
  }
  const state = [currentLanguage,saved,Boolean(panel)].join("/");
  if (container.dataset.preferenceState !== state) {
    fill(container, labels, Boolean(panel), saved);
    container.dataset.preferenceState = state;
  }
}
