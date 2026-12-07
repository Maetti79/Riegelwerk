export function allowDevRequest(req, authority, devKey, upgrade = false) {
  if (req.headers.host !== authority) return false;
  const origin = req.headers.origin;
  if (origin && origin !== "http://" + authority) return false;
  if (!upgrade && (req.method === "GET" || req.method === "HEAD")) return true;
  const cookies = (req.headers.cookie || "").split(/;\s*/);
  return cookies.includes("rgl_dev=" + devKey) && (!upgrade || origin === "http://" + authority);
}
