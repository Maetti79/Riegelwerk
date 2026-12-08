#include "inventory.hpp"
#include "currency.hpp"
#include "input_json.hpp"
#include "commerce.hpp"
#include "sql.hpp"
#include "storefront.hpp"
#include "vault.hpp"
#include <charconv>
#include <ctime>
#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <regex>

namespace rgl::stripe {
namespace {
constexpr int maxAmount = 99999999;
const std::string checkoutPath = "/v1/checkout/sessions";

std::string base() {
#ifdef RGL_STRIPE_FIXTURE
  // Only the offline test binary points at the local Stripe fixture.
  const char *port = getenv("RGL_STRIPE_FIXTURE_PORT");
  if (!port || !std::regex_match(port, std::regex("[0-9]{1,5}")))
    throw std::runtime_error("Missing local Stripe fixture");
  return "http://127.0.0.1:" + std::string(port);
#else
  return "https://api.stripe.com";
#endif
}
std::string apiUrl() { return base() + checkoutPath; }
bool sessionId(const std::string &id) {
  static const std::regex pattern("cs_[A-Za-z0-9_]{5,240}");
  return std::regex_match(id, pattern);
}
std::string field(const Json &obj, const std::string &key) {
  if (!obj.is_object())
    return {};
  const auto it = obj.find(key);
  return it != obj.end() && it->is_string() ? it->get<std::string>() : "";
}
struct Price { int due; std::string iso; };
Price orderPrice(const Vault &vault,const std::string &id,const std::string &ciphertext) {
  const auto detail=vault.open("formwerk/order/"+id+"/detail/v1",Json::parse(ciphertext));
  const auto iso=commerce::currency(detail.value("currency","EUR"));
  std::string lower=iso;
  for (auto &ch : lower) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
  return {detail.at("total").get<int>(),lower};
}
bool validAmount(const Json &session,const Price &price) {
  return field(session,"currency")==price.iso && session.contains("amount_total") &&
         session.at("amount_total").is_number_integer() && session.at("amount_total")==price.due;
}
struct Attempt {
  std::string token, session, returnUrl;
  Price price{0,"eur"};
  int64_t expires=0;
};
std::string encode(const std::string &s) {
  constexpr char hex[] = "0123456789ABCDEF";
  std::string out;
  for (unsigned char c : s) {
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
        (c >= '0' && c <= '9') || c == '-' || c == '.' || c == '_' || c == '~')
      out += char(c);
    else {
      out += '%';
      out += hex[c >> 4];
      out += hex[c & 15];
    }
  }
  return out;
}
std::string checkoutForm(const std::string &id, const Attempt &a) {
  const std::pair<std::string, std::string> fields[] = {
      {"mode", "payment"},
      {"payment_method_types[0]", "card"},
      {"locale", "auto"},
      {"adaptive_pricing[enabled]", "false"},
      {"client_reference_id", id},
      {"metadata[rgl_attempt]", a.token},
      {"line_items[0][price_data][currency]", a.price.iso},
      {"line_items[0][price_data][unit_amount]", std::to_string(a.price.due)},
      {"line_items[0][price_data][product_data][name]", id},
      {"line_items[0][quantity]", "1"},
      {"success_url", a.returnUrl + "?result=success"},
      {"cancel_url", a.returnUrl + "?result=cancel"},
      {"expires_at", std::to_string(a.expires)}};
  std::string form;
  for (const auto &[name, value] : fields) {
    if (!form.empty())
      form += '&';
    form += encode(name) + "=" + encode(value);
  }
  return form;
}
bool sessionMatches(const Json &session, const std::string &id,
                    const std::string &attempt, bool live, const Price &amount) {
  return field(session, "object") == "checkout.session" &&
         field(session, "mode") == "payment" && session.contains("livemode") &&
         session.at("livemode") == live &&
         field(session, "client_reference_id") == id &&
         session.contains("metadata") &&
         field(session.at("metadata"), "rgl_attempt") == attempt &&
         validAmount(session, amount) && sessionId(field(session, "id"));
}
bool authentic(const std::string &raw, const std::string &header,
               const std::string &secret) {
  if (header.empty() || header.size() > 4096)
    return false;
  std::string timestamp;
  std::vector<std::string> signatures;
  for (size_t pos = 0; pos <= header.size();) {
    const auto end = header.find(',', pos);
    auto part = header.substr(pos, end == header.npos ? end : end - pos);
    const auto first = part.find_first_not_of(" \t");
    if (first != part.npos)
      part.erase(0, first);
    if (part.starts_with("t=")) {
      if (!timestamp.empty())
        return false;
      timestamp = part.substr(2);
    } else if (part.starts_with("v1=") && part.size() == 67)
      signatures.push_back(part.substr(3));
    if (end == header.npos)
      break;
    pos = end + 1;
  }
  int64_t t = 0;
  const auto parse =
      std::from_chars(timestamp.data(), timestamp.data() + timestamp.size(), t);
  const auto now = static_cast<int64_t>(std::time(nullptr));
  if (parse.ec != std::errc{} ||
      parse.ptr != timestamp.data() + timestamp.size() || t < now - 300 ||
      t > now + 300 || signatures.empty())
    return false;
  const auto message = timestamp + "." + raw;
  unsigned char digest[32];
  size_t len = 0;
  if (!EVP_Q_mac(nullptr, "HMAC", nullptr, "SHA256", nullptr, secret.data(),
                 secret.size(),
                 reinterpret_cast<const unsigned char *>(message.data()),
                 message.size(), digest, sizeof(digest), &len) ||
      len != sizeof(digest))
    throw std::runtime_error("Payment signature verification unavailable");
  constexpr char hex[] = "0123456789abcdef";
  char expected[64];
  for (size_t i = 0; i < len; ++i) {
    expected[2 * i] = hex[digest[i] >> 4];
    expected[2 * i + 1] = hex[digest[i] & 15];
  }
  for (const auto &candidate : signatures)
    if (!CRYPTO_memcmp(expected, candidate.data(), sizeof(expected)))
      return true;
  return false;
}
} // namespace

