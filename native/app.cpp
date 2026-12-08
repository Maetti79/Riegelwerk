#include "app.hpp"
#include "storefront.hpp"
#include "input_json.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <fstream>
#include <random>
#include <regex>
#include <unistd.h>

namespace rgl {
namespace {
std::string uuid() {
  unsigned char raw[16];
  sqlite3_randomness(sizeof(raw), raw);
  static constexpr char hex[] = "0123456789abcdef";
  std::string out;
  for (auto b : raw) {
    out += hex[b >> 4];
    out += hex[b % 16];
  }
  return out;
}
std::string asText(const Json &j) {
  return j.is_string() ? j.get<std::string>() : j.dump();
}
std::string escape(std::string s) {
  std::string r;
  for (char c : s) {
    switch (c) {
    case '&':
      r += "&amp;";
      break;
    case '<':
      r += "&lt;";
      break;
    case '>':
      r += "&gt;";
      break;
    case '"':
      r += "&quot;";
      break;
    case '\'':
      r += "&#39;";
      break;
    default:
      r += c;
    }
  }
  return r;
}
bool inside(const fs::path &parent, const fs::path &p) {
  auto rel = p.lexically_relative(parent);
  return !rel.empty() && !rel.is_absolute() && *rel.begin() != "..";
}
} // namespace
App::App(const fs::path &manifest, const fs::path &directory) {
  root = fs::canonical(manifest).parent_path();
  config = Json::parse(readText(manifest));
  auto actionInfo = config.value("actionInfo", Json::object());
  auto actions = config.value("actions", Json::object());
  if (!actionInfo.is_object())
    throw std::runtime_error("Expected actionInfo object");
  for (const auto &[name, info] : actionInfo.items()) {
    if (!actions.contains(name) || !info.is_object())
      throw std::runtime_error("Invalid actionInfo entry: " + name);
    auto access = info.value("access", "handler");
    if (access != "handler" && access != "admin")
      throw std::runtime_error("Unknown action access rule: " + name);
  }
  settings = privateSettings();
  imageNormalization = imagePolicy(settings);
  if (settings.contains("services"))
    for (const auto &[name, service] : settings.at("services").items())
      config["services"][name] = service;
  if (settings.contains("database") &&
      settings.at("database").value("driver", "") != "sqlite")
    throw std::runtime_error("Expected SQLite configuration");
  if (config.contains("assetVersionFile")) {
    int version =
        Json::parse(
            readText(root / config["assetVersionFile"].get<std::string>()))
            .at("version");
    if (version < 1)
      throw std::runtime_error("Invalid asset version");
    assetPrefix = "/v/" + std::to_string(version);
  }
  if (config.contains("assets"))
    throw std::runtime_error(
        "Replace directory asset mounts with an explicit publicFiles map");
  auto files = config.value("publicFiles", Json::object());
  for (const auto &[url, rel] : files.items()) {
    auto file = (root / rel.get<std::string>()).lexically_normal();
    if (!std::regex_match(
            url,
            std::regex(
                R"(/[a-zA-Z0-9_-]+(/[a-zA-Z0-9_-]+)*\.(css|js|mjs|svg|webp|png|jpg|ico|webm|ogg|mp3|mp4|woff2))")) ||
        file.extension() != fs::path(url).extension() ||
        file.filename().string().starts_with(".") ||
        rel.get<std::string>().starts_with("/"))
      throw std::runtime_error("Invalid public asset declaration");
    publicFiles.emplace(url, file);
  }
  fs::create_directories(directory / "files");
  data = fs::canonical(directory);
  if (config.contains("storefront") ||
      !config.value("sensitiveFields", Json::object()).empty()) {
    auto configured = settings.value("keyDirectory", "");
    const char *keys =
        configured.empty() ? settingEnvironment("RGL_KEY_DIR") : configured.c_str();
    if (!keys || !*keys)
      throw std::runtime_error("Set RGL_KEY_DIR to the private key directory");
    auto dir = fs::canonical(keys);
    if (dir == data || inside(data, dir))
      throw std::runtime_error(
          "Keep the key store outside the database directory");
    vault = std::make_unique<Vault>(dir);
  }
  for (auto &src : config.at("sources")) {
    auto file = root / src.get<std::string>();
    auto item = compile(readText(file), file.string());
    program.merge(item);
    if (!item.empty())
      throw std::runtime_error("Duplicate type in " + file.string());
  }
  for (const char *section : {"routes", "actions", "jobs"}) {
    auto defs = config.value(section, Json::object());
    for (const auto &[key, v] : defs.items()) {
      std::string target = v;
      auto sep = target.find('.');
      auto cls = target.substr(0, sep),
           method = sep == std::string::npos ? "" : target.substr(sep + 1);
      if (!program.contains(cls) || program.at(cls).contract ||
          !program.at(cls).methods.contains(method) ||
          program.at(cls).methods.at(method).params.size() !=
              (std::string(section) == "jobs" ? 2u : 1u))
        throw std::runtime_error("Invalid " + std::string(section) +
                                 " target for " + key);
    }
  }
  sqlite3 *raw = nullptr;
  // An existing store may have a live WAL. Keep its file and sidecars together.
  databaseFile = data / "rgl.sqlite";
  const auto legacyDatabase = data / "wa.sqlite";
  if (fs::exists(legacyDatabase)) {
    if (fs::exists(databaseFile))
      throw std::runtime_error("Two shop databases in this directory; select one before starting");
    databaseFile = legacyDatabase;
  }
  int rc = sqlite3_open(databaseFile.c_str(), &raw);
  db.reset(raw);
  if (rc != SQLITE_OK)
    throw std::runtime_error("Cannot open database");
  sqlite3_busy_timeout(raw, 5000);
  const char *ddl =
      "PRAGMA journal_mode=WAL;"
      "CREATE TABLE IF NOT EXISTS published_media(name TEXT PRIMARY KEY);"
      "CREATE TABLE IF NOT EXISTS seeded(name TEXT PRIMARY KEY);"
      "CREATE TABLE IF NOT EXISTS records(collection TEXT,id TEXT,data TEXT "
      "NOT NULL,PRIMARY KEY(collection,id));"
      "CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,name TEXT,payload "
      "TEXT,dedupe TEXT,state TEXT,due INTEGER,attempt INTEGER DEFAULT 0,token "
      "TEXT,lease INTEGER,result TEXT,error TEXT,UNIQUE(name,dedupe));"
      "CREATE INDEX IF NOT EXISTS runnable ON jobs(state,due);"
      // Storefront listings read active products in rank order. Without this
      // index every page view parsed and sorted the JSON of every product.
      "CREATE INDEX IF NOT EXISTS product_rank ON records("
      "json_extract(data,'$.rank'),json_extract(data,'$.name'),id) "
      "WHERE collection='products' AND json_extract(data,'$.active')=1;";
  if (sqlite3_exec(raw, ddl, nullptr, nullptr, nullptr) != SQLITE_OK)
    throw std::runtime_error(sqlite3_errmsg(raw));
  if (vault) {
    Query(raw, "CREATE TABLE IF NOT EXISTS vault_meta(id INTEGER PRIMARY KEY, "
               "check_value TEXT)")
        .row();
    auto marker = vault->index("wa-database", "v1");
    Query(raw, "INSERT OR IGNORE INTO vault_meta VALUES(1,?)", {marker}).row();
    Query q(raw, "SELECT check_value FROM vault_meta WHERE id=1");
    if (!q.row() || q.text(0) != marker)
      throw std::runtime_error("Wrong key store for this database");
  }
  auto seeds = config.value("seeds", Json::object());
  Query(raw, "BEGIN IMMEDIATE").row();
  try {
    for (const auto &[collection, path] : seeds.items()) {
      Query flag(raw, "SELECT 1 FROM seeded WHERE name=?", {collection});
      if (flag.row())
        continue;
      auto rows = Json::parse(readText(root / path.get<std::string>()));
      for (const auto &row : rows)
        Query(raw, "INSERT OR IGNORE INTO records VALUES(?,?,?)",
              {collection, row.at("id"),
               fieldRecord(collection, row.at("id"), row, true).dump()})
            .row();
      Query(raw, "INSERT INTO seeded VALUES(?)", {collection}).row();
    }
    Query(raw, "COMMIT").row();
  } catch (...) {
    sqlite3_exec(raw, "ROLLBACK", nullptr, nullptr, nullptr);
    throw;
  }
  if (config.contains("storefront"))
    shop = std::make_unique<Storefront>(*this, config.at("storefront"));
}
App::~App() {
  if (runner.joinable()) {
    runner.request_stop();
    wake.notify_all();
    runner.join();
  }
  if (logFd >= 0)
    close(logFd);
}
bool App::publishedMedia(const std::string &name) {
  std::lock_guard lock(dbMutex);
  return Query(db.get(), "SELECT 1 FROM published_media WHERE name=?", {name})
      .row();
}
fs::path App::storagePath(const std::string &name) const {
  fs::path rel(name);
  if (name.empty() || rel.is_absolute() || name.size() > 1024 ||
      name.find('\0') != std::string::npos)
    throw std::runtime_error("Invalid path");
  for (auto &part : rel)
    if (part == ".." || part == ".")
      throw std::runtime_error("Invalid path");
  auto base = data / "files", p = fs::weakly_canonical(base / rel);
  if (!inside(base, p) || p == base)
    throw std::runtime_error("Invalid storage path");
  return p;
}
std::string App::readAsset(const std::string &name) const {
  const auto &pages = config.at("templates");
  if (!pages.contains(name))
    throw std::runtime_error("Unknown template");
  return readText(root / pages.at(name).get<std::string>());
}
Json App::fieldRecord(const std::string &table, const std::string &id,
                      Json data, bool write) const {
  auto policy = config.value("sensitiveFields", Json::object());
  if (!policy.contains(table))
    return data;
  for (const std::string field : policy.at(table)) {
    if (!data.contains(field))
      continue;
    auto domain = Json::array({"record", table, id, field}).dump();
    data[field] = write ? vault->seal(domain, data.at(field))
                        : vault->open(domain, data.at(field));
  }
  return data;
}
Json App::record(const std::string &op, const Json &a) {
  auto collection = a.at(0).get<std::string>();
  auto allowed = config.value("collections", Json::array());
  if (std::find(allowed.begin(), allowed.end(), collection) == allowed.end())
    throw std::runtime_error("Unknown collection");
  std::lock_guard lock(dbMutex);
  auto raw = db.get();
  if (op == "db.list") {
    Query q(
        raw,
        "SELECT data,id FROM records WHERE collection=? ORDER BY id LIMIT 1001",
        {collection});
    Json r = Json::array();
    while (q.row()) {
      if (r.size() == 1000)
        throw std::runtime_error("Collection too large");
      r.push_back(
          fieldRecord(collection, q.text(1), Json::parse(q.text(0)), false));
    }
    return r;
  }
  auto id = a.at(1).get<std::string>();
  if (id.empty() || id.size() > 160)
    throw std::runtime_error("Invalid record id");
  if (op == "db.read") {
    Query q(raw, "SELECT data FROM records WHERE collection=? AND id=?",
            {collection, id});
    return q.row() ? fieldRecord(collection, id, Json::parse(q.text(0)), false)
                   : Json(nullptr);
  }
  if (op == "db.save") {
    if (a.at(2).dump().size() > 1024 * 1024)
      throw std::runtime_error("Record too large");
    auto v = fieldRecord(collection, id, a.at(2), true).dump();
    if (v.size() > 4 * 1024 * 1024)
      throw std::runtime_error("Record too large");
    Query(raw,
          "INSERT INTO records VALUES(?,?,?) ON CONFLICT(collection,id) DO "
          "UPDATE SET data=excluded.data",
          {collection, id, v})
        .row();
    return a.at(2);
  }
  if (op == "db.remove") {
    Query(raw, "DELETE FROM records WHERE collection=? AND id=?",
          {collection, id})
        .row();
    return sqlite3_changes(raw);
  }
  throw std::runtime_error("Unknown database operation");
}
Json App::jobs(const std::string &op, const Json &a) {
  std::lock_guard lock(dbMutex);
  auto raw = db.get();
  auto name = a.at(0).get<std::string>();
  if (op == "job.status") {
    Query q(raw, "SELECT state,attempt,result,error,name FROM jobs WHERE id=?",
            {name});
    if (!q.row())
      return nullptr;
    auto r = q.text(2);
    return {{"id", name},
            {"state", q.text(0)},
            {"attempt", sqlite3_column_int(q.s, 1)},
            {"name", q.text(4)},
            {"result",
             r.empty() ? Json(nullptr)
             : vault   ? vault->open("jobs/" + name + "/result", Json::parse(r))
                       : Json::parse(r)},
            {"error", q.text(3)}};
  }
  if (op != "job.enqueue" ||
      !config.value("jobs", Json::object()).contains(name))
    throw std::runtime_error("Unknown job");
  int delay = a.size() > 2 ? a.at(2).get<int>() : 0;
  auto payload = a.size() > 1 ? a.at(1).dump() : "null";
  auto key = a.size() > 3 && !a[3].is_null() ? a[3].get<std::string>() : "";
  if (delay < 0 || delay > 31536000 || payload.size() > 65536 ||
      key.size() > 160)
    throw std::runtime_error("Invalid job arguments");
  auto id = uuid();
  if (vault) {
    payload =
        vault->seal("jobs/" + id + "/payload", Json::parse(payload)).dump();
    if (!key.empty())
      key = vault->index("jobs/dedupe/" + name, key);
  }
  Query(raw,
        "INSERT INTO jobs(id,name,payload,dedupe,state,due) "
        "SELECT ?,?,?,nullif(?,''),'queued',unixepoch()+? WHERE ? <> "
        "'invoice.email' "
        "OR (SELECT count(*) FROM jobs WHERE name='invoice.email' AND state IN "
        "('queued','running')) < 100 "
        "ON CONFLICT(name,dedupe) DO NOTHING",
        {id, name, payload, key, std::to_string(delay), name})
      .row();
  if (!key.empty()) {
    Query q(raw, "SELECT id FROM jobs WHERE name=? AND dedupe=?", {name, key});
    if (q.row())
      id = q.text(0);
    else
      throw RequestError(429, "busy");
  } else if (sqlite3_changes(raw) == 0)
    throw RequestError(429, "busy");
  wake.notify_one();
  return id;
}
bool App::runNext() {
  std::string id, target, payload, token = uuid();
  int attempt;
  {
    std::lock_guard lock(dbMutex);
    auto raw = db.get();
    Query(raw, "UPDATE jobs SET state='failed',error='lease expired' WHERE "
               "state='running' AND lease<=unixepoch() AND attempt>=3")
        .row();
    Query q(
        raw,
        "UPDATE jobs SET "
        "state='running',attempt=attempt+1,token=?,lease=unixepoch()+120 WHERE "
        "id=(SELECT id FROM jobs WHERE attempt<3 AND ((state='queued' AND "
        "due<=unixepoch()) OR (state='running' AND lease<=unixepoch())) ORDER "
        "BY due,id LIMIT 1) RETURNING id,name,payload,attempt",
        {token});
    if (!q.row())
      return false;
    id = q.text(0);
    target = q.text(1);
    payload = q.text(2);
    attempt = sqlite3_column_int(q.s, 3);
  }
  try {
    auto r = execute(config.at("jobs").at(target),
                     Json::array({vault ? vault->open("jobs/" + id + "/payload",
                                                      Json::parse(payload))
                                        : Json::parse(payload),
                                  {{"id", id}, {"attempt", attempt}}}))
                 .value.dump();
    if (r.size() > 65536)
      throw std::runtime_error("Job result too large");
    if (vault)
      r = vault->seal("jobs/" + id + "/result", Json::parse(r)).dump();
    std::lock_guard lock(dbMutex);
    Query(db.get(),
          "UPDATE jobs SET state='done',result=?,error=NULL WHERE id=? AND "
          "token=?",
          {r, id, token})
        .row();
  } catch (const std::exception &e) {
    std::lock_guard lock(dbMutex);
    Query(db.get(),
          "UPDATE jobs SET state=?,due=unixepoch()+?,error=? WHERE id=? AND "
          "token=?",
          {attempt >= 3 ? "failed" : "queued",
           std::to_string(1 << (attempt - 1)),
           failure(e, "job").at("reference").get<std::string>(), id, token})
        .row();
  }
  return true;
}
void App::jobLoop(std::stop_token stop) {
  auto nextSweep = std::chrono::steady_clock::now() + std::chrono::minutes(5);
  while (!stop.stop_requested()) {
    try {
      if (shop && std::chrono::steady_clock::now() >= nextSweep) {
        nextSweep = std::chrono::steady_clock::now() + std::chrono::minutes(5);
        shop->reapSessions();
      }
      if (runNext())
        continue;
      if (shop && shop->deliverMail())
        continue;
    } catch (const std::exception &e) {
      failure(e, "job");
    }
    std::unique_lock lock(wakeMutex);
    wake.wait_for(lock, std::chrono::milliseconds(400));
  }
}
void App::startJobs() {
  runner = std::jthread([this](std::stop_token token) { jobLoop(token); });
}
uint64_t App::cursor() const {
  std::lock_guard lock(eventMutex);
  return revision;
}
void App::publish(Json event) {
  if (event.dump().size() > 65536)
    throw std::runtime_error("Event too large");
  std::lock_guard lock(eventMutex);
  events.emplace_back(++revision, std::move(event));
  if (events.size() > 128)
    events.pop_front();
}
std::vector<Json> App::updates(uint64_t &since) const {
  std::vector<Json> r;
  std::lock_guard lock(eventMutex);
  if (!events.empty() && since + 1 < events.front().first)
    r.push_back({{"type", "sync"}, {"revision", revision}});
  else
    for (const auto &[seq, e] : events)
      if (seq > since)
        r.push_back({{"type", "event"}, {"revision", seq}, {"value", e}});
  since = revision;
  return r;
}
Reply App::execute(const std::string &target, const Json &args, bool admin,
                   const std::string *upload, const Host &extra) {
  Reply reply;
  auto host = [&](const std::string &op, const Json &a) -> Json {
    if (op == "pdf.invoice" || op == "mail.send")
      return documentCapability(*this, op, a);
    if (op == "mail.invoice" && shop)
      return shop->deliverInvoice(a.at(0));
    if (op == "upload.save") {
      if (!upload || upload->size() < 12 || upload->size() > 2 * 1024 * 1024)
        throw RequestError(400, "Expected an image");
      const auto inputFormat = imageFormat(*upload);
      if (inputFormat.empty()) throw RequestError(400, "image");
      // Generic RGL uploads retain their declared bytes. Public storefront media is
      // published only after decoding and re-encoding the chosen raster format.
      const bool storefront = config.contains("storefront");
      const auto format = storefront ? imageNormalization.at("format").get<std::string>() : inputFormat;
      const auto bytes = storefront ? normalizeProductImage(*upload, imageNormalization) : *upload;
      const auto path = "uploads/" + uuid() + "." + format;
      auto result = integration(*this, "file.write", Json::array({path, bytes}));
      try {
        std::lock_guard lock(dbMutex);
        Query(db.get(), "INSERT INTO published_media VALUES(?)", {fs::path(path).filename().string()}).row();
      } catch (...) {
        std::error_code ignored;
        fs::remove(storagePath(path), ignored);
        throw;
      }
      return result;
    }
    if (op == "http.file") {
      auto name = a.at(0).get<std::string>();
      if (!admin ||
          !std::regex_match(name, std::regex("exports/[a-f0-9]{32}\\.zip")))
        throw RequestError(403, "adminOnly");
      reply.bytes = readPublicFile(data / "files", name, 9 * 1024 * 1024);
      reply.headers["Content-Type"] = a.at(1);
      return nullptr;
    }
    if (op == "auth.admin") {
      if (!admin)
        throw RequestError(403, "Administrator required");
      return true;
    }
    if (op.starts_with("db."))
      return record(op, a);
    if (op.starts_with("job."))
      return jobs(op, a);
    if (op == "json.parse")
      return inputJson(a.at(0).get<std::string>(), true);
    if (op == "json.stringify")
      return a.at(0).dump(a.size() > 1 && a[1] == true ? 2 : -1);
    if (op == "http.fail") {
      int status = a.at(0);
      if (status < 400 || status > 599)
        throw std::runtime_error("Invalid error status");
      throw RequestError(status, a.at(1));
    }
    if (op == "list.append") {
      auto list = a.at(0);
      if (!list.is_array() || list.size() >= 1000)
        throw std::runtime_error("Invalid list");
      list.push_back(a.at(1));
      return list;
    }
    if (op == "num.inRange")
      return a.at(0).is_number_integer() && a.at(0) >= a.at(1) &&
             a.at(0) <= a.at(2);
    if (op == "money.euro") {
      auto cents = a.at(0).get<int64_t>();
      if (cents < 0)
        throw std::runtime_error("Negative price");
      auto tail = std::to_string(cents % 100 + 100).substr(1);
      return a.at(1) == "en" ? "€" + std::to_string(cents / 100) + "." + tail
                             : std::to_string(cents / 100) + "," + tail + " €";
    }
    if (op == "data.set") {
      auto v = a.at(0);
      if (!v.is_object())
        throw std::runtime_error("Expected record");
      v[a.at(1).get<std::string>()] = a.at(2);
      return v;
    }
    if (op == "data.pair")
      return Json::object({{a.at(0).get<std::string>(), a.at(1)}});
    if (op == "data.get") {
      auto k = a.at(1).get<std::string>();
      return a.at(0).contains(k) ? a[0][k] : Json(nullptr);
    }
    if (op == "html.escape")
      return escape(asText(a.at(0)));
    if (op == "view.read")
      return readAsset(a.at(0));
    if (op == "text.replace") {
      auto s = a.at(0).get<std::string>(), from = a.at(1).get<std::string>(),
           to = asText(a.at(2));
      auto i = s.find(from);
      if (i != std::string::npos)
        s.replace(i, from.size(), to);
      return s;
    }
    if (op == "http.setStatus") {
      int v = a.at(0);
      if (v < 200 || v > 599)
        throw std::runtime_error("Invalid status");
      reply.status = v;
      return nullptr;
    }
    if (op == "http.setHeader") {
      auto k = a.at(0).get<std::string>(), v = a.at(1).get<std::string>();
      if (!std::regex_match(k, std::regex("[A-Za-z0-9-]+")) ||
          v.find_first_of("\r\n") != v.npos)
        throw std::runtime_error("Invalid header");
      reply.headers[k] = v;
      return nullptr;
    }
    if (op == "http.html") {
      reply.headers["Content-Type"] = "text/html; charset=utf-8";
      return a.at(0);
    }
    if (op == "live.emit") {
      publish(a.at(0));
      return true;
    }
    if (extra && (op == "auth.customer" || op.starts_with("shop.") ||
                  op.starts_with("form.") || op.starts_with("ui.")))
      return extra(op, a);
    return integration(*this, op, a);
  };
  reply.value = invoke(program, target, args, host);
  return reply;
}
} // namespace rgl
