export function internationalize(messages, lang, fallback = "de") {
  const get = (key, values = {}) => {
    const row = messages[key];
    const value = row?.[lang] ?? row?.[fallback];
    if (value === undefined) return key;
    return String(value).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));
  };
  return {
    get,
    money: cents => new Intl.NumberFormat(lang === "de" ? "de-DE" : "en-IE", {
      style: "currency",
      currency: "EUR"
    }).format(cents / 100),
    date: value => new Intl.DateTimeFormat(lang === "de" ? "de-DE" : "en-GB", {
      dateStyle: "medium"
    }).format(new Date(value))
  };
}
