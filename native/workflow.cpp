#include "commerce.hpp"
#include "inventory.hpp"
#include "mail.hpp"
#include "shop_locale.hpp"
#include "sql.hpp"
#include "storefront.hpp"
#include "vault.hpp"
#include <atomic>
#include <ctime>
#include <openssl/evp.h>
#include <regex>

// Transactional mail, account recovery and the order workflow.
//
// Messages are written to an encrypted outbox in the same transaction as the
// change they report, and the job thread delivers them. Nothing is lost when
// SMTP is down, and a rolled back change never sends a message. Without SMTP
// settings messages are kept as "held" and can be sent later from the back
// office.
//
// Order messages go only to confirmed mailboxes, so an account registered
// with someone else's address cannot be used to send them mail. A mailbox is
// confirmed by the link in the welcome message or by a password reset.
namespace rgl {
void throttle(sqlite3 *, const std::string &, int);
namespace {
constexpr int resetMinutes = 60;
constexpr int verifyHours = 48;
constexpr int maxAttempts = 6;

std::string language(const Json &v) {
  return v.is_string() && shopLocale::supported(v.get<std::string>()) ? v.get<std::string>() : "en";
}
// An optional text field. Single-line fields reject every control character.
std::string optional(const Json &in, const char *key, size_t max, bool multiline = false) {
  if (!in.contains(key) || in.at(key).is_null()) return {};
  const auto &v = in.at(key);
  if (!v.is_string()) throw RequestError(400, std::string("field.") + key);
  const auto &s = v.get_ref<const std::string &>();
  if (s.size() > max || std::any_of(s.begin(), s.end(), [&](unsigned char c) {
        return c == 127 || (c < 32 && !(multiline && (c == '\n' || c == '\r' || c == '\t')));
      }))
    throw RequestError(400, std::string("field.") + key);
  const auto first = s.find_first_not_of(" \t\r\n");
  return first == s.npos ? std::string() : s;
}
bool flag(const Json &in, const char *key, bool fallback) {
  if (!in.contains(key)) return fallback;
  if (!in.at(key).is_boolean()) throw RequestError(400, "form");
  return in.at(key).get<bool>();
}
std::string orderId(const Json &in) {
  const auto v = in.value("id", Json());
  if (!v.is_string() || !std::regex_match(v.get<std::string>(), std::regex("[A-Za-z0-9-]{1,80}")))
    throw RequestError(400, "field.id");
  return v;
}
std::string token(const Json &in) {
  const auto v = in.value("token", Json());
  if (!v.is_string() || !std::regex_match(v.get<std::string>(), std::regex("[a-f0-9]{64}")))
    throw RequestError(400, "tokenInvalid");
  return v;
}
std::string normalizedEmail(const Json &value) {
  if (!value.is_string()) throw RequestError(400, "field.email");
  auto s = value.get<std::string>();
  if (s.size() > 254 || !std::regex_match(s, std::regex(R"([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63})")))
    throw RequestError(400, "field.email");
  std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return std::tolower(c); });
  return s;
}
std::string messageKey(const std::string &id) { return "formwerk/mail/" + id + "/v1"; }
std::string logKey(const std::string &order, const std::string &id) {
  return "formwerk/order/" + order + "/log/" + id + "/v1";
}
std::string contactKey(const std::string &id) { return "formwerk/account/" + id + "/contact/v1"; }
Json setting(sqlite3 *db, const std::string &id) {
  Query q(db, "SELECT data FROM records WHERE collection='settings' AND id=?", {id});
  return q.row() ? Json::parse(q.text(0)) : Json::object();
}
void store(sqlite3 *db, const std::string &id, const Json &value) {
  Query(db, "INSERT INTO records VALUES('settings',?,?) ON CONFLICT(collection,id) DO UPDATE SET data=excluded.data",
        {id, value.dump()}).row();
}
std::string base64(const std::string &bytes) {
  std::string out(4 * ((bytes.size() + 2) / 3) + 1, '\0');
  out.resize(EVP_EncodeBlock(reinterpret_cast<unsigned char *>(out.data()),
                             reinterpret_cast<const unsigned char *>(bytes.data()), bytes.size()));
  return out;
}
// Absolute link to a localized storefront route.
std::string link(const Json &routes, const std::string &origin, const std::string &name, const std::string &lang,
                 const std::string &param = {}) {
  for (const auto &route : routes) {
    if (route.value("name", "") != name) continue;
    auto path = route.at("paths").value(lang, "");
    if (const auto at = path.find(":id"); at != path.npos) path.replace(at, 3, param);
    return origin + "/" + lang + (path.empty() ? "" : "/" + path);
  }
  return origin + "/" + lang;
}
void record(sqlite3 *db, const Vault &vault, const std::string &order, const std::string &name, const Json &detail) {
  const auto id = randomHex(12);
  Query(db, "INSERT INTO order_log VALUES(?,?,unixepoch(),?,?)",
        {id, order, name, vault.seal(logKey(order, id), detail).dump()}).row();
  Query(db, "INSERT INTO shop_events(owner,name,detail) SELECT owner,'order.updated',? FROM purchases WHERE id=?",
        {Json{{"id", order}, {"change", name}}.dump(), order}).row();
}
int64_t refunded(sqlite3 *db, const std::string &order) {
  Query q(db, "SELECT coalesce(sum(amount),0) FROM refunds WHERE purchase=? AND state IN ('pending','succeeded','demo')",
          {order});
  q.row();
  return sqlite3_column_int64(q.s, 0);
}
} // namespace

