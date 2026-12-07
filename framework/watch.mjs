import {internationalize, languages} from "./i18n.mjs";

// Reads operate on the public catalogue projection only. Other models require their own projection.
export async function resolveWatch(shop, spec) {
  if (!spec || spec.model !== "product" || !["price", "name"].includes(spec.field) ||
      !/^[a-z0-9-]{1,60}$/.test(spec.id) || !/^[a-z][a-z.]{0,40}$/.test(spec.target) ||
      !languages.includes(spec.lang)) return null;
  const currency = spec.currency ?? "EUR";
  if (!["EUR","USD"].includes(currency)) return null;
  const item = await shop.productForWatch(spec.id);
  if (!item?.active) return null;
  let value = item.name;
  if (spec.field === "price") {
    const cents = currency === "USD" ? item.usdPrice : item.price;
    if (!Number.isSafeInteger(cents)) return null;
    value = internationalize({},spec.lang).money(cents,currency);
  }
  return {op:"text", target:spec.target, value};
}
