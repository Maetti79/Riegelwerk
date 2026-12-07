#include "formwerk.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <openssl/evp.h>
#include <regex>
#include <semaphore>
namespace wa {
namespace { constexpr size_t outputChunkSize = 48 * 1024; }
std::string decode64(const std::string &);
std::string base64(const std::string &bytes) {
  std::string out(4 * ((bytes.size() + 2) / 3) + 1, 0);
  auto n = EVP_EncodeBlock(
      reinterpret_cast<unsigned char *>(out.data()),
      reinterpret_cast<const unsigned char *>(bytes.data()), bytes.size());
  out.resize(n);
  return out;
}
void Formwerk::initRecordings() {
  Connection c(app.data / "wa.sqlite");
  c.exec("CREATE TABLE IF NOT EXISTS recordings(id TEXT PRIMARY KEY,owner TEXT "
         "NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,created INTEGER NOT "
         "NULL,bytes INTEGER NOT NULL DEFAULT 0,next INTEGER NOT NULL DEFAULT "
         "0);CREATE INDEX IF NOT EXISTS recordings_owner ON "
         "recordings(owner,created);CREATE TABLE IF NOT EXISTS "
         "recording_chunks(id TEXT NOT NULL,seq INTEGER NOT NULL,body TEXT NOT "
         "NULL,PRIMARY KEY(id,seq));CREATE TRIGGER IF NOT EXISTS "
         "recording_cleanup AFTER DELETE ON recordings BEGIN DELETE FROM "
         "recording_chunks WHERE id=OLD.id; END;");
}
namespace {
std::string domain(const std::string &id, int seq) {
  return "media/v1/" + id + "/" + std::to_string(seq);
}
} // namespace
Json Formwerk::recordingAction(const CustomerSession &me,
                               const std::string &name, const Json &in) {
  Connection c(app.data / "wa.sqlite");
  if (name == "recording.list") {
    Json rows = Json::array();
    Query q(c.db,
            "SELECT id,kind,state,created FROM recordings WHERE owner=? ORDER "
            "BY created DESC",
            {me.owner});
    while (q.row())
      rows.push_back({{"id", q.text(0)},
                      {"kind", q.text(1)},
                      {"state", q.text(2)},
                      {"created", sqlite3_column_int64(q.s, 3)}});
    return rows;
  }
  if (name == "recording.start") {
    auto kind = in.value("kind", "");
    if (kind != "video" && kind != "audio")
      throw RequestError(400, "form");
    Transaction tx(c);
    Query(c.db,
          "DELETE FROM recordings WHERE owner=? AND state='open' AND "
          "created<unixepoch()-3600",
          {me.owner})
        .row();
    Query q(c.db, "SELECT count(*) FROM recordings WHERE owner=?", {me.owner});
    q.row();
    if (sqlite3_column_int(q.s, 0) >= 8)
      throw RequestError(409, "recordingLimit");
    auto id = randomHex(16);
    Query(c.db,
          "INSERT INTO recordings(id,owner,kind,state,created) "
          "VALUES(?,?,?,'open',unixepoch())",
          {id, me.owner, kind})
        .row();
    tx.commit();
    return {{"id", id}};
  }
  if (!in.contains("id") || !in.at("id").is_string())
    throw RequestError(400, "form");
  std::string id = in.at("id");
  if (!std::regex_match(id, std::regex("[a-f0-9]{32}")))
    throw RequestError(404, "missing");
  if (name == "recording.delete") {
    Query(c.db, "DELETE FROM recordings WHERE owner=? AND id=?", {me.owner, id})
        .row();
    if (!sqlite3_changes(c.db))
      throw RequestError(404, "missing");
    return true;
  }
  if (name == "recording.append") {
    if (!in.contains("seq") || !in["seq"].is_number_integer() ||
        !in.contains("data") || !in["data"].is_string())
      throw RequestError(400, "form");
    int seq = in.at("seq");
    auto encoded = in.at("data").get<std::string>();
    if (encoded.size() > 48000)
      throw RequestError(413, "recordingLimit");
    auto bytes = decode64(encoded);
    Transaction tx(c);
    Query q(c.db,
            "SELECT next,bytes FROM recordings WHERE id=? AND owner=? AND "
            "state='open'",
            {id, me.owner});
    if (!q.row())
      throw RequestError(404, "missing");
    int next = sqlite3_column_int(q.s, 0);
    if (seq != next) {
      if (seq >= 0 && seq < next) {
        Query old(c.db,
                  "SELECT body FROM recording_chunks WHERE id=? AND seq=?",
                  {id, std::to_string(seq)});
        if (old.row() && app.vault->open(domain(id, seq),
                                         Json::parse(old.text(0))) == encoded)
          return {{"next", next}};
      }
      throw RequestError(409, "chunkOrder");
    }
    if (next >= 512 ||
        bytes.size() + sqlite3_column_int(q.s, 1) > 12 * 1024 * 1024)
      throw RequestError(413, "recordingLimit");
    Query(c.db, "INSERT INTO recording_chunks VALUES(?,?,?)",
          {id, std::to_string(seq),
           app.vault->seal(domain(id, seq), encoded).dump()})
        .row();
    Query(c.db, "UPDATE recordings SET next=next+1,bytes=bytes+? WHERE id=?",
          {std::to_string(bytes.size()), id})
        .row();
    tx.commit();
    return {{"next", seq + 1}};
  }
  static std::counting_semaphore<2> slots(2);
  if (!slots.try_acquire())
    throw RequestError(429, "busy");
  struct Release {
    std::counting_semaphore<2> &s;
    ~Release() { s.release(); }
  } release{slots};
  std::string raw, kind, state;
  int count;
  {
    Transaction tx(c, false);
    Query q(c.db,
            "SELECT kind,state,next FROM recordings WHERE id=? AND owner=?",
            {id, me.owner});
    if (!q.row())
      throw RequestError(404, "missing");
    kind = q.text(0);
    state = q.text(1);
    count = sqlite3_column_int(q.s, 2);
    if (state != "done") {
      Query b(c.db,
              "SELECT seq,body FROM recording_chunks WHERE id=? ORDER BY seq",
              {id});
      while (b.row())
        raw += decode64(app.vault
                            ->open(domain(id, sqlite3_column_int(b.s, 0)),
                                   Json::parse(b.text(1)))
                            .get<std::string>());
    }
    tx.commit();
  }
  auto path = "/api/recordings/" + id + (kind == "video" ? ".mp4" : ".mp3");
  if (state == "done")
    return {{"url", path}};
  if (!in.contains("count") || in["count"] != count || count == 0)
    throw RequestError(409, "chunkOrder");
  std::string output = transcodeRecording(raw, kind);
  Transaction tx(c);
  Query(c.db,
        "UPDATE recordings SET state='done',bytes=? WHERE id=? AND owner=? AND "
        "state='open' AND next=?",
        {std::to_string(output.size()), id, me.owner, std::to_string(count)})
      .row();
  if (!sqlite3_changes(c.db))
    throw RequestError(409, "chunkOrder");
  Query(c.db, "DELETE FROM recording_chunks WHERE id=?", {id}).row();
  for (size_t i = 0; i < output.size(); i += outputChunkSize) {
    int seq = i / (outputChunkSize);
    Query(c.db, "INSERT INTO recording_chunks VALUES(?,?,?)",
          {id, std::to_string(seq),
           app.vault->seal(domain(id, seq), base64(output.substr(i, outputChunkSize)))
               .dump()})
        .row();
  }
  tx.commit();
  return {{"url", path}};
}
Reply Formwerk::recordingFile(const CustomerSession &me,
                              const std::string &file, const MediaRequest &request) {
  if (me.user.empty())
    throw RequestError(401, "login");
  if (!std::regex_match(file, std::regex("[a-f0-9]{32}\\.(mp[34])")))
    throw RequestError(404, "missing");
  auto id = file.substr(0, 32);
  Connection c(app.data / "wa.sqlite");
  Transaction tx(c, false);
  Query q(c.db,
          "SELECT kind,bytes FROM recordings WHERE id=? AND owner=? AND state='done'",
          {id, me.owner});
  if (!q.row() || ((q.text(0) == "video") != file.ends_with(".mp4")))
    throw RequestError(404, "missing");
  Reply r;
  const auto range = ByteRange::select(sqlite3_column_int64(q.s, 1), request.range);
  r.status = range.status;
  range.headers(r.headers);
  auto &out = r.bytes.emplace();
  if (!request.head && range.length) {
    const auto end = range.offset + range.length;
    Query chunks(c.db, "SELECT seq,body FROM recording_chunks WHERE id=? "
                       "AND seq BETWEEN ? AND ? ORDER BY seq",
                 {id, std::to_string(range.offset / outputChunkSize), std::to_string((end - 1) / outputChunkSize)});
    out.reserve(range.length);
    while (chunks.row()) {
      auto seq = sqlite3_column_int(chunks.s, 0);
      auto bytes = decode64(app.vault->open(domain(id, seq), Json::parse(chunks.text(1))).get<std::string>());
      size_t first = static_cast<size_t>(seq) * outputChunkSize;
      auto from = std::max(first, range.offset);
      out.append(bytes, from - first, std::min(end, first + bytes.size()) - from);
    }
    if (out.size() != range.length) throw std::runtime_error("Incomplete recording");
  }
  tx.commit();
  r.headers["Content-Type"] =
      file.ends_with(".mp4") ? "video/mp4" : "audio/mpeg";
  r.headers["Content-Disposition"] = "attachment; filename=" + file;
  return r;
}
} // namespace wa
