export const languageNames = Object.freeze({de:"Deutsch", en:"English", fr:"Français", it:"Italiano", es:"Español"});
export const languages = Object.freeze(Object.keys(languageNames));

// A merchant text in the wanted language, else English, German or any language
// that has one (as shopLocale::anyText on the server).
export function anyText(value, lang) {
  return value?.[lang] || value?.en || value?.de || Object.values(value || {}).find(Boolean) || "";
}
const locales = {de:"de-DE", en:"en-GB", fr:"fr-FR", it:"it-IT", es:"es-ES"};
const currencies = new Map(), calendars = new Map();

// Respect the visitor's language priorities, including regional tags such as fr-CA.
export function preferredLanguage(header, fallback = "de") {
  let chosen = fallback, best = 0;
  for (const entry of (header || "").slice(0, 2048).split(",")) {
    const match = /^\s*([a-z]{2})(?:-[a-z0-9-]+)?\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(entry);
    if (!match) continue;
    const lang = match[1].toLowerCase(), quality = Number(match[2] ?? 1);
    if (languages.includes(lang) && quality > best) {
      chosen = lang;
      best = quality;
    }
  }
  return chosen;
}

export function internationalize(messages, lang, fallback = "de") {
  const get = (key, values = {}) => {
    const row = messages[key];
    const value = row?.[lang] ?? row?.[fallback];
    if (value === undefined) return key;
    return String(value).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));
  };
  const locale = locales[lang] || lang || fallback;
  return {
    get,
    money(cents, currency = "EUR") {
      const key = locale + ":" + currency;
      if (!currencies.has(key)) currencies.set(key, new Intl.NumberFormat(locale, {style:"currency", currency}));
      return currencies.get(key).format(cents / 100);
    },
    date(value) {
      if (!calendars.has(locale)) calendars.set(locale, new Intl.DateTimeFormat(locale, {dateStyle:"medium"}));
      return calendars.get(locale).format(new Date(value));
    }
  };
}