// The shop name customers see: the title from the shop settings (design),
// else the company name.
std::string Storefront::shopName(sqlite3 *db) const {
  Query q(db, "SELECT json_extract(data,'$.brand') FROM records WHERE collection='settings' AND id='design'");
  if (q.row() && !q.text(0).empty()) return q.text(0);
  q.release();
  const auto brand = design.value("brand", "");
  return brand.empty() ? commerce::settings(db, payments).value("company", "Shop") : brand;
}
void Storefront::initWorkflow() {
  Connection c(app.databaseFile);
  c.exec("CREATE TABLE IF NOT EXISTS mail_outbox(id TEXT PRIMARY KEY,created INTEGER NOT NULL,type TEXT NOT NULL,"
         "state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,due INTEGER NOT NULL,dedupe TEXT UNIQUE,"
         "message TEXT NOT NULL,error TEXT);"
         "CREATE INDEX IF NOT EXISTS outbox_due ON mail_outbox(state,due);"
         "CREATE INDEX IF NOT EXISTS outbox_recent ON mail_outbox(created DESC);"
         "CREATE TABLE IF NOT EXISTS account_tokens(hash TEXT PRIMARY KEY,account TEXT NOT NULL,"
         "purpose TEXT NOT NULL,email_index TEXT NOT NULL,expires INTEGER NOT NULL);"
         "CREATE INDEX IF NOT EXISTS account_token_owner ON account_tokens(account,purpose);"
         "CREATE TABLE IF NOT EXISTS order_log(id TEXT PRIMARY KEY,purchase TEXT NOT NULL,created INTEGER NOT NULL,"
         "name TEXT NOT NULL,detail TEXT NOT NULL);"
         "CREATE INDEX IF NOT EXISTS order_log_purchase ON order_log(purchase,created);"
         "CREATE TABLE IF NOT EXISTS refunds(id TEXT PRIMARY KEY,purchase TEXT NOT NULL,"
         "amount INTEGER NOT NULL CHECK(amount>0),currency TEXT NOT NULL,method TEXT NOT NULL,"
         "state TEXT NOT NULL,created INTEGER NOT NULL,reference TEXT);"
         "CREATE INDEX IF NOT EXISTS refunds_purchase ON refunds(purchase);");
}

// ---------------------------------------------------------------- outbox

void Storefront::queueMail(sqlite3 *db, const std::string &type, const std::string &lang, const std::string &to,
                           Json values, const std::string &dedupe, const std::string &attach) {
  if (to.empty()) return;
  if (!dedupe.empty()) {
    Query seen(db, "SELECT 1 FROM mail_outbox WHERE dedupe=?", {dedupe});
    if (seen.row()) return;
  }
  if (!values.contains("shop")) values["shop"] = shopName(db);
  const auto message = mail::render(setting(db, "mailTemplates"), type, lang, values);
  const auto id = randomHex(12);
  const bool smtp = app.settings.value("smtp", Json(nullptr)).is_object();
  const Json sealed = {{"to", to}, {"subject", message.at("subject")}, {"body", message.at("body")},
                       {"attach", attach}, {"from", values.at("shop")}};
  Query(db, "INSERT INTO mail_outbox(id,created,type,state,due,dedupe,message) "
            "VALUES(?,unixepoch(),?,?,unixepoch(),nullif(?,''),?)",
        {id, type, smtp ? "queued" : "held", dedupe, app.vault->seal(messageKey(id), sealed).dump()}).row();
}

