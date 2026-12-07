#pragma once
#include <filesystem>
#include <sqlite3.h>
#include <stdexcept>
#include <string>
#include <vector>

namespace rgl {
void throttle(sqlite3 *, const std::string &, int);
class Connection {
public:
  sqlite3 *db = nullptr;
  explicit Connection(const std::filesystem::path &file) {
    if (sqlite3_open_v2(file.c_str(), &db,
                        SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE,
                        nullptr) != SQLITE_OK) {
      sqlite3_close(db);
      throw std::runtime_error("Cannot open SQLite database");
    }
    sqlite3_busy_timeout(db, 5000);
  }
  Connection(const Connection &) = delete;
  ~Connection() { sqlite3_close(db); }
  void exec(const char *sql) {
    if (sqlite3_exec(db, sql, nullptr, nullptr, nullptr) != SQLITE_OK)
      throw std::runtime_error(sqlite3_errmsg(db));
  }
};
class Transaction {
  Connection &conn;
  bool active = true;

public:
  explicit Transaction(Connection &c, bool write = true) : conn(c) {
    c.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
  }
  ~Transaction() {
    if (active)
      sqlite3_exec(conn.db, "ROLLBACK", nullptr, nullptr, nullptr);
  }
  void commit() {
    conn.exec("COMMIT");
    active = false;
  }
};
class Query {
public:
  sqlite3_stmt *s = nullptr;
  Query(sqlite3 *db, const char *q,
        const std::vector<std::string> &values = {}) {
    if (sqlite3_prepare_v2(db, q, -1, &s, nullptr) != SQLITE_OK)
      throw std::runtime_error(sqlite3_errmsg(db));
    for (size_t i = 0; i < values.size(); ++i)
      if (sqlite3_bind_text(s, i + 1, values[i].data(), values[i].size(),
                            SQLITE_TRANSIENT) != SQLITE_OK) {
        sqlite3_finalize(s);
        throw std::runtime_error("Unable to bind SQL value");
      }
  }
  Query(const Query &) = delete;
  ~Query() { sqlite3_finalize(s); }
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
