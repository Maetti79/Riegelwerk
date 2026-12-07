#include "storefront.hpp"
#include "page_state.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <algorithm>
#include <regex>
#include <set>

namespace rgl {
namespace {
bool matches(const Json &v, const char *pattern, size_t max) {
  return v.is_string() && v.get_ref<const std::string &>().size() <= max &&
         std::regex_match(v.get_ref<const std::string &>(),
                          std::regex(pattern));
}
bool text(const Json &v, int lo, int hi) {
  if (!v.is_string())
    return false;
  auto &s = v.get_ref<const std::string &>();
  auto first = s.find_first_not_of(" \r\n\t");
  return first != s.npos && s.size() <= size_t(hi) &&
         s.find_last_not_of(" \r\n\t") - first + 1 >= size_t(lo);
}
bool valid(const Json &r, const Json &v) {
  auto k = r.at(0).get<std::string>();
  if (k == "text")
    return text(v, r.at(1), r.at(2));
  if (k == "int")
    return v.is_number_integer() && v >= r.at(1) && v <= r.at(2);
  if (k == "oneOf")
    return std::find(r.begin() + 1, r.end(), v) != r.end();
  if (k == "true")
    return v == true;
  if (k == "bool")
    return v.is_boolean();
  if (k == "locale")
    return v.is_object() && v.contains("de") && v.contains("en") &&
           text(v.at("de"), 1, 1200) && text(v.at("en"), 1, 1200);
  if (k == "color")
    return matches(v, "#[a-fA-F0-9]{6}", 7);
  if (k == "slug")
    return matches(v, "[a-z0-9][a-z0-9-]{0,59}", 60);
  if (k == "uuid")
    return matches(
        v, "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", 36);
  if (k == "email")
    return matches(v, R"([^\s@]+@[^\s@]+\.[^\s@]+)", 254);
  if (k == "logo" && v == "")
    return true;
  if (k == "media" || k == "logo")
    return matches(
        v, R"(/(img/[a-z]+\.webp|media/[a-f0-9-]{32,36}\.(png|jpeg|webp)))",
        100);
  throw std::runtime_error("Unknown field rule");
}
Json validate(const Json &schemas, const std::string &form, const Json &input) {
  if (!input.is_object())
    throw RequestError(400, "form");
  Json clean = Json::object();
  for (auto &[key, rule] : schemas.at(form).items()) {
    if (!input.contains(key) || !valid(rule, input.at(key)))
      throw RequestError(400, "field." + key);
    clean[key] = input.at(key);
  }
  return clean;
}
Json listProducts(sqlite3 *db, bool all) {
  Query q(db, "SELECT data FROM records WHERE collection='products' ORDER BY "
              "json_extract(data,'$.rank'),json_extract(data,'$.name')");
  Json rows = Json::array();
  while (q.row()) {
    auto p = Json::parse(q.text(0));
    if (all || p.at("active") == true)
      rows.push_back(std::move(p));
  }
  return rows;
}
Json get(sqlite3 *db, const std::string &table, const std::string &id,
         const Json &fallback = nullptr) {
  Query q(db, "SELECT data FROM records WHERE collection=? AND id=?",
          {table, id});
  return q.row() ? Json::parse(q.text(0)) : fallback;
}
void save(sqlite3 *db, const std::string &table, const std::string &id,
          const Json &value) {
  Query(db,
        "INSERT INTO records VALUES(?,?,?) ON CONFLICT(collection,id) DO "
        "UPDATE SET data=excluded.data",
        {table, id, value.dump()})
      .row();
}
Json basket(sqlite3 *db, const std::string &owner) {
  Query q(db, "SELECT product,qty FROM basket WHERE owner=?", {owner});
  auto result = Json::object();
  while (q.row())
    result[q.text(0)] = sqlite3_column_int(q.s, 1);
  return result;
}
Json orders(sqlite3 *db, const Vault &vault, const std::string &owner,
            bool all) {
  const std::string sql = "SELECT p.id,p.detail,p.status,p.created,s.state FROM purchases p "
                          "LEFT JOIN stripe_payments s ON s.purchase=p.id ";
  const auto condition = all ? "" : "WHERE p.owner=? ";
  const auto query = sql + condition + "ORDER BY p.created DESC,p.id DESC LIMIT 200";
  Query q(db, query.c_str(), all ? std::vector<std::string>{} : std::vector<std::string>{owner});
  Json rows = Json::array();
  while (q.row()) {
    auto id = q.text(0);
    auto o = vault.open("formwerk/order/" + id + "/detail/v1",
                        Json::parse(q.text(1)));
    o["id"] = id;
    o["status"] = q.text(2);
    o["created"] = q.text(3);
    if (!q.text(4).empty()) o["paymentStatus"] = q.text(4);
    rows.push_back(std::move(o));
  }
  return rows;
}
Json sessionState(sqlite3 *db, const CustomerSession &me, const Json &design, bool withProfile) {
  Json profile;
  if (withProfile && !me.user.empty()) profile={{"name",me.name},{"email",me.email}};
  return {{"cart",basket(db,me.owner)},{"design",get(db,"settings","design",design)},
          {"identity",{{"signed",!me.user.empty()},{"admin",me.admin},{"email",withProfile ? me.email : ""}}},
          {"profile",std::move(profile)},{"revision",get(db,"settings","revision",0)}};
}
} // namespace
Storefront::Storefront(App &a, const Json &cfg) : app(a), settings(cfg) {
  auto load = [&](const std::string &k) {
    return Json::parse(readText(app.root / cfg.at(k).get<std::string>()));
  };
  auto env = [](const char *key) -> std::string {
    const char *value = settingEnvironment(key);
    return value ? value : "";
  };
  auto origin = env("RGL_SEO_ORIGIN");
  if (origin.empty()) origin = app.settings.value("publicOrigin", env("RGL_PUBLIC_ORIGIN"));
  searchSeo = seo::config(origin, env("RGL_SEO_INDEX"), env("RGL_SEO_OFFERS"));
  payments = stripe::configuration(app.settings);
  routes = load("routes");
  messages = load("messages");
  design = load("design");
  schemas = load("forms");
  operations = load("operations");
  if (cfg.contains("elements"))
    loadElements(load("elements"));
  Connection c(app.databaseFile);
  c.exec(
      "CREATE TABLE IF NOT EXISTS customer_accounts(id TEXT PRIMARY "
      "KEY,email_index TEXT UNIQUE NOT NULL,password_hash TEXT NOT "
      "NULL,contact TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0);"
      "CREATE TABLE IF NOT EXISTS customer_sessions(hash TEXT PRIMARY "
      "KEY,owner TEXT NOT NULL,expires INTEGER NOT NULL);CREATE INDEX IF NOT "
      "EXISTS session_expiry ON customer_sessions(expires);"
      "CREATE TABLE IF NOT EXISTS shop_events(seq INTEGER PRIMARY KEY "
      "AUTOINCREMENT,owner TEXT NOT NULL,name TEXT NOT NULL,detail TEXT NOT "
      "NULL);CREATE INDEX IF NOT EXISTS events_owner ON shop_events(owner,seq);"
      "CREATE TABLE IF NOT EXISTS basket_requests(owner TEXT,key TEXT,product "
      "TEXT NOT NULL,qty INTEGER NOT NULL,PRIMARY KEY(owner,key));"
      "CREATE TABLE IF NOT EXISTS login_limits(id TEXT PRIMARY KEY,attempts "
      "INTEGER NOT NULL,until INTEGER NOT NULL);"
      "CREATE TABLE IF NOT EXISTS basket(owner TEXT,product TEXT,qty INTEGER "
      "NOT NULL CHECK(qty BETWEEN 1 AND 99),PRIMARY KEY(owner,product));"
      "CREATE TABLE IF NOT EXISTS purchases(id TEXT PRIMARY KEY,owner TEXT NOT "
      "NULL,request_key TEXT NOT NULL,detail TEXT NOT NULL,status TEXT NOT "
      "NULL,created TEXT NOT NULL "
      "DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),UNIQUE(owner,request_key))"
      ";");
  c.exec("CREATE TABLE IF NOT EXISTS invoice_numbers(seq INTEGER PRIMARY KEY "
         "AUTOINCREMENT,purchase TEXT UNIQUE NOT NULL); INSERT OR IGNORE INTO "
         "invoice_numbers(purchase) SELECT id FROM purchases WHERE id NOT IN "
         "(SELECT purchase FROM invoice_numbers) ORDER BY created,id;");
  c.exec("CREATE TABLE IF NOT EXISTS invoice_tasks(task TEXT PRIMARY KEY,owner "
         "TEXT NOT NULL);");
  c.exec("CREATE INDEX IF NOT EXISTS session_owner ON customer_sessions(owner);"
         "CREATE TRIGGER IF NOT EXISTS expire_guest AFTER DELETE ON "
         "customer_sessions "
         "WHEN OLD.owner GLOB 'g:*' BEGIN "
         "DELETE FROM basket WHERE owner=OLD.owner;"
         "DELETE FROM basket_requests WHERE owner=OLD.owner;"
         "DELETE FROM shop_events WHERE owner=OLD.owner; END;");
  // Remove orphaned anonymous data written by releases predating the trigger.
  for (auto table : {"basket", "basket_requests", "shop_events"}) {
    auto sql = std::string("DELETE FROM ") + table +
               " WHERE owner GLOB 'g:*' AND NOT EXISTS(SELECT 1 FROM "
               "customer_sessions s WHERE s.owner=" +
               table + ".owner)";
    c.exec(sql.c_str());
  }
  // Match the exact bytes of the retired built-in label, preserving custom designs.
  Query(c.db, "UPDATE records SET data=json_set(data,'$.brand',?) "
              "WHERE collection='settings' AND id='design' "
              "AND json_extract(data, '$.brand') IN ('WebAssembler', 'WebA#', CAST(X'426C6F636B5369676E' AS TEXT))",
        {design.at("brand").get<std::string>()}).row();
  c.exec("CREATE INDEX IF NOT EXISTS shop_active_rank ON records(json_extract(data,'$.rank'),json_extract(data,'$.name'),id) "
         "WHERE collection='products' AND json_extract(data,'$.active')=1;");
  reapSessions();
  c.exec("CREATE TABLE IF NOT EXISTS confirmed_mailboxes(account TEXT PRIMARY "
         "KEY,email_index TEXT NOT NULL);"
         "CREATE TABLE IF NOT EXISTS invoice_admissions(purchase TEXT PRIMARY "
         "KEY, admitted INTEGER NOT NULL);");
  c.exec("CREATE INDEX IF NOT EXISTS sale_created ON purchases(created DESC,id DESC);"
         "CREATE INDEX IF NOT EXISTS sale_status_time ON purchases(status,created DESC,id DESC);"
         "CREATE INDEX IF NOT EXISTS sale_customer_time ON purchases(owner,created DESC,id DESC);");
  stripe::initialize(c);
  initPasskeys();
  initRecordings();
  content = renderContent();
  Json names = Json::object();
  for (const auto &[key, def] : operations.items())
    names[def.at("handler").get<std::string>()] = key;
  Json ui = {{"routes", routes}, {"messages", messages}, {"views", content},
             {"baseDesign", design}, {"actionNames", std::move(names)}};
  auto resource = app.publicAssets.addJson(ui.dump());
  if (resource.empty()) inlineUi = std::move(ui);
  else uiContextUrl = app.assetPrefix + resource;
}
Json Storefront::pageState(const CustomerSession &me, const Json &route, const Json &query) const {
  Connection connection(app.databaseFile);
  Transaction read(connection,false);
  auto db=connection.db;
  const auto name=route.at("name").get<std::string>();
  auto state=sessionState(db,me,design,name=="account" || name=="login" || name=="register" || name=="checkout");
  if (name == "checkout" && payments.enabled) state["stripeMode"] = payments.live ? "live" : "test";
  pageProducts(db,route,query,messages,me.owner,state);
  auto &history=state["orders"]=Json::array();
  if (!me.user.empty() && (name=="receipt" || name=="account")) {
    std::vector<std::string> args{me.owner};
    std::string sql="SELECT p.id,p.detail,p.status,p.created,sp.state FROM purchases p LEFT JOIN stripe_payments sp ON sp.purchase=p.id WHERE p.owner=?";
    if (name=="receipt") { sql+=" AND p.id=?"; args.push_back(route.at("params").at("id")); }
    else sql+=" ORDER BY p.created DESC,p.id DESC LIMIT 200";
    Query rows(db,sql.c_str(),args);
    while (rows.row()) {
      const auto id=rows.text(0);
      auto detail=app.vault->open("formwerk/order/"+id+"/detail/v1",Json::parse(rows.text(1)));
      Json order = name=="receipt" ? std::move(detail) : Json{{"total",detail.at("total")}};
      order["id"]=id; order["status"]=rows.text(2); order["created"]=rows.text(3);
      if (!rows.text(4).empty()) order["paymentStatus"] = rows.text(4);
      history.push_back(std::move(order));
    }
  }
  read.commit();
  return state;
}
Json Storefront::generation() const {
  Connection c(app.databaseFile);
  return get(c.db, "settings", "revision", 0);
}
Json Storefront::action(const CustomerSession &me, const std::string &name,
                      const Json &input, const std::string *upload) {
  static const std::set<std::string> actions = {
      "products", "basket",      "add",           "events",    "state",
      "dashboard", "customers", "orderDetail", "customerDetail", "adminProducts",
      "pay", "paymentStatus",
      "cart",     "checkout",    "register",      "admin",     "product",
      "design",   "orderStatus", "exportCatalog", "jobStatus", "upload"};
  if (!actions.contains(name))
    throw RequestError(404, "missing");
  Connection c(app.databaseFile);
  auto db = c.db;
  bool write = name == "add" || name == "cart" || name == "checkout" ||
               name == "register" || name == "product" || name == "design" ||
               name == "orderStatus";
  // Avoid a nested write on the job runner's independent SQLite connection.
  std::optional<Transaction> tx;
  const bool report = name == "dashboard" || name == "customers" || name == "orderDetail" ||
                      name == "customerDetail" || name == "adminProducts";
  if (write || report || name == "state" || name == "admin")
    tx.emplace(c, write);
  Json commands = Json::array(), clean;
  auto previous = [&]() -> std::string {
    Query q(db, "SELECT id FROM purchases WHERE owner=? AND request_key=?",
            {me.owner, clean.at("key")});
    return q.row() ? q.text(0) : "";
  };
  auto emit = [&](const std::string &owner, const std::string &event,
                  const Json &value) {
    Query(db, "INSERT INTO shop_events(owner,name,detail) VALUES(?,?,?)",
          {owner, event, value.dump()})
        .row();
    Query(db,
          "DELETE FROM shop_events WHERE owner=? AND seq <= (SELECT seq FROM "
          "shop_events WHERE owner=? ORDER BY seq DESC LIMIT 1 OFFSET 256)",
          {owner, owner})
        .row();
  };
  auto capability = [&](const std::string &op, const Json &a) -> Json {
    if (op == "auth.customer") {
      if (me.user.empty())
        throw RequestError(401, "login");
      return true;
    }
    if (op == "shop.paymentCheckout" || op == "shop.paymentStatus") {
      if (me.user.empty()) throw RequestError(401, "login");
      const auto id = clean.at("id").get<std::string>();
      if (op == "shop.paymentStatus") return stripe::status(db, me.owner, id);
      return stripe::checkout(c, payments, *app.vault, me.owner, id);
    }
    if (op == "shop.products")
      return listProducts(db, false);
    if (op == "shop.basket")
      return basket(db, me.owner);
    if (op == "shop.events") {
      auto in = a.at(0);
      auto after = in.value("after", 0);
      Query q(db,
              "SELECT seq,name,detail FROM shop_events WHERE owner IN (?, "
              "'public') AND seq>CAST(? AS INTEGER) ORDER BY seq LIMIT 100",
              {me.owner, std::to_string(after)});
      Json items = Json::array();
      while (q.row()) {
        after = sqlite3_column_int(q.s, 0);
        items.push_back({{"cursor", after},
                         {"name", q.text(1)},
                         {"data", Json::parse(q.text(2))}});
      }
      return {{"events", items}, {"cursor", after}};
    }
    if (op == "form.check") {
      clean = validate(schemas, a.at(0), a.at(1));
      return clean;
    }
    if (op == "form.fail")
      throw RequestError(400, a.at(0));
    if (op == "ui.text") {
      commands.push_back(
          {{"op", "text"}, {"target", a.at(0)}, {"value", a.at(1)}});
      return nullptr;
    }
    if (op == "shop.state") {
      auto state=sessionState(db,me,design,true);
      state["products"]=listProducts(db,false);
      state["orders"]=orders(db,*app.vault,me.owner,false);
      return state;
    }
    if (op == "shop.cart" || op == "shop.add") {
      std::string id = clean.at("id");
      int qty = clean.at("qty");
      if (me.user.empty()) {
        Query active(db,
                     "SELECT 1 FROM customer_sessions WHERE hash=? AND owner=? "
                     "AND expires>unixepoch()",
                     {app.sessionIndex(me.token), me.owner});
        if (!active.row())
          throw RequestError(401, "login");
      }
      if (op == "shop.add") {
        Query prior(
            db,
            "SELECT product,qty FROM basket_requests WHERE owner=? AND key=?",
            {me.owner, clean.at("key")});
        if (prior.row()) {
          if (prior.text(0) != id || sqlite3_column_int(prior.s, 1) != qty)
            throw RequestError(409, "keyConflict");
          return basket(db, me.owner);
        }
        if (me.user.empty()) {
          Query count(db, "SELECT count(*) FROM basket_requests WHERE owner=?",
                      {me.owner});
          count.row();
          if (sqlite3_column_int(count.s, 0) >= 512)
            throw RequestError(429, "busy");
        }
        Query(db, "INSERT INTO basket_requests VALUES(?,?,?,?)",
              {me.owner, clean.at("key"), id, std::to_string(qty)})
            .row();
        qty = std::min(99, qty + basket(db, me.owner).value(id, 0));
      }
      if (qty) {
        auto p = get(db, "products", id);
        if (!p.is_object() || p.at("active") != true)
          throw RequestError(409, "unavailable");
        Query(db,
              "INSERT INTO basket VALUES(?,?,?) ON CONFLICT(owner,product) DO "
              "UPDATE SET qty=excluded.qty",
              {me.owner, id, std::to_string(qty)})
            .row();
      } else
        Query(db, "DELETE FROM basket WHERE owner=? AND product=?",
              {me.owner, id})
            .row();
      emit(me.owner, "basket.updated", {{"id", id}, {"qty", qty}});
      return basket(db, me.owner);
    }
    if (op == "shop.count") {
      int total = 0;
      for (auto &n : a.at(0))
        total += n.get<int>();
      return total;
    }
    if (op == "shop.lines") {
      Json rows = Json::array();
      if (!previous().empty())
        return rows;
      auto cart = basket(db, me.owner);
      for (auto &[id, qty] : cart.items()) {
        auto p = get(db, "products", id);
        if (!p.is_object() || p.at("active") != true)
          throw RequestError(409, "cartChanged");
        rows.push_back({{"id", id},
                        {"name", p.at("name")},
                        {"kind", p.at("kind")},
                        {"price", p.at("price")},
                        {"qty", qty},
                        {"image", p.at("image")}});
      }
      return rows;
    }
    if (op == "shop.order") {
      auto existing = previous();
      if (!existing.empty()) {
        auto payment = stripe::status(db, me.owner, existing);
        if (payment.at("status") != "demo") return {{"id", existing}, {"paymentRequired", payment.at("status") != "paid"}};
        return {{"id", existing}};
      }
      if (a.at(1).empty())
        throw RequestError(409, "emptyCart");
      std::string id = "RGL-" + randomHex(8);
      auto detail = clean;
      detail.erase("key");
      detail["items"] = a.at(1);
      detail["total"] = a.at(2);
      detail["mode"] = payments.enabled ? "stripe" : "demo";
      detail["issuer"] = app.settings.value("invoice", Json::object());
      auto enc = app.vault->seal("formwerk/order/" + id + "/detail/v1", detail);
      Query(db,
            "INSERT INTO purchases(id,owner,request_key,detail,status) "
            "VALUES(?,?,?,?,'new')",
            {id, me.owner, clean.at("key"), enc.dump()})
          .row();
      if (payments.enabled) stripe::record(db, payments, id, detail.at("total"));
      Query(db, "INSERT INTO invoice_numbers(purchase) VALUES(?)", {id}).row();
      Query(db, "DELETE FROM basket WHERE owner=?", {me.owner}).row();
      emit(me.owner, "order.placed", {{"id", id}});
      if (payments.enabled) return {{"id", id}, {"paymentRequired", true}};
      return {{"id", id}};
    }
    if (op == "shop.register") {
      if (me.user.empty())
        throw RequestError(401, "login");
      Json contact = {{"email", me.email}, {"name", clean.at("name")}};
      Query(db, "UPDATE customer_accounts SET contact=? WHERE id=?",
            {app.vault
                 ->seal("formwerk/account/" + me.user + "/contact/v1", contact)
                 .dump(),
             me.user})
          .row();
      return contact;
    }
    if (report && op == "shop." + name) {
      if (!me.admin) throw RequestError(403, "adminOnly");
      return adminReports.read(db, *app.vault, name, a.at(0));
    }
    if (op == "shop.manage")
      return {{"products", listProducts(db, true)},
              {"orders", orders(db, *app.vault, "", true)}};
    if (op == "shop.product" || op == "shop.design") {
      if (op == "shop.product")
        save(db, "products", clean.at("id"), clean);
      else
        save(db, "settings", "design", clean);
      save(db, "settings", "revision", randomHex(16));
      emit("public",
           op == "shop.product" ? "catalog.changed" : "design.changed",
           Json::object());
      return true;
    }
    if (op == "shop.status") {
      if (!a.at(0).contains("id") || !a[0]["id"].is_string())
        throw RequestError(400, "form");
      if (a.at(0).at("status") != "new") stripe::requireSettled(db, a.at(0).at("id"));
      Query(db, "UPDATE purchases SET status=? WHERE id=?",
            {a.at(0).at("status"), a.at(0).at("id")})
          .row();
      if (!sqlite3_changes(db))
        throw RequestError(404, "missing");
      return true;
    }
    throw std::runtime_error("Unknown shop operation");
  };
  bool zero = name == "state" || name == "admin" || name == "products" ||
              name == "basket";
  auto result =
      app.execute("Store." + name, zero ? Json::array() : Json::array({input}),
                  me.admin, upload, capability);
  if (tx)
    tx->commit();
  if (name == "product" || name == "design")
    app.publish({{"revision", generation()}});
  return {{"value", result.value}, {"commands", commands}};
}
std::optional<Json> Storefront::watch(const Json &field) const {
  if (!field.is_object() || field.value("target", "") != "product.price" ||
      field.value("model", "") != "product" ||
      field.value("field", "") != "price")
    return {};
  Connection c(app.databaseFile);
  auto p = get(c.db, "products", field.value("id", ""));
  if (!p.is_object() || p.at("active") != true)
    return {};
  int cents = p.at("price");
  std::string val = std::to_string(cents / 100),
              tail = std::to_string(100 + cents % 100).substr(1);
  return Json{{"op", "text"},
              {"target", "product.price"},
              {"value", field.value("lang", "de") == "de"
                            ? val + "," + tail + " €"
                            : "€" + val + "." + tail}};
}
} // namespace rgl
