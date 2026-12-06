// Reads operate on the public catalogue projection only. Other models require their own projection.
export async function resolveWatch(shop, spec) {
  if (!spec || spec.model !== "product" || !["price", "name"].includes(spec.field) || !/^[a-z0-9-]{1,60}$/.test(spec.id) || !/^[a-z][a-z.]{0,40}$/.test(spec.target) || !["de", "en"].includes(spec.lang)) return null;
  const item = await shop.productForWatch(spec.id);
  if (!item?.active) return null;
  const value = spec.field === "price" ? new Intl.NumberFormat(spec.lang === "de" ? "de-DE" : "en-IE", {
    style: "currency",
    currency: "EUR"
  }).format(item.price / 100) : item.name;
  return {
    op: "text",
    target: spec.target,
    value
  };
}
