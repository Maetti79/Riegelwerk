#include "storefront.hpp"
#include "commerce.hpp"
#include "shop_locale.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <regex>

// Contact form. Messages are stored encrypted and shown in the back office.
// A hidden "website" field catches simple bots, and each source address may
// send 20 messages in five minutes.
namespace rgl {
void throttle(sqlite3 *, const std::string &, int);
namespace {
std::string field(const Json &in, const char *key, size_t min, size_t max, bool multiline) {
  const auto v = in.value(key, Json());
  if (!v.is_string()) throw RequestError(400, std::string("field.") + key);
  const auto &s = v.get_ref<const std::string &>();
  const auto first = s.find_first_not_of(" \t\r\n");
  if (first == s.npos || s.size() > max || s.size() - first < min ||
      std::any_of(s.begin(), s.end(), [&](unsigned char c) {
        return c == 127 || (c < 32 && !(multiline && (c == '\n' || c == '\r' || c == '\t')));
      }))
    throw RequestError(400, std::string("field.") + key);
  return s;
}
std::string domain(const std::string &id) { return "contact/v1/" + id; }
} // namespace

void Storefront::initContact() {
  Connection c(app.databaseFile);
  c.exec("CREATE TABLE IF NOT EXISTS contact_messages(id TEXT PRIMARY KEY,created INTEGER NOT NULL,"
         "state TEXT NOT NULL,body TEXT NOT NULL);"
         "CREATE INDEX IF NOT EXISTS contact_recent ON contact_messages(state,created DESC);");
}

Json Storefront::contactAction(const CustomerSession &me, const std::string &name, const Json &in,
                               const std::string &peer) {
  Connection c(app.databaseFile);
  if (name == "contact.send") {
    if (!in.is_object()) throw RequestError(400, "form");
    // Bots fill every field; people never see this one.
    if (in.contains("website") && in.at("website") != "") return {{"received", true}};
    Json message = {{"name", field(in, "name", 2, 100, false)},
                    {"email", field(in, "email", 3, 254, false)},
                    {"message", field(in, "message", 10, 4000, true)}};
    if (!std::regex_match(message["email"].get<std::string>(), std::regex(R"([^\s@]+@[^\s@]+\.[^\s@]+)")))
      throw RequestError(400, "field.email");
    const auto lang = in.value("lang", Json("en"));
    message["lang"] = lang.is_string() && shopLocale::supported(lang.get<std::string>()) ? lang : Json("en");
    if (!me.user.empty()) message["account"] = me.user;
    Transaction tx(c);
    throttle(c.db, app.vault->index("contact.peer", peer), 20);
    Query open(c.db, "SELECT count(*) FROM contact_messages WHERE state='new'");
    open.row();
    if (sqlite3_column_int(open.s, 0) >= 2000) throw RequestError(429, "busy");
    open.release();
    const auto id = randomHex(12);
    Query(c.db, "INSERT INTO contact_messages VALUES(?,unixepoch(),'new',?)",
          {id, app.vault->seal(domain(id), message).dump()}).row();
    // The merchant gets a copy at the shop address from the settings.
    const auto inbox = commerce::settings(c.db, payments).value("email", "");
    if (!inbox.empty())
      queueMail(c.db, "contact.received", message.at("lang"), inbox,
                {{"name", message.at("name")}, {"email", message.at("email")}, {"message", message.at("message")}},
                "contact/" + id);
    tx.commit();
    return {{"received", true}};
  }
  if (!me.admin) throw RequestError(403, "adminOnly");
  if (name == "contact.list") {
    const auto state = in.value("state", Json("open"));
    Json rows = Json::array();
    Query q(c.db, state == "all"
                      ? "SELECT id,created,state,body FROM contact_messages ORDER BY created DESC LIMIT 200"
                      : "SELECT id,created,state,body FROM contact_messages WHERE state='new' ORDER BY created DESC LIMIT 200");
    while (q.row()) {
      auto message = app.vault->open(domain(q.text(0)), Json::parse(q.text(3)));
      message["id"] = q.text(0);
      message["created"] = sqlite3_column_int64(q.s, 1);
      message["state"] = q.text(2);
      rows.push_back(std::move(message));
    }
    return rows;
  }
  if (name == "contact.update") {
    const auto id = in.value("id", Json()), state = in.value("state", Json());
    if (!id.is_string() || !std::regex_match(id.get<std::string>(), std::regex("[a-f0-9]{24}")) ||
        (state != "new" && state != "done" && state != "deleted"))
      throw RequestError(400, "form");
    if (state == "deleted")
      Query(c.db, "DELETE FROM contact_messages WHERE id=?", {id}).row();
    else
      Query(c.db, "UPDATE contact_messages SET state=? WHERE id=?", {state, id}).row();
    if (!sqlite3_changes(c.db)) throw RequestError(404, "missing");
    return true;
  }
  throw RequestError(404, "missing");
}
} // namespace rgl
