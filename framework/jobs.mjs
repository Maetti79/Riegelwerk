// Persistent, at-least-once queue. Claims and completions use independent lease tokens.
export function jobQueue(binding, handlers, {
  now = Date.now,
  leaseMs = 120000,
  maxAttempts = 3,
  scope = "app"
} = {}) {
  const sql = (q, ...args) => binding.prepare(q).bind(...args);
  async function get(id) {
    const row = await sql("SELECT id,name,state,attempt,due,result,error FROM jobs WHERE id=? AND scope=?", id, scope).first();
    return row ? {
      ...row,
      result: row.result == null ? null : JSON.parse(row.result)
    } : null;
  }
  async function enqueue(name, payload = null, delaySeconds = 0, key = null) {
    if (!Object.hasOwn(handlers, name) || typeof handlers[name] !== "function") throw Error("Unknown job handler");
    if (!Number.isSafeInteger(delaySeconds) || delaySeconds < 0 || delaySeconds > 31536000) throw Error("Invalid job delay");
    if (key !== null && (typeof key !== "string" || key.length < 1 || key.length > 160)) throw Error("Invalid job key");
    const id = crypto.randomUUID(),
      body = JSON.stringify(payload);
    if (typeof body !== "string" || new TextEncoder().encode(body).length > 65536) throw Error("Invalid job payload");
    await sql("INSERT INTO jobs(id,scope,name,payload,dedupe,due,state,attempt) VALUES(?,?,?,?,?,?,'queued',0) ON CONFLICT(scope,name,dedupe) DO NOTHING", id, scope, name, body, key, now() + delaySeconds * 1000).run();
    if (key === null) return id;
    return (await sql("SELECT id FROM jobs WHERE scope=? AND name=? AND dedupe=?", scope, name, key).first()).id;
  }
  async function runNext() {
    const stamp = now(),
      token = crypto.randomUUID();
    await sql("UPDATE jobs SET state='failed',error='lease expired',token=NULL,lease_until=NULL WHERE scope=? AND state='running' AND lease_until<=? AND attempt>=?", scope, stamp, maxAttempts).run();
    const row = await sql(`UPDATE jobs SET state='running', attempt=attempt+1,token=?,lease_until=?
      WHERE id=(SELECT id FROM jobs WHERE scope=? AND attempt<? AND
      ((state='queued' AND due<=?) OR (state='running' AND lease_until<=?)) ORDER BY due,id LIMIT 1)
      RETURNING id,name,payload,attempt`, token, stamp + leaseMs, scope, maxAttempts, stamp, stamp).first();
    if (!row) return false;
    const renewal = setInterval(() => {
      sql("UPDATE jobs SET lease_until=? WHERE id=? AND token=?", now() + leaseMs, row.id, token).run().catch(() => {});
    }, Math.max(100, Math.floor(leaseMs / 3)));
    try {
      const handler = handlers[row.name];
      if (!Object.hasOwn(handlers, row.name) || typeof handler !== "function") throw Error("Handler is unavailable");
      const result = JSON.stringify((await handler(JSON.parse(row.payload), {
        id: row.id,
        attempt: row.attempt
      })) ?? null);
      if (new TextEncoder().encode(result).length > 65536) throw Error("Job result is too large");
      await sql("UPDATE jobs SET state='done',result=?,error=NULL,token=NULL,lease_until=NULL WHERE id=? AND token=?", result, row.id, token).run();
    } catch (error) {
      const final = row.attempt >= maxAttempts;
      await sql("UPDATE jobs SET state=?,due=?,error=?,token=NULL,lease_until=NULL WHERE id=? AND token=?", final ? "failed" : "queued", now() + 1000 * 2 ** Math.min(row.attempt - 1, 8), String(error.message || "Job failed").slice(0, 240), row.id, token).run();
    } finally {
      clearInterval(renewal);
    }
    return true;
  }
  async function drain(limit = 4) {
    let count = 0;
    while (count < limit && (await runNext())) count++;
    return count;
  }
  return {
    enqueue,
    get,
    runNext,
    drain
  };
}