void Storefront::queueOrderMail(sqlite3 *db, const std::string &order, const std::string &type, Json values,
                                const std::string &dedupe) {
  Query q(db, "SELECT p.detail,u.id,u.contact FROM purchases p JOIN customer_accounts u ON p.owner='u:'||u.id "
              "JOIN confirmed_mailboxes v ON v.account=u.id AND v.email_index=u.email_index WHERE p.id=?",
          {order});
  if (!q.row()) return; // no account or the mailbox was never confirmed
  const auto detail = app.vault->open("formwerk/order/" + order + "/detail/v1", Json::parse(q.text(0)));
  const auto contact = app.vault->open(contactKey(q.text(1)), Json::parse(q.text(2)));
  q.release();
  const auto lang = language(detail.value("lang", contact.value("lang", Json("de"))));
  const auto currency = detail.value("currency", "EUR");
  std::string items;
  for (const auto &line : detail.value("items", Json::array())) {
    const auto qty = line.value("qty", 1);
    items += (items.empty() ? "" : "\n") + std::to_string(qty) + " × " + line.value("name", "") + " · " +
             shopLocale::money(qty * line.value("price", int64_t{0}), currency, lang);
  }
  Json base = {{"name", contact.value("name", "")}, {"order", order}, {"items", items},
               {"total", shopLocale::money(detail.value("total", int64_t{0}), currency, lang)},
               {"link", link(routes, searchSeo.origin, "receipt", lang, order)}, {"reason", ""}};
  if (values.contains("amountCents")) {
    values["amount"] = shopLocale::money(values.at("amountCents").get<int64_t>(), currency, lang);
    values.erase("amountCents");
  }
  base.update(values);
  queueMail(db, type, lang, contact.at("email"), base, dedupe.empty() ? type + "/" + order : dedupe,
            type == "order.confirmation" ? "invoice:" + order : "");
}

void Storefront::queueVerification(sqlite3 *db, const std::string &account, const std::string &email,
                                   const std::string &name, const std::string &lang) {
  const auto secret = randomHex(32);
  Query(db, "DELETE FROM account_tokens WHERE account=? AND purpose='verify'", {account}).row();
  Query(db, "INSERT INTO account_tokens VALUES(?,?,'verify',?,unixepoch()+?)",
        {tokenHash(secret), account, app.vault->index("formwerk.account.email.v1", email),
         std::to_string(verifyHours * 3600)}).row();
  queueMail(db, "account.verify", language(Json(lang)), email,
            {{"name", name}, {"link", link(routes, searchSeo.origin, "verify", language(Json(lang))) + "#" + secret}}, "");
}

bool Storefront::deliverMail() {
  static std::atomic<int64_t> nextSweep{0};
  const auto now = static_cast<int64_t>(std::time(nullptr));
  Connection c(app.databaseFile);
  if (now >= nextSweep.exchange(now + 600)) {
    Transaction tx(c);
    c.exec("DELETE FROM account_tokens WHERE expires<=unixepoch();"
           "DELETE FROM mail_outbox WHERE state='sent' AND created<unixepoch()-30*86400;"
           "DELETE FROM mail_outbox WHERE state IN ('failed','held') AND created<unixepoch()-90*86400;");
    tx.commit();
  }
  if (!app.settings.value("smtp", Json(nullptr)).is_object()) return false;
  std::string id, type, sealed;
  int attempts = 0;
  {
    Query probe(c.db, "SELECT 1 FROM mail_outbox WHERE state='queued' AND due<=unixepoch() LIMIT 1");
    if (!probe.row()) return false;
  }
  {
    Transaction tx(c);
    Query q(c.db, "SELECT id,type,attempts,message FROM mail_outbox WHERE state='queued' AND due<=unixepoch() "
                  "ORDER BY due,created LIMIT 1");
    if (!q.row()) return false;
    id = q.text(0);
    type = q.text(1);
    attempts = sqlite3_column_int(q.s, 2) + 1;
    sealed = q.text(3);
    q.release();
    // A lease: a crash during delivery retries the message after five minutes.
    Query(c.db, "UPDATE mail_outbox SET attempts=?,due=unixepoch()+300 WHERE id=?",
          {std::to_string(attempts), id}).row();
    tx.commit();
  }
  auto message = app.vault->open(messageKey(id), Json::parse(sealed));
  std::string attachment, filename;
  const auto attach = message.value("attach", "");
  if (attach.starts_with("invoice:")) {
    try {
      attachment = invoicePdf(attach.substr(8), filename);
    } catch (const std::exception &) {
      // Orders that are not settled yet have no invoice; the message goes without it.
    }
  }
  try {
    sendMail(app.settings.at("smtp"), message.at("to"), message.at("subject"), message.at("body"),
             "rgl-mail-" + id, attachment, filename, message.value("from", ""));
    // Verification and reset links are secrets. The delivered copy keeps the
    // recipient and subject for the log, not the link.
    if (type == "account.verify" || type == "password.reset") message["body"] = "";
    Transaction tx(c);
    Query(c.db, "UPDATE mail_outbox SET state='sent',error=NULL,message=? WHERE id=?",
          {app.vault->seal(messageKey(id), message).dump(), id}).row();
    tx.commit();
  } catch (const std::exception &e) {
    app.failure(e, "mail");
    Transaction tx(c);
    Query(c.db, "UPDATE mail_outbox SET state=?,due=unixepoch()+?,error='delivery' WHERE id=?",
          {attempts >= maxAttempts ? "failed" : "queued", std::to_string(30 << attempts), id}).row();
    tx.commit();
  }
  return true;
}

