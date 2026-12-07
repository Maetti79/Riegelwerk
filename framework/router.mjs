export function router(routes, languages) {
  const matchers = [];
  for (const route of routes) for (const lang of Object.keys(route.paths)) {
    if (languages && !languages.includes(lang)) continue;
    const parts = route.paths[lang].split("/").filter(Boolean);
    matchers.push({
      route,
      lang,
      parts
    });
  }
  function match(path) {
    let seg;
    try {
      seg = path.split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      return null;
    }
    const [lang, ...rest] = seg;
    for (const entry of matchers) {
      if (entry.lang !== lang || entry.parts.length !== rest.length) continue;
      const params = Object.create(null);
      if (entry.parts.every((part, i) => {
        if (!part.startsWith(":")) return part === rest[i];
        if (!/^[\w-]{1,90}$/.test(rest[i])) return false;
        params[part.slice(1)] = rest[i];
        return true;
      })) return {
        ...entry.route,
        lang,
        params
      };
    }
    return null;
  }
  function link(name, lang, params = {}) {
    const entry = matchers.find(x => x.route.name === name && x.lang === lang);
    if (!entry) throw Error("Unknown route " + name);
    return "/" + [lang, ...entry.parts.map(p => {
      if (!p.startsWith(":")) return p;
      const v = params[p.slice(1)];
      if (v == null) throw Error("Missing route parameter");
      return encodeURIComponent(v);
    })].join("/");
  }
  return {
    match,
    link
  };
}
export function pageHeaders(route, extras = {}) {
  return new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Content-Language": route.lang,
    "Vary": "Accept-Language",
    ...route.headers,
    ...extras
  });
}
