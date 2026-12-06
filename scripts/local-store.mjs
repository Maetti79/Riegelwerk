import { DatabaseSync } from "node:sqlite";
import { mkdirSync, statSync, readFileSync, readdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
export function sqliteAdapter(raw) {
  function prepare(sql) {
    return {
      bind(...values) {
        const query = raw.prepare(sql);
        return {
          async first() {
            return query.get(...values) || null;
          },
          async all() {
            return {
              results: query.all(...values)
            };
          },
          async run() {
            return {
              meta: {
                changes: Number(query.run(...values).changes)
              }
            };
          },
          _run() {
            return {
              meta: {
                changes: Number(query.run(...values).changes)
              }
            };
          }
        };
      }
    };
  }
  return {
    prepare,
    async batch(stmts) {
      raw.exec("BEGIN IMMEDIATE");
      try {
        const results = stmts.map(s => s._run());
        raw.exec("COMMIT");
        return results;
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
    }
  };
}
export function localStorage(dir) {
  mkdirSync(dir, {
    recursive: true
  });
  const raw = new DatabaseSync(join(dir, "shop.sqlite"));
  raw.exec("PRAGMA journal_mode=WAL");
  raw.exec("CREATE TABLE IF NOT EXISTS applied_migrations(name TEXT PRIMARY KEY)");
  for (const f of readdirSync(new URL("../drizzle/", import.meta.url)).filter(x => x.endsWith(".sql")).sort()) {
    if (raw.prepare("SELECT name FROM applied_migrations WHERE name=?").get(f)) continue;
    raw.exec("BEGIN");
    try {
      raw.exec(readFileSync(new URL("../drizzle/" + f, import.meta.url), "utf8"));
      raw.prepare("INSERT INTO applied_migrations VALUES(?)").run(f);
      raw.exec("COMMIT");
    } catch (e) {
      raw.exec("ROLLBACK");
      throw e;
    }
  }
  const folder = join(dir, "files");
  mkdirSync(folder, {
    recursive: true
  });
  const file = key => {
    if (key.includes("..") || key.startsWith("/")) throw Error("Invalid key");
    return join(folder, key);
  };
  const get = async key => {
    const p = file(key);
    if (!existsSync(p)) return null;
    const body = readFileSync(p);
    return {
      body,
      size: body.length,
      httpMetadata: {
        contentType: existsSync(p + ".mime") ? readFileSync(p + ".mime", "utf8") : "application/octet-stream"
      }
    };
  };
  return {
    DB: sqliteAdapter(raw),
    BUCKET: {
      get,
      async head(key) {
        const stat = statSync(file(key), { throwIfNoEntry: false });
        return stat?.isFile() ? { size: stat.size } : null;
      },
      async put(k, b, o) {
        const p = file(k);
        mkdirSync(dirname(p), {
          recursive: true
        });
        writeFileSync(p, new Uint8Array(b));
        writeFileSync(p + ".mime", o.httpMetadata.contentType);
      },
      async delete(k) {
        rmSync(file(k), {
          force: true
        });
        rmSync(file(k) + ".mime", {
          force: true
        });
      },
      async list({
        prefix
      }) {
        const base = file(prefix);
        if (!existsSync(base)) return {
          objects: [],
          truncated: false
        };
        return {
          objects: readdirSync(base, {
            recursive: true,
            withFileTypes: true
          }).filter(x => x.isFile() && !x.name.endsWith(".mime")).map(x => ({
            key: join(x.parentPath, x.name).slice(folder.length + 1)
          })),
          truncated: false
        };
      }
    },
    dispose: () => raw.close()
  };
}
