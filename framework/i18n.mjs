const currencies = new Map(), calendars = new Map();
export function internationalize(messages, lang, fallback = "de") {
  const get = (key, values = {}) => {
    const row = messages[key];
    const value = row?.[lang] ?? row?.[fallback];
    if (value === undefined) return key;
    return String(value).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));
  };
  const currencyLocale = lang === "de" ? "de-DE" : "en-IE";
  const dateLocale = lang === "de" ? "de-DE" : "en-GB";
  return {
    get,
    money(cents) {
      if (!currencies.has(currencyLocale)) currencies.set(currencyLocale, new Intl.NumberFormat(currencyLocale, {style:"currency", currency:"EUR"}));
      return currencies.get(currencyLocale).format(cents / 100);
    },
    date(value) {
      if (!calendars.has(dateLocale)) calendars.set(dateLocale, new Intl.DateTimeFormat(dateLocale, {dateStyle:"medium"}));
      return calendars.get(dateLocale).format(new Date(value));
    }
  };
}
