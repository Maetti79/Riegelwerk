#include "app.hpp"
#include <fstream>
#include <random>
#include <regex>

namespace wa {
namespace {
struct Query {
  sqlite3_stmt *s = nullptr;
  Query(sqlite3 *db, const char *q,
        const std::vector<std::string> &values = {}) {
    if (sqlite3_prepare_v2(db, q, -1, &s, nullptr) != SQLITE_OK)
      throw std::runtime_error(sqlite3_errmsg(db));
    for (size_t i = 0; i < values.size(); ++i)
      if (sqlite3_bind_text(s, i + 1, values[i].data(), values[i].size(),
                            SQLITE_TRANSIENT) != SQLITE_OK) {
        sqlite3_finalize(s);
        throw std::runtime_error("SQL parameter error");
      }
  }
  Query(const Query &) = delete;
  ~Query() { sqlite3_finalize(s); }
  bool row() {
    int r = sqlite3_step(s);
    if (r != SQLITE_DONE && r != SQLITE_ROW)
      throw std::runtime_error(sqlite3_errmsg(sqlite3_db_handle(s)));
    return r == SQLITE_ROW;
  }
  std::string text(int i) {
    auto v = sqlite3_column_text(s, i);
    return v ? reinterpret_cast<const char *>(v) : "";
  }
};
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
  fs::create_directories(directory / "files");
  data = fs::canonical(directory);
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
  int rc = sqlite3_open((data / "wa.sqlite").c_str(), &raw);
  db.reset(raw);
  if (rc != SQLITE_OK)
    throw std::runtime_error("Cannot open database");
  sqlite3_busy_timeout(raw, 5000);
  const char *ddl =
      "PRAGMA journal_mode=WAL;"
      "CREATE TABLE IF NOT EXISTS seeded(name TEXT PRIMARY KEY);"
      "CREATE TABLE IF NOT EXISTS records(collection TEXT,id TEXT,data TEXT "
      "NOT NULL,PRIMARY KEY(collection,id));"
      "CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,name TEXT,payload "
      "TEXT,dedupe TEXT,state TEXT,due INTEGER,attempt INTEGER DEFAULT 0,token "
      "TEXT,lease INTEGER,result TEXT,error TEXT,UNIQUE(name,dedupe));"
      "CREATE INDEX IF NOT EXISTS runnable ON jobs(state,due);";
  if (sqlite3_exec(raw, ddl, nullptr, nullptr, nullptr) != SQLITE_OK)
    throw std::runtime_error(sqlite3_errmsg(raw));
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
              {collection, row.at("id"), row.dump()})
            .row();
      Query(raw, "INSERT INTO seeded VALUES(?)", {collection}).row();
    }
    Query(raw, "COMMIT").row();
  } catch (...) {
    sqlite3_exec(raw, "ROLLBACK", nullptr, nullptr, nullptr);
    throw;
  }
}
App::~App() {
  if (runner.joinable()) {
    runner.request_stop();
    wake.notify_all();
    runner.join();
  }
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
        "SELECT data FROM records WHERE collection=? ORDER BY id LIMIT 1001",
        {collection});
    Json r = Json::array();
    while (q.row()) {
      if (r.size() == 1000)
        throw std::runtime_error("Collection too large");
      r.push_back(Json::parse(q.text(0)));
    }
    return r;
  }
  auto id = a.at(1).get<std::string>();
  if (id.empty() || id.size() > 160)
    throw std::runtime_error("Invalid record id");
  if (op == "db.read") {
    Query q(raw, "SELECT data FROM records WHERE collection=? AND id=?",
            {collection, id});
    return q.row() ? Json::parse(q.text(0)) : Json(nullptr);
  }
  if (op == "db.save") {
    auto v = a.at(2).dump();
    if (v.size() > 1024 * 1024)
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
    Query q(raw, "SELECT state,attempt,result,error FROM jobs WHERE id=?",
            {name});
    if (!q.row())
      return nullptr;
    auto r = q.text(2);
    return {{"id", name},
            {"state", q.text(0)},
            {"attempt", sqlite3_column_int(q.s, 1)},
            {"result", r.empty() ? Json(nullptr) : Json::parse(r)},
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
  Query(raw,
        "INSERT INTO jobs(id,name,payload,dedupe,state,due) "
        "VALUES(?,?,?,nullif(?,''),'queued',unixepoch()+?) ON "
        "CONFLICT(name,dedupe) DO NOTHING",
        {id, name, payload, key, std::to_string(delay)})
      .row();
  if (!key.empty()) {
    Query q(raw, "SELECT id FROM jobs WHERE name=? AND dedupe=?", {name, key});
    if (q.row())
      id = q.text(0);
  }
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
                     Json::array({Json::parse(payload),
                                  {{"id", id}, {"attempt", attempt}}}))
                 .value.dump();
    if (r.size() > 65536)
      throw std::runtime_error("Job result too large");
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
           std::string(e.what()).substr(0, 240), id, token})
        .row();
  }
  return true;
}
void App::jobLoop(std::stop_token stop) {
  while (!stop.stop_requested()) {
    try {
      if (runNext())
        continue;
    } catch (const std::exception &e) {
      std::fprintf(stderr, "Job runner: %s\n", e.what());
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
                   const std::string *upload) {
  Reply reply;
  auto host = [&](const std::string &op, const Json &a) -> Json {
    if (op == "upload.save") {
      if (!upload || upload->size() < 12 || upload->size() > 2 * 1024 * 1024)
        throw RequestError(400, "Expected an image");
      std::string ext;
      if (upload->starts_with("\x89PNG\r\n\x1a\n"))
        ext = ".png";
      else if (upload->starts_with("\xff\xd8\xff"))
        ext = ".jpeg";
      else if (upload->starts_with("RIFF") && upload->substr(8, 4) == "WEBP")
        ext = ".webp";
      else
        throw RequestError(400, "Expected PNG, JPEG or WebP");
      auto path = "uploads/" + uuid() + ext;
      return integration(*this, "file.write", Json::array({path, *upload}));
    }
    if (op == "http.file") {
      auto file = storagePath(a.at(0));
      if (!fs::is_regular_file(file))
        throw RequestError(404, "File not found");
      reply.bytes = readText(file, 9 * 1024 * 1024);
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
      return Json::parse(a.at(0).get<std::string>());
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
    return integration(*this, op, a);
  };
  reply.value = invoke(program, target, args, host);
  return reply;
}
} // namespace wa