// ------------------------------------------------- verification and reset

Json Storefront::accountMailAction(const CustomerSession &me, const std::string &name, const Json &in,
                                   const std::string &peer) {
  Connection c(app.databaseFile);
  if (name == "account.verify") {
    const auto secret = token(in);
    Transaction tx(c);
    throttle(c.db, app.vault->index("verify.peer", peer), 30);
    Query q(c.db, "SELECT t.account,t.email_index FROM account_tokens t JOIN customer_accounts u ON u.id=t.account "
                  "AND u.email_index=t.email_index WHERE t.hash=? AND t.purpose='verify' AND t.expires>unixepoch()",
            {tokenHash(secret)});
    if (!q.row()) {
      tx.commit(); // keep the throttle count
      throw RequestError(400, "tokenInvalid");
    }
    const auto account = q.text(0), index = q.text(1);
    q.release();
    Query(c.db, "INSERT OR REPLACE INTO confirmed_mailboxes(account,email_index) VALUES(?,?)", {account, index}).row();
    Query(c.db, "DELETE FROM account_tokens WHERE account=? AND purpose='verify'", {account}).row();
    tx.commit();
    return {{"verified", true}};
  }
  if (name == "account.verify.resend") {
    if (me.user.empty()) throw RequestError(401, "login");
    Transaction tx(c);
    Query done(c.db, "SELECT 1 FROM confirmed_mailboxes v JOIN customer_accounts u ON u.id=v.account "
                     "AND u.email_index=v.email_index WHERE v.account=?", {me.user});
    if (done.row()) return {{"verified", true}};
    done.release();
    throttle(c.db, "verify.resend." + me.user, 3);
    queueVerification(c.db, me.user, me.email, me.name, language(in.value("lang", Json())));
    tx.commit();
    return {{"sent", true}};
  }
  if (name == "password.reset.request") {
    const auto email = normalizedEmail(in.value("email", Json()));
    const auto lang = language(in.value("lang", Json()));
    const auto index = app.vault->index("formwerk.account.email.v1", email);
    Transaction tx(c);
    throttle(c.db, app.vault->index("reset.peer", peer), 10);
    throttle(c.db, app.vault->index("reset.identifier", index), 3);
    Query q(c.db, "SELECT id,contact FROM customer_accounts WHERE email_index=?", {index});
    if (q.row()) {
      const auto account = q.text(0);
      const auto contact = app.vault->open(contactKey(account), Json::parse(q.text(1)));
      q.release();
      Query backlog(c.db, "SELECT count(*) FROM mail_outbox WHERE state='queued'");
      backlog.row();
      const bool full = sqlite3_column_int(backlog.s, 0) >= 2000;
      backlog.release();
      if (!full) {
        const auto secret = randomHex(32);
        Query(c.db, "DELETE FROM account_tokens WHERE account=? AND purpose='reset'", {account}).row();
        Query(c.db, "INSERT INTO account_tokens VALUES(?,?,'reset',?,unixepoch()+?)",
              {tokenHash(secret), account, index, std::to_string(resetMinutes * 60)}).row();
        queueMail(c.db, "password.reset", lang, contact.at("email"),
                  {{"name", contact.value("name", "")}, {"minutes", std::to_string(resetMinutes)},
                   {"link", link(routes, searchSeo.origin, "reset", lang) + "#" + secret}}, "");
      }
    }
    tx.commit();
    // The answer is the same whether or not the address has an account.
    return {{"sent", true}};
  }
  if (name == "password.reset.complete") {
    const auto secret = token(in);
    const auto password = in.value("password", Json());
    if (!password.is_string() || password.get_ref<const std::string &>().size() < 12 ||
        password.get_ref<const std::string &>().size() > 1024)
      throw RequestError(400, "field.password");
    {
      Transaction tx(c);
      throttle(c.db, app.vault->index("reset.complete.peer", peer), 20);
      tx.commit();
    }
    // Argon2id runs outside the write lock.
    const auto encoded = hashPassword(password.get<std::string>());
    Transaction tx(c);
    Query q(c.db, "SELECT t.account,t.email_index,u.email_index FROM account_tokens t JOIN customer_accounts u "
                  "ON u.id=t.account WHERE t.hash=? AND t.purpose='reset' AND t.expires>unixepoch()",
            {tokenHash(secret)});
    if (!q.row()) throw RequestError(400, "tokenInvalid");
    const auto account = q.text(0), index = q.text(1), current = q.text(2);
    q.release();
    Query(c.db, "UPDATE customer_accounts SET password_hash=? WHERE id=?", {encoded, account}).row();
    // Sign out everywhere: whoever knew the old password loses access.
    Query(c.db, "DELETE FROM customer_sessions WHERE owner=?", {"u:" + account}).row();
    Query(c.db, "DELETE FROM account_tokens WHERE account=? AND purpose='reset'", {account}).row();
    Query(c.db, "DELETE FROM login_limits WHERE id=?", {app.vault->index("auth.failure.account", current)}).row();
    // Following the link proves control of the mailbox.
    if (index == current)
      Query(c.db, "INSERT OR REPLACE INTO confirmed_mailboxes(account,email_index) VALUES(?,?)", {account, index}).row();
    Query(c.db, "INSERT INTO shop_events(owner,name,detail) VALUES(?,'account.passwordReset','{}')", {"u:" + account}).row();
    tx.commit();
    return {{"reset", true}};
  }
  throw RequestError(404, "missing");
}

