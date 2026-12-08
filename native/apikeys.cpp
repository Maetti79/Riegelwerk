#include "sql.hpp"
#include "storefront.hpp"
#include "vault.hpp"
#include <chrono>
#include <mutex>
#include <openssl/crypto.h>
#include <regex>
#include <unordered_map>

// Operator API keys for HTTP and MCP clients such as AI agents and scripts.
//
// A key acts for the administrator who created it, limited to the scopes it
// was given. Scopes are declared per action in operations.json. A key can
// never manage keys or accounts, never confirm a password and never act as a
// customer. The secret is shown once; the database keeps only an HMAC.
//
// Token: rgl_<12 hex id>_<64 hex secret>
namespace rgl {
namespace {
constexpr int maxKeys = 20;
// HTTP and MCP resolve a key twice per call, so this allows about 300 calls a minute.
constexpr int perMinute = 600;
const std::vector<std::string> &knownScopes() {
  static const std::vector<std::string> list{"shop:read", "catalog:write", "orders:write", "payments:write",
                                             "settings:write"};
  return list;
}
struct Window {
  int64_t minute = 0;
  int count = 0;
  int64_t touched = 0;
};
std::mutex windowsMutex;
std::unordered_map<std::string, Window> windows;
} // namespace

void Storefront::initApiKeys() {
  Connection c(app.databaseFile);
  c.exec("CREATE TABLE IF NOT EXISTS api_keys(id TEXT PRIMARY KEY,account TEXT NOT NULL,name TEXT NOT NULL,"
         "scopes TEXT NOT NULL,hash TEXT NOT NULL UNIQUE,created INTEGER NOT NULL,expires INTEGER NOT NULL,"
         "last_used INTEGER,revoked INTEGER);"
         "CREATE TABLE IF NOT EXISTS api_audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,key TEXT NOT NULL,"
         "at INTEGER NOT NULL,action TEXT NOT NULL,status INTEGER NOT NULL);"
         "CREATE INDEX IF NOT EXISTS api_audit_key ON api_audit(key,seq);");
  // The time of the last password or passkey proof of a session.
  Query column(c.db, "SELECT 1 FROM pragma_table_info('customer_sessions') WHERE name='confirmed'");
  const bool present = column.row();
  column.release();
  if (!present) c.exec("ALTER TABLE customer_sessions ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 0;");
}

CustomerSession Storefront::apiKeySession(const std::string &token) const {
  static const std::regex shape("rgl_([a-f0-9]{12})_[a-f0-9]{64}");
  std::smatch m;
  if (!std::regex_match(token, m, shape)) throw RequestError(401, "login");
  const auto id = m[1].str();
  Connection c(app.databaseFile);
  Query q(c.db,
          "SELECT k.hash,k.scopes,u.id,u.contact FROM api_keys k JOIN customer_accounts u ON u.id=k.account "
          "WHERE k.id=? AND k.revoked IS NULL AND k.expires>unixepoch() AND u.admin=1",
          {id});
  const auto digest = app.vault->index("api.key.v1", token);
  if (!q.row() || q.text(0).size() != digest.size() ||
      CRYPTO_memcmp(q.text(0).data(), digest.data(), digest.size()) != 0)
    throw RequestError(401, "login");
  CustomerSession me;
  me.token = token;
  me.user = q.text(2);
  me.owner = "u:" + me.user;
  me.admin = true;
  me.apiKey = id;
  for (const auto &scope : Json::parse(q.text(1))) me.scopes.insert(scope.get<std::string>());
  const auto contact = app.vault->open("formwerk/account/" + me.user + "/contact/v1", Json::parse(q.text(3)));
  me.email = contact.at("email");
  me.name = contact.at("name");
  q.release();
  // A fixed window per key and minute, kept in memory.
  const auto now = std::chrono::duration_cast<std::chrono::seconds>(
                       std::chrono::system_clock::now().time_since_epoch()).count();
  bool touch = false;
  {
    std::lock_guard lock(windowsMutex);
    auto &w = windows[id];
    if (w.minute != now / 60) w = {now / 60, 0, w.touched};
    if (++w.count > perMinute) throw RequestError(429, "busy");
    if (now - w.touched >= 60) {
      w.touched = now;
      touch = true;
    }
  }
  if (touch) {
    Transaction tx(c);
    Query(c.db, "UPDATE api_keys SET last_used=unixepoch() WHERE id=?", {id}).row();
    tx.commit();
  }
  return me;
}

void Storefront::auditKey(const CustomerSession &me, const std::string &action, int status) const {
  if (me.apiKey.empty()) return;
  Connection c(app.databaseFile);
  Transaction tx(c);
  Query(c.db, "INSERT INTO api_audit(key,at,action,status) VALUES(?,unixepoch(),?,?)",
        {me.apiKey, action, std::to_string(status)}).row();
  // Keep the newest 10,000 entries per key.
  Query(c.db, "DELETE FROM api_audit WHERE key=? AND seq<=(SELECT seq FROM api_audit WHERE key=? "
              "ORDER BY seq DESC LIMIT 1 OFFSET 10000)", {me.apiKey, me.apiKey}).row();
  tx.commit();
}

Json Storefront::apiKeyAction(const CustomerSession &me, const std::string &name, const Json &in) {
  if (!me.admin || !me.apiKey.empty()) throw RequestError(403, "adminOnly");
  Connection c(app.databaseFile);
  if (name == "apikey.list") {
    Json rows = Json::array();
    Query q(c.db, "SELECT k.id,k.name,k.scopes,k.created,k.expires,k.last_used,k.revoked,"
                  "(SELECT count(*) FROM api_audit a WHERE a.key=k.id) FROM api_keys k ORDER BY k.created DESC");
    while (q.row())
      rows.push_back({{"id", q.text(0)}, {"name", q.text(1)}, {"scopes", Json::parse(q.text(2))},
                      {"created", sqlite3_column_int64(q.s, 3)}, {"expires", sqlite3_column_int64(q.s, 4)},
                      {"lastUsed", sqlite3_column_type(q.s, 5) == SQLITE_NULL ? Json(nullptr) : Json(sqlite3_column_int64(q.s, 5))},
                      {"revoked", sqlite3_column_type(q.s, 6) != SQLITE_NULL},
                      {"calls", sqlite3_column_int64(q.s, 7)}});
    return rows;
  }
  if (name == "apikey.create") {
    const auto label = in.value("name", Json());
    if (!label.is_string() || label.get_ref<const std::string &>().empty() || label.get_ref<const std::string &>().size() > 60 ||
        std::any_of(label.get_ref<const std::string &>().begin(), label.get_ref<const std::string &>().end(),
                    [](unsigned char ch) { return ch < 32 || ch == 127; }))
      throw RequestError(400, "field.name");
    const auto requested = in.value("scopes", Json());
    if (!requested.is_array() || requested.empty() || requested.size() > knownScopes().size())
      throw RequestError(400, "field.scopes");
    std::set<std::string> scopes;
    for (const auto &scope : requested) {
      if (!scope.is_string() || std::find(knownScopes().begin(), knownScopes().end(), scope.get<std::string>()) == knownScopes().end())
        throw RequestError(400, "field.scopes");
      scopes.insert(scope.get<std::string>());
    }
    const auto days = in.value("days", Json(90));
    if (!days.is_number_integer() || days < 1 || days > 365) throw RequestError(400, "field.days");
    const auto id = randomHex(6), token = "rgl_" + id + "_" + randomHex(32);
    Transaction tx(c);
    Query count(c.db, "SELECT count(*) FROM api_keys WHERE revoked IS NULL AND expires>unixepoch()");
    count.row();
    if (sqlite3_column_int(count.s, 0) >= maxKeys) throw RequestError(409, "keyLimit");
    count.release();
    Query(c.db, "INSERT INTO api_keys(id,account,name,scopes,hash,created,expires) "
                "VALUES(?,?,?,?,?,unixepoch(),unixepoch()+86400*CAST(? AS INTEGER))",
          {id, me.user, label.get<std::string>(), Json(scopes).dump(), app.vault->index("api.key.v1", token),
           std::to_string(days.get<int>())}).row();
    Query(c.db, "INSERT INTO shop_events(owner,name,detail) VALUES(?,'apikey.created',?)",
          {me.owner, Json{{"id", id}}.dump()}).row();
    tx.commit();
    return {{"id", id}, {"token", token}, {"scopes", scopes}, {"days", days}};
  }
  if (name == "apikey.revoke") {
    const auto id = in.value("id", Json());
    if (!id.is_string() || !std::regex_match(id.get<std::string>(), std::regex("[a-f0-9]{12}")))
      throw RequestError(400, "field.id");
    Transaction tx(c);
    Query(c.db, "UPDATE api_keys SET revoked=unixepoch() WHERE id=? AND revoked IS NULL", {id}).row();
    if (!sqlite3_changes(c.db)) throw RequestError(404, "missing");
    tx.commit();
    return true;
  }
  throw RequestError(404, "missing");
}
} // namespace rgl
