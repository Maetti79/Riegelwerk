#include "storefront.hpp"
#include "input_json.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <fido.h>
#include <fido/es256.h>
#include <openssl/sha.h>
#include <regex>

namespace rgl {
std::string base64(const std::string &);
std::string decode64(const std::string &);
namespace {
void need(bool ok) {
  if (!ok)
    throw RequestError(400, "passkeyFailed");
}
std::string url64(const std::string &x) {
  auto s = base64(x);
  for (auto &c : s) {
    if (c == '+')
      c = '-';
    else if (c == '/')
      c = '_';
  }
  s.erase(s.find_last_not_of('=') + 1);
  return s;
}
std::string un64(const std::string &x) {
  need(
      !x.empty() && x.size() < 32768 &&
      x.find_first_not_of(
          "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_") ==
          x.npos);
  auto s = x;
  for (auto &c : s) {
    if (c == '-')
      c = '+';
    else if (c == '_')
      c = '/';
  }
  while (s.size() % 4)
    s += '=';
  auto v = decode64(s);
  need(url64(v) == x);
  return v;
}
auto asBytes(const std::string &s) {
  return reinterpret_cast<const unsigned char *>(s.data());
}
std::string digest(const std::string &s) {
  unsigned char d[32];
  SHA256(asBytes(s), s.size(), d);
  return std::string(reinterpret_cast<char *>(d), 32);
}
std::pair<std::string, std::string> originFor(App &app) {
  auto origin = app.settings.value("publicOrigin", "");
  if (origin.empty() && settingEnvironment("RGL_PUBLIC_ORIGIN"))
    origin = settingEnvironment("RGL_PUBLIC_ORIGIN");
  std::smatch match;
  if (!std::regex_match(origin, match,
                        std::regex(R"(https://([a-z0-9.-]+)(:[0-9]{1,5})?)")))
    throw RequestError(503, "passkeyUnavailable");
  return {origin, match[1].str()};
}
Json allowed(sqlite3 *db, const std::string &user) {
  Query q(db, "SELECT id FROM passkeys WHERE user=?", {user});
  Json a = Json::array();
  while (q.row())
    a.push_back({{"id", q.text(0)}, {"type", "public-key"}});
  return a;
}
struct Cred {
  fido_cred_t *p = fido_cred_new();
  ~Cred() { fido_cred_free(&p); }
};
struct Assertion {
  fido_assert_t *p = fido_assert_new();
  ~Assertion() { fido_assert_free(&p); }
};
struct Key {
  es256_pk_t *p = es256_pk_new();
  ~Key() { es256_pk_free(&p); }
};
} // namespace
void Storefront::initPasskeys() {
  fido_init(0);
  Connection c(app.databaseFile);
  c.exec("CREATE TABLE IF NOT EXISTS passkeys(id TEXT PRIMARY KEY,user TEXT "
         "NOT NULL,pub TEXT NOT NULL,counter INTEGER NOT NULL);CREATE INDEX IF "
         "NOT EXISTS passkey_user ON passkeys(user);CREATE TABLE IF NOT EXISTS "
         "webauthn_requests(id TEXT PRIMARY KEY,user TEXT NOT NULL,guest TEXT "
         "NOT NULL,mode TEXT NOT NULL,challenge TEXT NOT NULL,expires INTEGER "
         "NOT NULL,ok INTEGER NOT NULL DEFAULT 0);");
}
Json Storefront::newChallenge(sqlite3 *db, const CustomerSession &me,
                            const std::string &user, bool enroll) {
  auto [origin, rp] = originFor(app);
  auto id = randomHex(24), challenge = url64(randomHex(32));
  auto creds = allowed(db, user);
  Query(db, "DELETE FROM webauthn_requests WHERE expires<=unixepoch()").row();
  Query(db,
        "INSERT INTO webauthn_requests(id,user,guest,mode,challenge,expires) "
        "VALUES(?,?,?,?,?,unixepoch()+300)",
        {tokenHash(id), user, app.sessionIndex(me.token),
         enroll ? "create" : "get", challenge})
      .row();
  if (!enroll)
    return {{"signed", false},
            {"requiresPasskey", true},
            {"ticket", id},
            {"verificationUrl", origin + "/en/passkey#" + id}};
  return {
      {"ticket", id},
      {"publicKey",
       {{"challenge", challenge},
        {"rp", {{"id", rp}, {"name", "Riegelwerk"}}},
        {"user",
         {{"id", url64(user)}, {"name", me.email}, {"displayName", me.name}}},
        {"pubKeyCredParams",
         Json::array({{{"type", "public-key"}, {"alg", -7}}})},
        {"authenticatorSelection",
         {{"userVerification", "required"}, {"residentKey", "preferred"}}},
        {"attestation", "none"},
        {"excludeCredentials", creds},
        {"timeout", 120000}}}};
}
Json Storefront::passkeyAction(const CustomerSession &me, const std::string &op,
                             const Json &in, const std::string &peer) {
  auto [origin, rp] = originFor(app);
  Connection c(app.databaseFile);
  if (op == "passkey.enroll") {
    // Reserve each attempt before running the expensive password hash.
    throttle(c.db, app.vault->index("enroll.peer", peer), 40);
    throttle(c.db, app.vault->index("enroll.account", me.user), 10);
    throttle(c.db, app.vault->index("enroll.session", me.token), 6);
    {
      Query q(c.db, "SELECT password_hash FROM customer_accounts WHERE id=?",
              {me.user});
      auto pwd = in.value("password", "");
      if (!q.row() || pwd.empty() || pwd.size() > 1024 ||
          !verifyPassword(pwd, q.text(0)))
        throw RequestError(401, "credentials");
    }
    Transaction tx(c);
    auto count = allowed(c.db, me.user).size();
    if (count >= 8)
      throw RequestError(409, "busy");
    if (count && !in.contains("proof")) {
      auto assertion = newChallenge(c.db, me, me.user, false);
      tx.commit();
      return assertion;
    }
    if (count) {
      auto proof = in.value("proof", "");
      Query(c.db,
            "DELETE FROM webauthn_requests WHERE id=? AND user=? AND guest=? "
            "AND mode='get' AND ok=1 AND expires>unixepoch()",
            {tokenHash(proof), me.user, app.sessionIndex(me.token)})
          .row();
      need(sqlite3_changes(c.db) == 1);
    }
    auto creation = newChallenge(c.db, me, me.user, true);
    if (count)
      Query(c.db, "UPDATE webauthn_requests SET mode='create-extra' WHERE id=?",
            {tokenHash(creation.at("ticket"))})
          .row();
    tx.commit();
    return creation;
  }
  auto ticket = in.value("ticket", "");
  need(ticket.size() == 48);
  Transaction tx(c);
  Query q(c.db,
          "SELECT user,mode,challenge,guest FROM webauthn_requests WHERE id=? "
          "AND expires>unixepoch() AND ok=0",
          {tokenHash(ticket)});
  if (!q.row())
    throw RequestError(400, "passkeyFailed");
  auto user = q.text(0), mode = q.text(1), challenge = q.text(2);
  bool enrolling = mode == "create" || mode == "create-extra";
  if (enrolling)
    need(!me.user.empty() && user == me.user &&
         app.sessionIndex(me.token) == q.text(3));
  if (op == "passkey.options") {
    need(!enrolling);
    return {{"publicKey",
             {{"challenge", challenge},
              {"rpId", rp},
              {"allowCredentials", allowed(c.db, user)},
              {"userVerification", "required"},
              {"timeout", 120000}}}};
  }
  auto id = in.value("id", ""), client = un64(in.value("client", ""));
  auto cd = inputJson(client);
  need(cd.is_object() &&
       cd.value("type", "") ==
           (enrolling ? "webauthn.create" : "webauthn.get") &&
       cd.value("challenge", "") == challenge &&
       cd.value("origin", "") == origin && !cd.value("crossOrigin", false) &&
       !cd.contains("topOrigin"));
  auto raw = un64(in.value("authData", ""));
  need(raw.size() >= 37 && raw.substr(0, 32) == digest(rp) &&
       (static_cast<unsigned char>(raw[32]) & 5) == 5);
  if (enrolling) {
    auto existing = allowed(c.db, user).size();
    need(existing < 8 && (!existing || mode == "create-extra"));
    Cred cr;
    need(cr.p && fido_cred_set_type(cr.p, COSE_ES256) == FIDO_OK &&
         fido_cred_set_authdata_raw(cr.p, asBytes(raw), raw.size()) == FIDO_OK);
    need(fido_cred_id_len(cr.p) > 0 && fido_cred_pubkey_len(cr.p) == 64 &&
         id == url64(std::string(
                   reinterpret_cast<const char *>(fido_cred_id_ptr(cr.p)),
                   fido_cred_id_len(cr.p))));
    Query(c.db, "INSERT OR IGNORE INTO passkeys VALUES(?,?,?,?)",
          {id, user,
           base64(std::string(
               reinterpret_cast<const char *>(fido_cred_pubkey_ptr(cr.p)), 64)),
           std::to_string(fido_cred_sigcount(cr.p))})
        .row();
    need(sqlite3_changes(c.db) == 1);
    Query(c.db, "DELETE FROM customer_sessions WHERE owner=? AND hash<>?",
          {me.owner, app.sessionIndex(me.token)})
        .row();
    Query(c.db, "DELETE FROM webauthn_requests WHERE id=?", {tokenHash(ticket)})
        .row();
  } else {
    Query k(c.db, "SELECT pub,counter FROM passkeys WHERE id=? AND user=?",
            {id, user});
    need(k.row());
    auto pub = decode64(k.text(0)), sig = un64(in.value("signature", "")),
         hash = digest(client);
    if (in.contains("userHandle") && !in["userHandle"].is_null())
      need(un64(in.at("userHandle")) == user);
    Assertion a;
    Key key;
    need(key.p && a.p &&
         es256_pk_from_ptr(key.p, asBytes(pub), pub.size()) == FIDO_OK &&
         fido_assert_set_count(a.p, 1) == FIDO_OK &&
         fido_assert_set_rp(a.p, rp.c_str()) == FIDO_OK &&
         fido_assert_set_clientdata_hash(a.p, asBytes(hash), hash.size()) ==
             FIDO_OK &&
         fido_assert_set_authdata_raw(a.p, 0, asBytes(raw), raw.size()) ==
             FIDO_OK &&
         fido_assert_set_sig(a.p, 0, asBytes(sig), sig.size()) == FIDO_OK &&
         fido_assert_set_options(a.p, true, true) == FIDO_OK &&
         fido_assert_verify(a.p, 0, COSE_ES256, key.p) == FIDO_OK);
    auto count = fido_assert_sigcount(a.p, 0);
    auto prev = sqlite3_column_int64(k.s, 1);
    need((!prev && !count) || count > prev);
    Query(c.db, "UPDATE passkeys SET counter=? WHERE id=?",
          {std::to_string(count), id})
        .row();
    Query(c.db, "UPDATE webauthn_requests SET ok=1 WHERE id=?",
          {tokenHash(ticket)})
        .row();
  }
  tx.commit();
  return {{"verified", true}};
}
} // namespace rgl
