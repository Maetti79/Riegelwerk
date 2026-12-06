// Only application-declared collections can be bound. Values always use parameters.
export function database(binding, collections) {
  const stmt = (sql, ...values) => binding.prepare(sql).bind(...values);
  function table(name) {
    const value = collections[name];
    if (!Object.hasOwn(collections, name) || !/^[a-z_]+$/.test(value)) throw Error("Unknown collection");
    return value;
  }
  return {
    async read(name, key) {
      const row = await stmt("SELECT data FROM " + table(name) + " WHERE id=?", key).first();
      return row ? JSON.parse(row.data) : null;
    },
    async list(name) {
      const rows = await stmt("SELECT data FROM " + table(name)).all();
      return rows.results.map(x => JSON.parse(x.data));
    },
    async save(name, id, record) {
      await stmt("INSERT INTO " + table(name) + " (id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data", id, JSON.stringify(record)).run();
      return record;
    },
    async remove(name, id) {
      return (await stmt("DELETE FROM " + table(name) + " WHERE id=?", id).run()).meta.changes;
    },
    batch(statements) {
      return binding.batch(statements.map(([sql, ...args]) => stmt(sql, ...args)));
    },
    stmt
  };
}
// Storage keys are relative to the application. Folder keys include a final slash.
export function validFilePath(path, folder = false) {
  if (typeof path !== "string" || path.length > 1024 || folder !== path.endsWith("/")) return false;
  const parts = (folder ? path.slice(0, -1) : path).split("/");
  return parts.every(part => part.length <= 180 && /^[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_. -]*$/u.test(part)
    && !part.includes("..") && !/[. ]$/.test(part) && !part.endsWith(".mime"));
}
export function files(bucket, prefix = "media/") {
  function key(path) {
    if (!validFilePath(path)) throw Error("Invalid file path");
    return prefix + path;
  }
  return {
    async read(path) {
      return bucket.get(key(path));
    },
    async size(path) {
      return (await bucket.head(key(path)))?.size ?? null;
    },
    async write(path, body, type = "application/octet-stream") {
      await bucket.put(key(path), typeof body === "string" ? new TextEncoder().encode(body) : body, {
        httpMetadata: {
          contentType: type
        }
      });
      return path;
    },
    async remove(path) {
      await bucket.delete(key(path));
    },
    async list(folder = "", limit = Infinity) {
      if (folder && !validFilePath(folder, true)) throw Error("Invalid folder");
      let cursor;
      const paths = [];
      do {
        const page = await bucket.list({
          prefix: prefix + folder,
          cursor
        });
        paths.push(...page.objects.map(x => x.key.slice(prefix.length)));
        if (paths.length > limit) throw Error("Too many files");
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return paths;
    }
  };
}
export function fail(code, status = 400) {
  const e = new Error(code);
  e.code = code;
  e.status = status;
  throw e;
}
export function form(schema, input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("form");
  for (const [name, rule] of Object.entries(schema)) {
    const v = input[name];
    if (!rule(v)) fail("field." + name);
  }
  return input;
}
export async function uploadImage(file, storage) {
  if (!file || !Number.isInteger(file.size) || file.size < 12 || file.size > 2 * 1024 * 1024) fail("image");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (...xs) => xs.every((v, i) => bytes[i] === v);
  const ext = starts(137, 80, 78, 71, 13, 10, 26, 10) ? "png" : starts(255, 216, 255) ? "jpeg" : starts(82, 73, 70, 70) && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP" ? "webp" : null;
  if (!ext) fail("image");
  const path = crypto.randomUUID() + "." + ext;
  await storage.write(path, bytes, "image/" + ext);
  return "/media/" + path;
}
