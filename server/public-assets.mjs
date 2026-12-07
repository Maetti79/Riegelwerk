// The manifest is finite and generated at build time. No request path or user data is inserted.
const decoded = new Map();

export function assetResponse(req, path, [type, base64, digest, length], immutable) {
  // The host may negotiate compression, so use a weak content validator across encodings.
  const etag = 'W/"' + digest + '"';
  const headers = {
    "Content-Type": type,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "public, no-cache",
    "Vary": "Accept-Encoding",
    "ETag": etag
  };
  if (path === "/download/webassembler.zip")
    headers["Content-Disposition"] = 'attachment; filename="webassembler.zip"';
  const tags = req.headers.get("If-None-Match")?.trim() || "";
  if (tags === "*" || [...tags.matchAll(/(?:W\/)?"([^"]*)"/g)].some(match => match[1] === digest))
    return new Response(null, {status:304, headers});
  headers["Content-Length"] = String(length);
  if (req.method === "HEAD") return new Response(null, {headers});
  if (!decoded.has(path)) decoded.set(path, Uint8Array.from(atob(base64), c => c.charCodeAt(0)));
  return new Response(decoded.get(path), {headers});
}
