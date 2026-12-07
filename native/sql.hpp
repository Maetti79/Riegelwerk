#pragma once
#include <filesystem>
#include <mutex>
#include <sqlite3.h>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <vector>

namespace rgl {
void throttle(sqlite3 *, const std::string &, int);
// Each worker thread keeps a few open connections per database file and the
// prepared statements of each connection. Opening SQLite, reading its schema
// and compiling SQL took about half the CPU time of a typical request.
namespace detail {
struct Cached {
  sqlite3_stmt *stmt = nullptr;
  bool busy = false;
};
struct Handle {
  std::string file;
  sqlite3 *db = nullptr;
  std::unordered_map<std::string, Cached> statements;
};
struct Pool {
  std::vector<Handle *> idle;
  std::unordered_map<sqlite3 *, Handle *> owned;
  ~Pool() {
    for (auto &[db, handle] : owned) {
      for (auto &[sql, cached] : handle->statements)
        sqlite3_finalize(cached.stmt);
      sqlite3_close(db);
      delete handle;
    }
  }
};
inline Pool &pool() {
  thread_local Pool p;
  return p;
}
inline void discard(Handle *h) {
  auto &p = pool();
  for (auto &[sql, cached] : h->statements)
    sqlite3_finalize(cached.stmt);
  p.owned.erase(h->db);
  sqlite3_close(h->db);
  delete h;
}
} // namespace detail
class Connection {
  detail::Handle *handle = nullptr;

public:
  sqlite3 *db = nullptr;
  explicit Connection(const std::filesystem::path &file) {
    auto &p = detail::pool();
    const auto name = file.string();
    for (auto it = p.idle.begin(); it != p.idle.end(); ++it)
      if ((*it)->file == name) {
        handle = *it;
        p.idle.erase(it);
        db = handle->db;
        return;
      }
    if (sqlite3_open_v2(file.c_str(), &db,
                        SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE,
                        nullptr) != SQLITE_OK) {
      sqlite3_close(db);
      throw std::runtime_error("Cannot open SQLite database");
    }
    sqlite3_busy_timeout(db, 5000);
    // Read pages through a shared memory map instead of a pread() copy per
    // page into each connection's private cache.
    sqlite3_exec(db, "PRAGMA mmap_size=268435456", nullptr, nullptr, nullptr);
    handle = new detail::Handle{name, db, {}};
    p.owned.emplace(db, handle);
  }
  Connection(const Connection &) = delete;
  ~Connection() {
    // A connection returns to the pool only in a clean state: no open
    // transaction and no statement still stepping.
    if (!sqlite3_get_autocommit(db))
      sqlite3_exec(db, "ROLLBACK", nullptr, nullptr, nullptr);
    bool clean = sqlite3_get_autocommit(db);
    for (auto *s = sqlite3_next_stmt(db, nullptr); s && clean;
         s = sqlite3_next_stmt(db, s))
      clean = !sqlite3_stmt_busy(s);
    auto &p = detail::pool();
    if (!clean || p.idle.size() >= 8)
      detail::discard(handle);
    else
      p.idle.push_back(handle);
  }
  void exec(const char *sql) {
    if (sqlite3_exec(db, sql, nullptr, nullptr, nullptr) != SQLITE_OK)
      throw std::runtime_error(sqlite3_errmsg(db));
  }
};
// Writers queue on a process-wide lock instead of SQLite's busy handler,
// which polls with sleeps of up to 100 ms and made p99 latency spike under
// concurrent checkouts. Other processes are still handled by busy_timeout.
inline std::recursive_mutex &writeLock() {
  static std::recursive_mutex lock;
  return lock;
}
class Transaction {
  Connection &conn;
  bool active = true;
  std::unique_lock<std::recursive_mutex> writer;

public:
  explicit Transaction(Connection &c, bool write = true) : conn(c) {
    if (write)
      writer = std::unique_lock(writeLock());
    c.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
  }
  ~Transaction() {
    if (active)
      sqlite3_exec(conn.db, "ROLLBACK", nullptr, nullptr, nullptr);
  }
  void commit() {
    conn.exec("COMMIT");
    active = false;
    if (writer.owns_lock())
      writer.unlock();
  }
};
class Query {
  detail::Cached *cached = nullptr;

public:
  sqlite3_stmt *s = nullptr;
  Query(sqlite3 *db, const char *q,
        const std::vector<std::string> &values = {}) {
    auto &p = detail::pool();
    auto owner = p.owned.find(db);
    if (owner != p.owned.end()) {
      auto &statements = owner->second->statements;
      auto found = statements.find(q);
      if (found != statements.end() && !found->second.busy) {
        cached = &found->second;
      } else if (found == statements.end() && statements.size() < 512) {
        sqlite3_stmt *fresh = nullptr;
        if (sqlite3_prepare_v3(db, q, -1, SQLITE_PREPARE_PERSISTENT, &fresh,
                               nullptr) != SQLITE_OK)
          throw std::runtime_error(sqlite3_errmsg(db));
        cached = &statements.emplace(q, detail::Cached{fresh, false})
                      .first->second;
      }
    }
    if (cached) {
      cached->busy = true;
      s = cached->stmt;
    } else if (sqlite3_prepare_v2(db, q, -1, &s, nullptr) != SQLITE_OK)
      throw std::runtime_error(sqlite3_errmsg(db));
    for (size_t i = 0; i < values.size(); ++i)
      if (sqlite3_bind_text(s, i + 1, values[i].data(), values[i].size(),
                            SQLITE_TRANSIENT) != SQLITE_OK) {
        release();
        throw std::runtime_error("Unable to bind SQL value");
      }
  }
  Query(const Query &) = delete;
  ~Query() { release(); }
  void release() {
    if (!s)
      return;
    if (cached) {
      sqlite3_reset(s);
      sqlite3_clear_bindings(s);
      cached->busy = false;
    } else
      sqlite3_finalize(s);
    s = nullptr;
  }
  bool row() {
    int rc = sqlite3_step(s);
    if (rc != SQLITE_DONE && rc != SQLITE_ROW)
      throw std::runtime_error(sqlite3_errmsg(sqlite3_db_handle(s)));
    return rc == SQLITE_ROW;
  }
  std::string text(int i) {
    auto v = sqlite3_column_text(s, i);
    return v ? reinterpret_cast<const char *>(v) : "";
  }
};
} // namespace rgl