Configuration configuration(const Json &settings) {
  Configuration result;
  if (!settings.contains("stripe") || settings.at("stripe").is_null())
    return result;
  const auto &s = settings.at("stripe");
  const auto mode = field(s, "mode");
  result.live = mode == "live";
  result.secret = field(s, "secretKey");
  result.signingSecret = field(s, "webhookSecret");
  result.origin = seo::config(field(settings, "publicOrigin")).origin;
  if ((mode != "test" && mode != "live") || result.origin.empty() ||
      (result.live && !result.origin.starts_with("https://")) ||
      !std::regex_match(result.secret, std::regex("(sk|rk)_" + mode +
                                                  "_[A-Za-z0-9_]{8,240}")) ||
      !std::regex_match(result.signingSecret,
                        std::regex("whsec_[A-Za-z0-9_]{16,240}")))
    throw std::runtime_error("Invalid private Stripe settings or publicOrigin");
  result.enabled = true;
  return result;
}
void initialize(Connection &c) {
  c.exec("CREATE TABLE IF NOT EXISTS stripe_payments("
         "purchase TEXT PRIMARY KEY,live INTEGER NOT NULL,state TEXT NOT NULL "
         "DEFAULT 'pending',"
         "attempt TEXT UNIQUE,session TEXT UNIQUE,expires INTEGER,return_url "
         "TEXT);");
  // The payment intent identifies a settled payment for refunds.
  Query columns(c.db, "SELECT 1 FROM pragma_table_info('stripe_payments') WHERE name='intent'");
  const bool present = columns.row();
  columns.release();
  if (!present) c.exec("ALTER TABLE stripe_payments ADD COLUMN intent TEXT;");
}
void record(sqlite3 *db, const Configuration &config, const std::string &id,
            const Json &total, bool voucherPaid, const std::string &iso) {
  if (voucherPaid && total==0) {
    Query(db,"INSERT INTO stripe_payments(purchase,live,state) VALUES(?,?,'paid')",{id,config.live?"1":"0"}).row();
    return;
  }
  if (!total.is_number_integer() || total < currency::minimum(iso) || total > maxAmount)
    throw RequestError(400, "paymentAmount");
  Query(db, "INSERT INTO stripe_payments(purchase,live) VALUES(?,?)",
        {id, config.live ? "1" : "0"})
      .row();
}
Json status(sqlite3 *db, const std::string &owner, const std::string &id) {
  Query q(db,
          "SELECT coalesce(s.state,'demo') FROM purchases p LEFT JOIN "
          "stripe_payments s "
          "ON s.purchase=p.id WHERE p.id=? AND p.owner=?",
          {id, owner});
  if (!q.row())
    throw RequestError(404, "missing");
  return {{"id", id}, {"status", q.text(0)}};
}
void requireSettled(sqlite3 *db, const std::string &id) {
  Query q(db,
          "SELECT 1 FROM stripe_payments WHERE purchase=? AND state!='paid'",
          {id});
  if (q.row())
    throw RequestError(409, "paymentPending");
}
Json checkout(Connection &c, const Configuration &config, const Vault &vault,
              const std::string &owner, const std::string &id) {
  Attempt attempt;
  {
    Transaction tx(c);
    commerce::reap(c.db);
    Query q(
        c.db,
        "SELECT "
        "p.detail,s.live,s.state,s.attempt,s.session,s.expires,s.return_url "
        "FROM purchases p LEFT JOIN stripe_payments s ON p.id=s.purchase "
        "WHERE p.id=? AND p.owner=?",
        {id, owner});
    if (!q.row())
      throw RequestError(404, "missing");
    auto state = q.text(2);
    if (state == "paid")
      return {{"id", id}, {"status", "paid"}};
    if (state=="canceled") {tx.commit();return {{"id",id},{"status","canceled"}};}
    if (state.empty() || !config.enabled ||
        config.live != bool(sqlite3_column_int(q.s, 1)))
      throw RequestError(409, "paymentUnavailable");
    throttle(c.db, "stripe/" + owner, 24);
    attempt.price = orderPrice(vault, id, q.text(0));
    attempt.token = q.text(3);
    if (attempt.token.empty() || state == "expired") {
      attempt.token = randomHex(16);
      attempt.expires = static_cast<int64_t>(std::time(nullptr)) + 6 * 3600;
      attempt.returnUrl = config.origin + "/api/payments/return/" + id;
      Query(c.db,
            "UPDATE stripe_payments SET "
            "state='pending',attempt=?,session=NULL,expires=?,return_url=? "
            "WHERE purchase=?",
            {attempt.token, std::to_string(attempt.expires), attempt.returnUrl,
             id})
          .row();
    } else {
      attempt.session = q.text(4);
      attempt.expires = sqlite3_column_int64(q.s, 5);
      attempt.returnUrl = q.text(6);
    }
    tx.commit();
  }
  // Release the database write lock before contacting Stripe. Repeated creates
  // use the same request bytes and key, even after a timeout or a restart.
  const auto result = stripeSessionRequest(
      apiUrl(), config.secret, attempt.session,
      attempt.session.empty() ? checkoutForm(id, attempt) : "",
      "rgl-" + attempt.token);
  const auto session = field(result, "id");
  if (!sessionMatches(result, id, attempt.token, config.live, attempt.price) ||
      (!attempt.session.empty() && attempt.session != session))
    throw RequestError(502, "paymentUnavailable");
  Transaction tx(c);
  Query(c.db,
        "UPDATE stripe_payments SET session=? WHERE purchase=? AND attempt=? "
        "AND (session IS NULL OR session=?)",
        {session, id, attempt.token, session})
      .row();
  if (sqlite3_changes(c.db) != 1)
    throw RequestError(409, "paymentUnavailable");
  auto value = status(c.db, owner, id);
  const auto remote = field(result, "status");
  if (value.at("status") != "paid" && remote == "expired") {
    Query(c.db, "UPDATE stripe_payments SET state='expired' WHERE purchase=?",
          {id})
        .row();
    commerce::release(c.db,id);
    value=status(c.db,owner,id);
  } else if (value.at("status") == "pending" && remote == "open") {
    const auto url = field(result, "url");
    if (!url.starts_with("https://checkout.stripe.com/") || url.size() > 4096 ||
        url.find_first_of("\r\n\\") != url.npos)
      throw RequestError(502, "paymentUnavailable");
    value["url"] = url;
  }
  tx.commit();
  return value;
}
void webhook(Connection &c, const Configuration &config, const Vault &vault,
             const std::string &raw, const std::string &signature,
             const std::function<void(sqlite3 *, const std::string &)> &paidHook) {
  if (!config.enabled)
    throw RequestError(404, "missing");
  if (raw.size() > 256 * 1024)
    throw RequestError(413, "form");
  if (!authentic(raw, signature, config.signingSecret))
    throw RequestError(400, "form");
  const auto event = inputJson(raw);
  if (!event.is_object() || field(event, "object") != "event" ||
      !event.contains("livemode") || !event.at("livemode").is_boolean())
    throw RequestError(400, "form");
  const auto type = field(event, "type");
  if (event.at("livemode") != config.live ||
      (type != "checkout.session.completed" &&
       type != "checkout.session.async_payment_succeeded" &&
       type != "checkout.session.expired"))
    return;
  if (!event.contains("data") || !event["data"].is_object() ||
      !event["data"].contains("object"))
    throw RequestError(400, "form");
  const auto &s = event["data"]["object"];
  if (!s.is_object() || !s.contains("metadata"))
    return;
  const auto id = field(s, "client_reference_id"),
             token = field(s["metadata"], "rgl_attempt");
  if (id.empty() || token.empty())
    return; // A different application on the same Stripe account.
  Transaction tx(c);
  Query q(c.db,
          "SELECT s.state,s.session,p.detail,p.owner FROM stripe_payments s "
          "JOIN purchases p ON p.id=s.purchase "
          "WHERE s.purchase=? AND s.attempt=? AND s.live=?",
          {id, token, config.live ? "1" : "0"});
  if (!q.row())
    return;
  auto current = q.text(0), session = field(s, "id"), owner = q.text(3);
  if ((!q.text(1).empty() && q.text(1) != session) ||
      !sessionMatches(s, id, token, config.live,
                      orderPrice(vault, id, q.text(2))))
    throw RequestError(400, "form");
  if (current == "paid" || current == "canceled")
    return;
  const bool expired =
      type == "checkout.session.expired" && field(s, "status") == "expired";
  const bool paid = type != "checkout.session.expired" &&
                    field(s, "status") == "complete" &&
                    field(s, "payment_status") == "paid";
  if (!expired && !paid)
    return;
  const auto intent = field(s, "payment_intent");
  Query(c.db, "UPDATE stripe_payments SET state=?,session=?,intent=coalesce(nullif(?,''),intent) WHERE purchase=?",
        {paid ? "paid" : "expired", session,
         std::regex_match(intent, std::regex("pi_[A-Za-z0-9_]{5,240}")) ? intent : std::string(), id})
      .row();
  if (expired) commerce::release(c.db,id);
  if (paid) {
    commerce::capture(c.db,id);
    inventory::settle(c.db,id,commerce::settings(c.db,config).at("downloads"));
    Query(
        c.db,
        "INSERT INTO shop_events(owner,name,detail) VALUES(?,'payment.paid',?)",
        {owner, Json{{"id", id}}.dump()})
        .row();
    if (paidHook) paidHook(c.db, id);
  }
  tx.commit();
}
bool expire(const Configuration &config, const std::string &session) {
  if (!config.enabled || !sessionId(session)) return true;
  try {
    const auto result = stripeSessionRequest(apiUrl() + "/" + session + "/expire", config.secret, "", "",
                                             "rgl-expire-" + session);
    return field(result, "status") == "expired";
  } catch (const RequestError &) {
    // Stripe refuses to expire a session that is already complete or expired.
    const auto current = stripeSessionRequest(apiUrl(), config.secret, session, "", "");
    return field(current, "status") == "expired";
  }
}
std::string refund(const Configuration &config, const std::string &session, std::string &intent,
                   const std::string &refundId, const std::string &order, int64_t amount) {
  if (!config.enabled) throw RequestError(409, "paymentUnavailable");
  static const std::regex pattern("pi_[A-Za-z0-9_]{5,240}");
  if (!std::regex_match(intent, pattern)) {
    if (!sessionId(session)) throw RequestError(409, "paymentUnavailable");
    intent = field(stripeSessionRequest(apiUrl(), config.secret, session, "", ""), "payment_intent");
    if (!std::regex_match(intent, pattern)) throw RequestError(502, "paymentUnavailable");
  }
  const std::pair<std::string, std::string> fields[] = {
      {"payment_intent", intent}, {"amount", std::to_string(amount)},
      {"metadata[rgl_refund]", refundId}, {"metadata[rgl_order]", order}};
  std::string form;
  for (const auto &[name, value] : fields) form += (form.empty() ? "" : "&") + encode(name) + "=" + encode(value);
  // The refund id is the idempotency key: a retry after a timeout never pays twice.
  const auto result = stripeSessionRequest(base() + "/v1/refunds", config.secret, "", form, "rgl-refund-" + refundId);
  if (field(result, "object") != "refund" || !result.contains("amount") || result.at("amount") != amount)
    throw RequestError(502, "paymentUnavailable");
  return field(result, "status");
}
} // namespace rgl::stripe

namespace rgl {
void Storefront::stripeWebhook(const std::string &body,
                               const std::string &signature) {
  Connection c(app.databaseFile);
  stripe::webhook(c, payments, *app.vault, body, signature,
                  [this](sqlite3 *db, const std::string &id) { queueOrderMail(db, id, "order.confirmation"); });
}
} // namespace rgl