// ----------------------------------------------------- templates (admin)

Json Storefront::mailAction(const CustomerSession &me, const std::string &name, const Json &in) {
  if (!me.admin) throw RequestError(403, "adminOnly");
  Connection c(app.databaseFile);
  const auto type = in.value("type", Json("")), lang = in.value("lang", Json(""));
  const auto known = [&](bool needType) {
    if (needType && (!type.is_string() || std::find(mail::types().begin(), mail::types().end(), type.get<std::string>()) == mail::types().end()))
      throw RequestError(400, "field.type");
    if (!lang.is_string() || !shopLocale::supported(lang.get<std::string>())) throw RequestError(400, "field.lang");
  };
  if (name == "mail.templates") {
    const auto custom = setting(c.db, "mailTemplates");
    Json list = Json::array();
    for (const auto &t : mail::types()) {
      Json defaults = Json::object();
      for (const auto &l : shopLocale::languages) defaults[std::string(l)] = mail::defaults(t, std::string(l));
      list.push_back({{"type", t}, {"placeholders", mail::placeholders(t)}, {"defaults", defaults},
                      {"custom", custom.value(t, Json::object())}});
    }
    return {{"types", list}, {"invoice", setting(c.db, "invoiceTemplate")},
            {"smtp", app.settings.value("smtp", Json(nullptr)).is_object()}};
  }
  if (name == "mail.template.save" || name == "mail.preview") {
    known(true);
    const auto subject = in.value("subject", Json("")), body = in.value("body", Json(""));
    auto templates = setting(c.db, "mailTemplates");
    // A preview without a draft shows the saved text.
    const bool draft = name == "mail.template.save" || in.contains("subject") || in.contains("body");
    const auto blank = [](const Json &v) {
      return v.is_string() && v.get_ref<const std::string &>().find_first_not_of(" \t\r\n") == std::string::npos;
    };
    if (!draft) {
    } else if (!(blank(subject) && blank(body))) {
      mail::validate(type, lang, subject, body);
      templates[type.get<std::string>()][lang.get<std::string>()] = {{"subject", subject}, {"body", body}};
    } else if (templates.contains(type)) {
      templates[type.get<std::string>()].erase(lang.get<std::string>());
      if (templates[type.get<std::string>()].empty()) templates.erase(type.get<std::string>());
    }
    if (name == "mail.preview") {
      auto values = mail::sample(type, lang);
      values["shop"] = shopName(c.db);
      return mail::render(templates, type, lang, values);
    }
    Transaction tx(c);
    store(c.db, "mailTemplates", templates);
    tx.commit();
    return true;
  }
  if (name == "invoice.template.save" || name == "invoice.preview") {
    known(false);
    Json layout = {{"title", optional(in, "title", 80)}, {"intro", optional(in, "intro", 1000, true)},
                   {"footer", optional(in, "footer", 2000, true)}};
    if (name == "invoice.preview")
      return {{"pdf", base64(invoicePreview(layout, lang))}, {"type", "application/pdf"}};
    Transaction tx(c);
    auto all = setting(c.db, "invoiceTemplate");
    if (layout.at("title") == "" && layout.at("intro") == "" && layout.at("footer") == "")
      all.erase(lang.get<std::string>());
    else
      all[lang.get<std::string>()] = layout;
    store(c.db, "invoiceTemplate", all);
    tx.commit();
    return true;
  }
  if (name == "mail.outbox") {
    const auto state = in.value("state", Json("all"));
    if (state != "all" && state != "queued" && state != "sent" && state != "failed" && state != "held")
      throw RequestError(400, "field.state");
    Json rows = Json::array();
    Query q(c.db, state == "all"
                      ? "SELECT id,created,type,state,attempts,error,message FROM mail_outbox WHERE ?='all' "
                        "ORDER BY created DESC LIMIT 100"
                      : "SELECT id,created,type,state,attempts,error,message FROM mail_outbox WHERE state=? "
                        "ORDER BY created DESC LIMIT 100",
            {state});
    while (q.row()) {
      const auto message = app.vault->open(messageKey(q.text(0)), Json::parse(q.text(6)));
      rows.push_back({{"id", q.text(0)}, {"created", sqlite3_column_int64(q.s, 1)}, {"type", q.text(2)},
                      {"state", q.text(3)}, {"attempts", sqlite3_column_int(q.s, 4)}, {"error", q.text(5)},
                      {"to", message.at("to")}, {"subject", message.at("subject")}});
    }
    return rows;
  }
  if (name == "mail.retry") {
    if (!app.settings.value("smtp", Json(nullptr)).is_object()) throw RequestError(503, "mailUnavailable");
    const auto id = in.value("id", Json());
    if (!id.is_string() || !std::regex_match(id.get<std::string>(), std::regex("[a-f0-9]{24}")))
      throw RequestError(400, "field.id");
    Transaction tx(c);
    Query(c.db, "UPDATE mail_outbox SET state='queued',attempts=0,due=unixepoch(),error=NULL "
                "WHERE id=? AND state IN ('failed','held') AND type NOT IN ('account.verify','password.reset')",
          {id}).row();
    if (!sqlite3_changes(c.db)) throw RequestError(404, "missing");
    tx.commit();
    return true;
  }
  throw RequestError(404, "missing");
}

