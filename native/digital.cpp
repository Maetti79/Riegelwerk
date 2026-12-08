#include "storefront.hpp"
#include "inventory.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <regex>

// Files for digital products. The admin uploads a file in chunks of at most
// 32 KiB (the same transport as recordings, so it also works over MCP). Each
// chunk is stored encrypted with the key vault. Customers download through a
// grant that is bound to their account.
namespace rgl {
std::string decode64(const std::string &);
namespace {
// Base64 of 32 KiB fits the 64 KiB limit of an action request.
constexpr size_t chunkSize = 32 * 1024;
constexpr int64_t maxFileSize = 64LL * 1024 * 1024;
std::string domain(const std::string &id, int64_t seq) {
  return "digital/v1/" + id + "/" + std::to_string(seq);
}
bool fileId(const Json &v) {
  return v.is_string() && std::regex_match(v.get<std::string>(), std::regex("[a-f0-9]{32}"));
}
std::string fileName(const Json &v) {
  if (!v.is_string()) throw RequestError(400, "field.name");
  const auto &s = v.get_ref<const std::string &>();
  if (s.empty() || s.size() > 120 || s.find_first_of("/\\\"\r\n\t") != s.npos || s.front() == '.' ||
      std::any_of(s.begin(), s.end(), [](unsigned char c) { return c < 32 || c == 127; }))
    throw RequestError(400, "field.name");
  return s;
}
} // namespace

Json Storefront::digitalAction(const CustomerSession &me, const std::string &name, const Json &in) {
  Connection c(app.databaseFile);
  if (name == "downloads.list") {
    if (me.user.empty()) throw RequestError(401, "login");
    return inventory::downloads(c.db, me.owner);
  }
  if (!me.admin) throw RequestError(403, "adminOnly");
  if (name == "file.list") {
    Json rows = Json::array();
    Query q(c.db, "SELECT id,name,size,created FROM digital_files WHERE state='done' ORDER BY created DESC LIMIT 500");
    while (q.row())
      rows.push_back({{"id", q.text(0)}, {"name", q.text(1)}, {"size", sqlite3_column_int64(q.s, 2)},
                      {"created", sqlite3_column_int64(q.s, 3)}});
    return rows;
  }
  if (name == "file.start") {
    const auto file = fileName(in.value("name", Json()));
    const auto size = in.value("size", Json());
    if (!size.is_number_integer() || size < 1 || size > maxFileSize) throw RequestError(400, "field.size");
    Transaction tx(c);
    Query(c.db, "DELETE FROM digital_files WHERE state='open' AND created<unixepoch()-86400").row();
    const auto id = randomHex(16);
    Query(c.db, "INSERT INTO digital_files(id,name,size,state,created) VALUES(?,?,?,'open',unixepoch())",
          {id, file, std::to_string(size.get<int64_t>())}).row();
    tx.commit();
    return {{"id", id}, {"chunkSize", chunkSize}};
  }
  if (!fileId(in.value("id", Json()))) throw RequestError(400, "field.id");
  const auto id = in.at("id").get<std::string>();
  Transaction tx(c);
  Query file(c.db, "SELECT size,next,state FROM digital_files WHERE id=?", {id});
  if (!file.row()) throw RequestError(404, "missing");
  const auto size = sqlite3_column_int64(file.s, 0), next = sqlite3_column_int64(file.s, 1);
  const auto state = file.text(2);
  file.release();
  if (name == "file.append") {
    const auto seq = in.value("seq", Json());
    if (!seq.is_number_integer() || seq < 0 || !in.contains("data") || !in.at("data").is_string())
      throw RequestError(400, "form");
    if (seq.get<int64_t>() < next) return {{"next", next}}; // A retried chunk.
    if (state != "open" || seq.get<int64_t>() != next) throw RequestError(409, "chunkOrder");
    auto bytes = decode64(in.at("data").get<std::string>());
    if (bytes.empty() || bytes.size() > chunkSize || next * int64_t(chunkSize) + int64_t(bytes.size()) > size ||
        (bytes.size() < chunkSize && next * int64_t(chunkSize) + int64_t(bytes.size()) != size))
      throw RequestError(400, "field.data");
    Query(c.db, "INSERT INTO digital_chunks VALUES(?,?,?)",
          {id, std::to_string(next), app.vault->seal(domain(id, next), in.at("data")).dump()}).row();
    Query(c.db, "UPDATE digital_files SET next=next+1 WHERE id=?", {id}).row();
    tx.commit();
    return {{"next", next + 1}};
  }
  if (name == "file.finish") {
    if (state == "done") return {{"id", id}, {"size", size}};
    if (next != (size + int64_t(chunkSize) - 1) / int64_t(chunkSize)) throw RequestError(409, "incomplete");
    Query(c.db, "UPDATE digital_files SET state='done' WHERE id=?", {id}).row();
    tx.commit();
    return {{"id", id}, {"size", size}};
  }
  throw RequestError(404, "missing");
}

Reply Storefront::downloadFile(const CustomerSession &me, const std::string &grant, const MediaRequest &request) {
  if (me.user.empty()) throw RequestError(401, "login");
  if (!std::regex_match(grant, std::regex("[a-f0-9]{32}"))) throw RequestError(404, "missing");
  Connection c(app.databaseFile);
  Transaction tx(c);
  Query q(c.db, "SELECT g.file,g.name,f.size FROM download_grants g JOIN digital_files f ON f.id=g.file "
                "WHERE g.id=? AND g.owner=? AND g.active=1 AND g.expires>unixepoch() AND g.remaining>0 "
                "AND f.state='done'", {grant, me.owner});
  if (!q.row()) throw RequestError(404, "missing");
  const auto file = q.text(0), name = q.text(1);
  const auto size = sqlite3_column_int64(q.s, 2);
  q.release();
  Reply r;
  const auto range = ByteRange::select(size, request.range);
  r.status = range.status;
  range.headers(r.headers);
  // A download counts once; resuming with a later byte range is free.
  if (!request.head && range.offset == 0)
    Query(c.db, "UPDATE download_grants SET remaining=remaining-1 WHERE id=?", {grant}).row();
  auto &out = r.bytes.emplace();
  if (!request.head && range.length) {
    const auto end = range.offset + range.length;
    Query chunks(c.db, "SELECT seq,body FROM digital_chunks WHERE file=? AND seq BETWEEN ? AND ? ORDER BY seq",
                 {file, std::to_string(range.offset / chunkSize), std::to_string((end - 1) / chunkSize)});
    out.reserve(range.length);
    while (chunks.row()) {
      const auto seq = sqlite3_column_int64(chunks.s, 0);
      auto bytes = decode64(app.vault->open(domain(file, seq), Json::parse(chunks.text(1))).get<std::string>());
      const size_t first = size_t(seq) * chunkSize;
      const auto from = std::max(first, range.offset);
      out.append(bytes, from - first, std::min(end, first + bytes.size()) - from);
    }
  }
  tx.commit();
  std::string ascii;
  for (unsigned char ch : name) ascii += (ch >= 32 && ch < 127 && ch != '"' && ch != '\\') ? char(ch) : '_';
  r.headers["Content-Type"] = "application/octet-stream";
  r.headers["Content-Disposition"] = "attachment; filename=\"" + ascii + "\"";
  r.headers["Cache-Control"] = "private, no-store";
  return r;
}
} // namespace rgl
