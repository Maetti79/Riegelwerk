#include "inventory.hpp"
#include "app.hpp"
#include "vault.hpp"

namespace rgl::inventory {
namespace {
// Stock is shown in cached catalog pages; a new revision invalidates them.
void touch(sqlite3 *db) {
  Query(db, "INSERT INTO records VALUES('settings','revision',json_quote(lower(hex(randomblob(16))))) "
            "ON CONFLICT(collection,id) DO UPDATE SET data=excluded.data").row();
}
} // namespace
void initialize(Connection &c) {
  c.exec("CREATE TABLE IF NOT EXISTS stock_holds(purchase TEXT NOT NULL,product TEXT NOT NULL,"
         "qty INTEGER NOT NULL CHECK(qty>0),state TEXT NOT NULL,PRIMARY KEY(purchase,product));"
         "CREATE TABLE IF NOT EXISTS digital_files(id TEXT PRIMARY KEY,name TEXT NOT NULL,"
         "size INTEGER NOT NULL DEFAULT 0,state TEXT NOT NULL,created INTEGER NOT NULL,"
         "next INTEGER NOT NULL DEFAULT 0);"
         "CREATE TABLE IF NOT EXISTS digital_chunks(file TEXT NOT NULL,seq INTEGER NOT NULL,"
         "body TEXT NOT NULL,PRIMARY KEY(file,seq));"
         "CREATE TRIGGER IF NOT EXISTS digital_cleanup AFTER DELETE ON digital_files BEGIN "
         "DELETE FROM digital_chunks WHERE file=OLD.id; END;"
         "CREATE TABLE IF NOT EXISTS download_grants(id TEXT PRIMARY KEY,purchase TEXT NOT NULL,"
         "owner TEXT NOT NULL,product TEXT NOT NULL,file TEXT NOT NULL,name TEXT NOT NULL,"
         "active INTEGER NOT NULL DEFAULT 0,expires INTEGER,remaining INTEGER NOT NULL DEFAULT 0,"
         "UNIQUE(purchase,product));"
         "CREATE INDEX IF NOT EXISTS download_owner ON download_grants(owner,active);");
}

bool reserve(sqlite3 *db, const std::string &purchase, const Json &lines) {
  bool changed = false;
  for (const auto &line : lines) {
    const auto id = line.at("id").get<std::string>();
    const auto qty = std::to_string(line.at("qty").get<int>());
    Query limited(db, "SELECT json_extract(data,'$.stock'),json_extract(data,'$.type'),"
                      "json_extract(data,'$.download'),json_extract(data,'$.name') FROM records "
                      "WHERE collection='products' AND id=?", {id});
    if (!limited.row()) throw RequestError(409, "unavailable");
    const bool counted = sqlite3_column_type(limited.s, 0) == SQLITE_INTEGER;
    const bool digital = limited.text(1) == "digital";
    const auto file = limited.text(2), name = limited.text(3);
    limited.release();
    if (counted) {
      Query(db, "UPDATE records SET data=json_set(data,'$.stock',json_extract(data,'$.stock')-CAST(? AS INTEGER)) "
                "WHERE collection='products' AND id=? AND json_extract(data,'$.stock')>=CAST(? AS INTEGER)",
            {qty, id, qty}).row();
      if (sqlite3_changes(db) != 1) throw RequestError(409, "outOfStock");
      Query(db, "INSERT INTO stock_holds VALUES(?,?,?,'reserved')", {purchase, id, qty}).row();
      changed = true;
    }
    if (digital) {
      if (file.empty()) throw RequestError(409, "unavailable");
      Query(db, "INSERT OR IGNORE INTO download_grants(id,purchase,owner,product,file,name) "
                "SELECT ?,id,owner,?,?,? FROM purchases WHERE id=?",
            {randomHex(16), id, file, name, purchase}).row();
    }
  }
  return changed;
}

void release(sqlite3 *db, const std::string &purchase) {
  Query held(db, "SELECT product,qty FROM stock_holds WHERE purchase=? AND state='reserved'", {purchase});
  std::vector<std::pair<std::string, std::string>> rows;
  while (held.row()) rows.emplace_back(held.text(0), held.text(1));
  held.release();
  for (const auto &[product, qty] : rows)
    Query(db, "UPDATE records SET data=json_set(data,'$.stock',json_extract(data,'$.stock')+CAST(? AS INTEGER)) "
              "WHERE collection='products' AND id=? AND json_type(data,'$.stock')='integer'",
          {qty, product}).row();
  Query(db, "UPDATE stock_holds SET state='released' WHERE purchase=? AND state='reserved'", {purchase}).row();
  if (!rows.empty()) touch(db);
  Query(db, "DELETE FROM download_grants WHERE purchase=? AND active=0", {purchase}).row();
}

void settle(sqlite3 *db, const std::string &purchase, const Json &policy) {
  Query(db, "UPDATE stock_holds SET state='sold' WHERE purchase=? AND state='reserved'", {purchase}).row();
  Query(db, "UPDATE download_grants SET active=1,expires=unixepoch()+86400*CAST(? AS INTEGER),"
            "remaining=CAST(? AS INTEGER) WHERE purchase=? AND active=0",
        {std::to_string(policy.value("days", 7)), std::to_string(policy.value("limit", 5)), purchase}).row();
}

bool restock(sqlite3 *db, const std::string &purchase) {
  Query held(db, "SELECT product,qty FROM stock_holds WHERE purchase=? AND state IN ('reserved','sold')", {purchase});
  std::vector<std::pair<std::string, std::string>> rows;
  while (held.row()) rows.emplace_back(held.text(0), held.text(1));
  held.release();
  for (const auto &[product, qty] : rows)
    Query(db, "UPDATE records SET data=json_set(data,'$.stock',json_extract(data,'$.stock')+CAST(? AS INTEGER)) "
              "WHERE collection='products' AND id=? AND json_type(data,'$.stock')='integer'",
          {qty, product}).row();
  Query(db, "UPDATE stock_holds SET state='returned' WHERE purchase=? AND state IN ('reserved','sold')", {purchase}).row();
  if (!rows.empty()) touch(db);
  return !rows.empty();
}

void revoke(sqlite3 *db, const std::string &purchase) {
  Query(db, "UPDATE download_grants SET active=0,remaining=0 WHERE purchase=?", {purchase}).row();
}

Json downloads(sqlite3 *db, const std::string &owner) {
  Json out = Json::array();
  Query q(db, "SELECT g.id,g.purchase,g.product,g.name,g.expires,g.remaining,f.size FROM download_grants g "
              "JOIN digital_files f ON f.id=g.file WHERE g.owner=? AND g.active=1 ORDER BY g.rowid DESC LIMIT 200",
          {owner});
  while (q.row())
    out.push_back({{"id", q.text(0)}, {"order", q.text(1)}, {"product", q.text(2)}, {"name", q.text(3)},
                   {"expires", sqlite3_column_int64(q.s, 4)}, {"remaining", sqlite3_column_int(q.s, 5)},
                   {"size", sqlite3_column_int64(q.s, 6)}, {"url", "/api/downloads/" + q.text(0)}});
  return out;
}
} // namespace rgl::inventory
