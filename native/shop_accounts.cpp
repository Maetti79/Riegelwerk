#include "storefront.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <algorithm>
#include <charconv>
#include <ctime>
#include <openssl/crypto.h>
#include <regex>

namespace rgl {
std::string normalizeEmail(const Json &value) {
  if (!value.is_string())
    throw RequestError(400, "field.email");
  auto s = value.get<std::string>();
  if (s.size() > 254 ||
      !std::regex_match(
          s, std::regex(R"([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63})")))
    throw RequestError(400, "field.email");
  std::transform(s.begin(), s.end(), s.begin(),
                 [](unsigned char c) { return std::tolower(c); });
  return s;
}
std::string emailIndex(const Vault &vault, const std::string &email) {
  return vault.index("formwerk.account.email.v1", email);
}
namespace {
std::string fingerprint(const Vault &vault, const std::string &email) { return emailIndex(vault, email); }
} // namespace
void throttle(sqlite3 *db, const std::string &key, int limit) {
  Query(db, "DELETE FROM login_limits WHERE until<=unixepoch()").row();
  Query(db,
        "INSERT INTO login_limits VALUES(?,1,unixepoch()+300) ON CONFLICT(id) "
        "DO UPDATE SET attempts=attempts+1",
        {key})
      .row();
  Query q(db, "SELECT attempts FROM login_limits WHERE id=?", {key});
  q.row();
  if (sqlite3_column_int(q.s, 0) > limit)
    throw RequestError(429, "busy");
}
static int attempts(sqlite3 *db, const std::string &key) {
  Query(db, "DELETE FROM login_limits WHERE until<=unixepoch()").row();
  Query q(db, "SELECT attempts FROM login_limits WHERE id=?", {key});
  return q.row() ? sqlite3_column_int(q.s, 0) : 0;
}
static void recordFailure(sqlite3 *db, const std::string &key) {
  Query(db,
        "INSERT INTO login_limits VALUES(?,1,unixepoch()+300) ON CONFLICT(id) "
        "DO UPDATE SET attempts=attempts+1",
        {key})
      .row();
}
std::string Storefront::tokenFromCookie(const std::string &cookie) {
  static const std::regex re("(?:^|; *)rgl_session=([a-f0-9]{64})(?:;|$)");
  std::smatch m;
  if (std::regex_search(cookie, m, re)) return m[1].str();
  static const std::regex legacy("(?:^|; *)wa_session=([a-f0-9]{64})(?:;|$)");
  return std::regex_search(cookie, m, legacy) ? m[1].str() : "";
}
std::string Storefront::cookie(const std::string &token, bool secure) const {
  return "rgl_session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
         (token.empty() ? "0" : "604800") + (secure ? "; Secure" : "");
}
CustomerSession Storefront::session(const std::string &token, bool create) const {
  if (token.starts_with("rgl_")) return apiKeySession(token);
  Connection c(app.databaseFile);
  CustomerSession me;
  bool known = false;
  if (!token.empty()) {
    Query q(c.db,
            "SELECT s.owner,coalesce(u.id,''),u.contact,u.admin,s.confirmed>unixepoch()-600 FROM "
            "customer_sessions s LEFT JOIN customer_accounts u ON "
            "s.owner='u:'||u.id WHERE s.hash=? AND s.expires>unixepoch()",
            {app.sessionIndex(token)});
    if (q.row()) {
      known = true;
      if (q.text(0) != "retired") {
        me.token = token;
        me.owner = q.text(0);
        me.user = q.text(1);
        me.admin = sqlite3_column_int(q.s, 3) == 1;
        me.confirmed = sqlite3_column_int(q.s, 4) == 1;
        if (!me.user.empty()) {
          auto contact =
              app.vault->open(contactKey(me.user), Json::parse(q.text(2)));
          me.email = contact.at("email");
          me.name = contact.at("name");
        }
        return me;
      }
    }
  }
  const auto now = static_cast<unsigned long>(std::time(nullptr));
  // Read-only guests carry an authenticated, short-lived nonce. Their first
  // cart or login action creates a normal seven-day session with the same
  // owner.
  auto signature = [&](const std::string &nonce) {
    return app.vault->index("formwerk.guest.ticket.v1", nonce).substr(0, 32);
  };
  if (!known && token.size() == 64) {
    auto nonce = token.substr(0, 32);
    unsigned long issued = 0;
    auto parsed = std::from_chars(nonce.data(), nonce.data() + 8, issued, 16);
    if (parsed.ec == std::errc{} && parsed.ptr == nonce.data() + 8 &&
        issued <= now && now - issued < 3600 &&
        CRYPTO_memcmp(signature(nonce).data(), token.data() + 32, 32) == 0) {
      me.token = token;
      me.owner = "g:" + nonce;
      return me;
    }
  }
  if (!create)
    throw RequestError(401, "login");
  char stamp[9]{};
  std::snprintf(stamp, sizeof(stamp), "%08x", static_cast<unsigned>(now));
  auto nonce = std::string(stamp) + randomHex(12);
  me.owner = "g:" + nonce;
  me.token = nonce + signature(nonce);
  me.fresh = true;
  return me;
}
CustomerSession Storefront::viewer(const std::string &token) const {
  try {
    return session(token, false);
  } catch (const RequestError &) {
    return {};
  }
}
void Storefront::reapSessions() const {
  Connection c(app.databaseFile);
  c.exec("DELETE FROM customer_sessions WHERE expires<=unixepoch();"
         "DELETE FROM login_limits WHERE until<=unixepoch();");
}
void Storefront::preserveGuest(const CustomerSession &me,
                             const std::string &peer) const {
  Connection c(app.databaseFile);
  Transaction tx(c);
  auto hash = app.sessionIndex(me.token);
  Query prior(
      c.db,
      "SELECT owner,expires>unixepoch() FROM customer_sessions WHERE hash=?",
      {hash});
  if (prior.row()) {
    if (prior.text(0) != me.owner || !sqlite3_column_int(prior.s, 1))
      throw RequestError(401, "login");
  } else {
    Query count(
        c.db, "SELECT count(*) FROM customer_sessions WHERE owner GLOB 'g:*'");
    count.row();
    if (sqlite3_column_int(count.s, 0) >= 10000)
      throw RequestError(429, "busy");
    throttle(c.db, app.vault->index("guest.source", peer), 60);
    Query(c.db, "INSERT INTO customer_sessions(hash,owner,expires) VALUES(?,?,unixepoch()+604800)",
          {hash, me.owner})
        .row();
  }
  tx.commit();
}
Reply Storefront::auth(const CustomerSession &me, const std::string &mode,
                     const Json &input, bool secure, const std::string &peer) {
  Connection c(app.databaseFile);
  Reply reply;
  if (mode == "logout") {
    Query(c.db, "DELETE FROM customer_sessions WHERE hash=?",
          {app.sessionIndex(me.token)})
        .row();
    reply.headers["Set-Cookie"] = cookie("", secure);
    reply.value = true;
    return reply;
  }
  if (mode != "login" && mode != "signup" && mode != "complete")
    throw RequestError(404, "missing");
  if (!me.user.empty() || !input.is_object())
    throw RequestError(400, "form");
  std::string id, encoded, contact, email, idx, language, displayName;
  if (mode != "complete") {
    email = normalizeEmail(input.value("email", Json(nullptr)));
    idx = fingerprint(*app.vault, email);
    std::string password = input.value("password", std::string());
    if (password.size() < 1 || password.size() > 1024 ||
        (mode == "signup" && password.size() < 12))
      throw RequestError(400, "field.password");
    throttle(c.db, app.vault->index("auth.peer", peer), 80);
    // Only failed passwords count against an account, per source and in total.
    // A single source cannot lock out the owner, and a successful sign-in
    // costs nothing. The total limit still caps distributed guessing.
    const auto bySource = app.vault->index("auth.failure.source", idx + "/" + peer),
               byAccount = app.vault->index("auth.failure.account", idx);
    if (mode == "login" && (attempts(c.db, bySource) >= 10 ||
                            attempts(c.db, byAccount) >= 200))
      throw RequestError(429, "busy");
    if (mode == "signup")
      throttle(c.db, app.vault->index("auth.identifier", idx + "/" + peer), 20);
    if (mode == "signup") {
      std::string name = input.value("name", std::string());
      if (name.size() < 2 || name.size() > 100 ||
          name.find_first_not_of(" \t\n\r") == name.npos)
        throw RequestError(400, "field.name");
      id = randomHex(16);
      encoded = hashPassword(password);
      const auto lang = input.value("lang", Json("en"));
      language = lang.is_string() && std::regex_match(lang.get<std::string>(), std::regex("de|en|fr|it|es"))
                     ? lang.get<std::string>() : "en";
      displayName = name;
      contact =
          app.vault->seal(contactKey(id), {{"email", email}, {"name", name}, {"lang", language}})
              .dump();
    } else {
      {
        Query q(c.db,
                "SELECT id,password_hash FROM customer_accounts WHERE "
                "email_index=?",
                {idx});
        if (q.row()) {
          id = q.text(0);
          encoded = q.text(1);
        }
      }
      static const std::string dummy = hashPassword(randomHex(24));
      if (!verifyPassword(password, id.empty() ? dummy : encoded) || id.empty()) {
        recordFailure(c.db, bySource);
        recordFailure(c.db, byAccount);
        throw RequestError(401, "credentials");
      }
    }
  }
  Transaction tx(c);
  if (mode == "login") {
    Query k(c.db, "SELECT id FROM passkeys WHERE user=? LIMIT 1", {id});
    if (k.row()) {
      reply.value = newChallenge(c.db, me, id, false);
      tx.commit();
      return reply;
    }
  }
  if (mode == "complete") {
    auto ticket = input.value("ticket", "");
    Query q(c.db,
            "SELECT user FROM webauthn_requests WHERE id=? AND guest=? AND "
            "mode='get' AND ok=1 AND expires>unixepoch()",
            {tokenHash(ticket), app.sessionIndex(me.token)});
    if (!q.row())
      throw RequestError(401, "passkeyPending");
    id = q.text(0);
    Query(c.db, "DELETE FROM webauthn_requests WHERE id=?", {tokenHash(ticket)})
        .row();
  }
  Query(c.db,
        "UPDATE customer_sessions SET owner='retired',expires=unixepoch()+3600 "
        "WHERE hash=? AND owner=? AND "
        "expires>unixepoch()",
        {app.sessionIndex(me.token), me.owner})
      .row();
  if (sqlite3_changes(c.db) != 1)
    throw RequestError(401, "login");
  if (mode == "signup") {
    Query(c.db,
          "INSERT OR IGNORE INTO "
          "customer_accounts(id,email_index,password_hash,contact,admin) "
          "VALUES(?,?,?,?,0)",
          {id, idx, encoded, contact})
        .row();
    if (sqlite3_changes(c.db) != 1)
      throw RequestError(409, "accountExists");
    queueVerification(c.db, id, email, displayName, language);
  }
  auto owner = "u:" + id;
  // A deliberate currency choice made in the guest basket follows that basket.
  Query(c.db,"INSERT INTO shop_currency(owner,iso) SELECT ?,iso FROM shop_currency WHERE owner=? "
             "ON CONFLICT(owner) DO UPDATE SET iso=excluded.iso",{owner,me.owner}).row();
  Query(c.db,"DELETE FROM shop_currency WHERE owner=?",{me.owner}).row();
  Query(c.db, "UPDATE shop_events SET owner=? WHERE owner=?", {owner, me.owner})
      .row();
  Query(c.db, "INSERT INTO shop_events(owner,name,detail) VALUES(?,?,'{}')",
        {owner,
         mode == "signup" ? "account.registered" : "account.authenticated"})
      .row();
  Query(c.db,
        "INSERT OR IGNORE INTO basket_requests SELECT ?,key,product,qty FROM "
        "basket_requests WHERE owner=?",
        {owner, me.owner})
      .row();
  Query(c.db, "DELETE FROM basket_requests WHERE owner=?", {me.owner}).row();
  Query(c.db,
        "INSERT INTO basket(owner,product,qty) SELECT ?,product,qty FROM "
        "basket WHERE owner=? ON CONFLICT(owner,product) DO UPDATE SET "
        "qty=min(99,basket.qty+excluded.qty)",
        {owner, me.owner})
      .row();
  Query(c.db, "DELETE FROM basket WHERE owner=?", {me.owner}).row();
  Query(c.db, "UPDATE purchases SET owner=? WHERE owner=?", {owner, me.owner})
      .row();
  auto next = randomHex(32);
  // Signing in with a password or passkey counts as a fresh confirmation.
  Query(c.db, "INSERT INTO customer_sessions(hash,owner,expires,confirmed) VALUES(?,?,unixepoch()+604800,unixepoch())",
        {app.sessionIndex(next), owner})
      .row();
  tx.commit();
  reply.headers["Set-Cookie"] = cookie(next, secure);
  reply.value = true;
  return reply;
}
Json Storefront::confirmPassword(const CustomerSession &me, const Json &input, const std::string &peer) {
  if (me.user.empty() || !me.apiKey.empty()) throw RequestError(401, "login");
  const auto password = input.is_object() ? input.value("password", Json()) : Json();
  if (!password.is_string() || password.get_ref<const std::string &>().empty() ||
      password.get_ref<const std::string &>().size() > 1024)
    throw RequestError(400, "field.password");
  Connection c(app.databaseFile);
  const auto key = app.vault->index("confirm.failure", me.user);
  std::string encoded;
  {
    Query q(c.db, "SELECT password_hash FROM customer_accounts WHERE id=?", {me.user});
    if (!q.row()) throw RequestError(401, "login");
    encoded = q.text(0);
  }
  if (attempts(c.db, key) >= 10) throw RequestError(429, "busy");
  if (!verifyPassword(password.get<std::string>(), encoded)) {
    Transaction tx(c);
    recordFailure(c.db, key);
    throttle(c.db, app.vault->index("confirm.peer", peer), 30);
    tx.commit();
    throw RequestError(401, "credentials");
  }
  Transaction tx(c);
  Query(c.db, "UPDATE customer_sessions SET confirmed=unixepoch() WHERE hash=? AND owner=?",
        {app.sessionIndex(me.token), me.owner}).row();
  tx.commit();
  return {{"confirmed", true}, {"seconds", 600}};
}
void Storefront::confirmMailbox(const std::string &email) {
  Connection c(app.databaseFile);
  auto index = fingerprint(*app.vault, normalizeEmail(email));
  // Read and write in one write transaction. A read snapshot cannot become a
  // write in WAL mode once the running server has committed in between.
  Transaction tx(c);
  Query q(c.db, "SELECT id FROM customer_accounts WHERE email_index=?",
          {index});
  if (!q.row())
    throw std::runtime_error("Account not found");
  const auto account = q.text(0);
  q.release();
  Query(c.db,
        "INSERT OR REPLACE INTO confirmed_mailboxes(account,email_index) "
        "VALUES(?,?)",
        {account, index})
      .row();
  tx.commit();
}
void Storefront::grant(const std::string &email) {
  Connection c(app.databaseFile);
  Query(c.db, "UPDATE customer_accounts SET admin=1 WHERE email_index=?",
        {fingerprint(*app.vault, normalizeEmail(email))})
      .row();
  if (sqlite3_changes(c.db) != 1)
    throw std::runtime_error("Account not found");
}
} // namespace rgl