// ------------------------------------------------------ order workflow

Json Storefront::orderAction(const CustomerSession &me, const std::string &name, const Json &in) {
  if (!me.admin) throw RequestError(403, "adminOnly");
  if (!in.is_object()) throw RequestError(400, "form");
  const auto id = orderId(in);
  Connection c(app.databaseFile);
  struct State { std::string status, payment, session, intent; Json detail; };
  const auto load = [&](sqlite3 *db) {
    Query q(db, "SELECT p.status,p.detail,coalesce(s.state,''),coalesce(s.session,''),coalesce(s.intent,'') "
                "FROM purchases p LEFT JOIN stripe_payments s ON s.purchase=p.id WHERE p.id=?", {id});
    if (!q.row()) throw RequestError(404, "missing");
    return State{q.text(0), q.text(2), q.text(3), q.text(4),
                 app.vault->open("formwerk/order/" + id + "/detail/v1", Json::parse(q.text(1)))};
  };
  const auto closed = [](const std::string &status) { return status == "canceled" || status == "cancelled"; };

  // Refunds the given amount, or everything not refunded yet when amount is 0.
  // Card refunds are written as pending first and confirmed after Stripe
  // answers, so a timeout can be retried with the same idempotency key.
  const auto refund = [&](int64_t amount, const std::string &reason) -> Json {
    std::string rid, method, session, intent;
    int64_t value = 0;
    {
      Transaction tx(c);
      const auto order = load(c.db);
      const auto total = order.detail.value("total", int64_t{0});
      if (order.payment.empty()) method = "demo";
      else if (order.payment == "paid") method = "stripe";
      else throw RequestError(409, "paymentPending");
      session = order.session;
      intent = order.intent;
      Query pending(c.db, "SELECT id,amount FROM refunds WHERE purchase=? AND state='pending' LIMIT 1", {id});
      if (pending.row()) {
        rid = pending.text(0);
        value = sqlite3_column_int64(pending.s, 1);
      } else {
        pending.release();
        const auto remaining = total - refunded(c.db, id);
        if (remaining <= 0) throw RequestError(409, "nothingToRefund");
        value = amount ? amount : remaining;
        if (value < 1 || value > remaining) throw RequestError(400, "field.amount");
        rid = randomHex(12);
        Query(c.db, "INSERT INTO refunds VALUES(?,?,?,?,?,?,unixepoch(),NULL)",
              {rid, id, std::to_string(value), commerce::currency(order.detail.value("currency", "EUR")), method,
               method == "demo" ? "demo" : "pending"}).row();
        record(c.db, *app.vault, id, "refund.requested", {{"amount", value}, {"reason", reason}, {"refund", rid}});
        if (method == "demo") {
          queueOrderMail(c.db, id, "refund.issued", {{"amountCents", value}}, "refund.issued/" + rid);
          tx.commit();
          return {{"id", rid}, {"amount", value}, {"state", "demo"}};
        }
      }
      tx.commit();
    }
    const auto status = stripe::refund(payments, session, intent, rid, id, value);
    const bool ok = status == "succeeded" || status == "pending" || status == "requires_action";
    Transaction tx(c);
    Query(c.db, "UPDATE refunds SET state=?,reference=? WHERE id=? AND state='pending'",
          {ok ? "succeeded" : "failed", status, rid}).row();
    Query(c.db, "UPDATE stripe_payments SET intent=? WHERE purchase=?", {intent, id}).row();
    record(c.db, *app.vault, id, ok ? "refund.issued" : "refund.failed", {{"amount", value}, {"refund", rid}});
    if (ok) queueOrderMail(c.db, id, "refund.issued", {{"amountCents", value}}, "refund.issued/" + rid);
    tx.commit();
    if (!ok) throw RequestError(502, "paymentUnavailable");
    return {{"id", rid}, {"amount", value}, {"state", "succeeded"}};
  };

  if (name == "order.refund") {
    const auto amount = in.value("amount", Json());
    if (!amount.is_number_integer() || amount < 1 || amount > 99999999) throw RequestError(400, "field.amount");
    return refund(amount.get<int64_t>(), optional(in, "reason", 500, true));
  }
  if (name == "order.cancel") {
    const auto reason = optional(in, "reason", 500, true);
    const bool money = flag(in, "refund", true);
    {
      // An open card payment is ended first, so it can no longer be paid
      // after the order was canceled.
      const auto order = load(c.db);
      if (closed(order.status) || order.status == "shipped" || order.status == "complete" || order.status == "returned")
        throw RequestError(409, "orderState");
      if (order.payment == "pending" && !order.session.empty() && !stripe::expire(payments, order.session))
        throw RequestError(409, "paymentPending");
    }
    bool paid = false, stock = false;
    {
      Transaction tx(c);
      const auto order = load(c.db);
      if (closed(order.status) || order.status == "shipped" || order.status == "complete" || order.status == "returned")
        throw RequestError(409, "orderState");
      paid = order.payment.empty() || order.payment == "paid";
      Query held(c.db, "SELECT 1 FROM stock_holds WHERE purchase=? AND state IN ('reserved','sold') LIMIT 1", {id});
      stock = held.row();
      held.release();
      if (paid) {
        inventory::restock(c.db, id);
        inventory::revoke(c.db, id);
        // A voucher that paid for the order gets its value back.
        Query(c.db, "UPDATE merchant_vouchers SET remaining=remaining+(SELECT amount FROM voucher_holds WHERE purchase=? "
                    "AND state='captured') WHERE id=(SELECT voucher FROM voucher_holds WHERE purchase=? AND state='captured')",
              {id, id}).row();
        Query(c.db, "UPDATE voucher_holds SET state='refunded' WHERE purchase=? AND state='captured'", {id}).row();
      } else {
        commerce::release(c.db, id);
        Query(c.db, "UPDATE stripe_payments SET state='canceled' WHERE purchase=? AND state!='paid'", {id}).row();
      }
      Query(c.db, "UPDATE purchases SET status='canceled' WHERE id=?", {id}).row();
      record(c.db, *app.vault, id, "order.canceled", {{"reason", reason}});
      queueOrderMail(c.db, id, "order.canceled", {{"reason", reason}});
      tx.commit();
    }
    if (stock) app.publish({{"revision", generation()}});
    Json out = {{"status", "canceled"}};
    if (paid && money) {
      try {
        out["refund"] = refund(0, reason);
      } catch (const RequestError &e) {
        if (std::string(e.what()) != "nothingToRefund") out["refundError"] = e.what();
      }
    }
    return out;
  }
  if (name == "order.ship") {
    const auto carrier = optional(in, "carrier", 60), tracking = optional(in, "tracking", 80);
    if (!tracking.empty() && !std::regex_match(tracking, std::regex("[A-Za-z0-9 ._/-]{1,80}")))
      throw RequestError(400, "field.tracking");
    Transaction tx(c);
    const auto order = load(c.db);
    if (closed(order.status) || order.status == "returned") throw RequestError(409, "orderState");
    stripe::requireSettled(c.db, id);
    Query(c.db, "UPDATE purchases SET status='shipped' WHERE id=?", {id}).row();
    record(c.db, *app.vault, id, "order.shipped", {{"carrier", carrier}, {"tracking", tracking}});
    if (flag(in, "notify", true))
      queueOrderMail(c.db, id, "order.shipped",
                     {{"carrier", carrier.empty() ? "—" : carrier}, {"tracking", tracking.empty() ? "—" : tracking}},
                     "order.shipped/" + id + "/" + tracking);
    tx.commit();
    return {{"status", "shipped"}};
  }
  if (name == "order.return") {
    const bool restock = flag(in, "restock", false);
    const auto note = optional(in, "note", 500, true);
    Transaction tx(c);
    const auto order = load(c.db);
    if (order.status != "shipped" && order.status != "complete") throw RequestError(409, "orderState");
    const bool changed = restock && inventory::restock(c.db, id);
    Query(c.db, "UPDATE purchases SET status='returned' WHERE id=?", {id}).row();
    record(c.db, *app.vault, id, "order.returned", {{"restock", restock}, {"note", note}});
    if (flag(in, "notify", true)) queueOrderMail(c.db, id, "return.received");
    tx.commit();
    if (changed) app.publish({{"revision", generation()}});
    return {{"status", "returned"}};
  }
  throw RequestError(404, "missing");
}

Json orderExtras(sqlite3 *db, const Vault &vault, const std::string &order) {
  Json history = Json::array(), list = Json::array(), shipment = nullptr;
  Query log(db, "SELECT id,created,name,detail FROM order_log WHERE purchase=? ORDER BY created,rowid", {order});
  while (log.row()) {
    auto detail = vault.open(logKey(order, log.text(0)), Json::parse(log.text(3)));
    if (log.text(2) == "order.shipped") shipment = detail;
    history.push_back({{"at", sqlite3_column_int64(log.s, 1)}, {"name", log.text(2)}, {"detail", std::move(detail)}});
  }
  log.release();
  Query q(db, "SELECT id,amount,currency,method,state,created FROM refunds WHERE purchase=? ORDER BY created,rowid", {order});
  while (q.row())
    list.push_back({{"id", q.text(0)}, {"amount", sqlite3_column_int64(q.s, 1)}, {"currency", q.text(2)},
                    {"method", q.text(3)}, {"state", q.text(4)}, {"created", sqlite3_column_int64(q.s, 5)}});
  q.release();
  return {{"history", history}, {"refunds", list}, {"refunded", refunded(db, order)}, {"shipment", shipment}};
}

Json orderProgress(sqlite3 *db, const Vault &vault, const std::string &order) {
  Json out = {{"refunded", refunded(db, order)}};
  Query q(db, "SELECT id,detail FROM order_log WHERE purchase=? AND name='order.shipped' ORDER BY created DESC,rowid DESC LIMIT 1",
          {order});
  if (q.row()) out["shipment"] = vault.open(logKey(order, q.text(0)), Json::parse(q.text(1)));
  return out;
}
} // namespace rgl
