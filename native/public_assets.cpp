#include "app.hpp"
#include <algorithm>
#include <brotli/encode.h>
#include <openssl/sha.h>
#include <zlib.h>

namespace rgl {
namespace {
constexpr std::size_t budget = 16 * 1024 * 1024, fileLimit = 1024 * 1024;

std::string digest(const std::string &s) {
  unsigned char hash[SHA256_DIGEST_LENGTH];
  SHA256(reinterpret_cast<const unsigned char *>(s.data()), s.size(), hash);
  constexpr char hex[] = "0123456789abcdef";
  std::string out;
  out.reserve(sizeof(hash) * 2);
  for (auto byte : hash) {
    out += hex[byte >> 4];
    out += hex[byte & 15];
  }
  return out;
}

std::string gzip(const std::string &src) {
  z_stream stream{};
  if (deflateInit2(&stream, 6, Z_DEFLATED, MAX_WBITS + 16, 8, Z_DEFAULT_STRATEGY) != Z_OK)
    throw std::runtime_error("Cannot initialize gzip");
  struct End { z_stream *s; ~End() { deflateEnd(s); } } end{&stream};
  std::string out(deflateBound(&stream, src.size()), '\0');
  stream.next_in = reinterpret_cast<Bytef *>(const_cast<char *>(src.data()));
  stream.avail_in = src.size();
  stream.next_out = reinterpret_cast<Bytef *>(out.data());
  stream.avail_out = out.size();
  if (deflate(&stream, Z_FINISH) != Z_STREAM_END) throw std::runtime_error("Cannot encode gzip");
  out.resize(stream.total_out);
  return out;
}

std::string brotli(const std::string &src) {
  size_t size = BrotliEncoderMaxCompressedSize(src.size());
  std::string out(size, '\0');
  if (!BrotliEncoderCompress(5, BROTLI_DEFAULT_WINDOW, BROTLI_MODE_TEXT, src.size(),
                             reinterpret_cast<const uint8_t *>(src.data()), &size,
                             reinterpret_cast<uint8_t *>(out.data())))
    throw std::runtime_error("Cannot encode Brotli");
  out.resize(size);
  return out;
}

std::string_view trim(std::string_view s) {
  auto first = s.find_first_not_of(" \t");
  if (first == s.npos) return {};
  return s.substr(first, s.find_last_not_of(" \t") + 1 - first);
}

// RFC 9110 qvalues range from 0 to 1 with up to three decimal places.
int quality(std::string_view q) {
  if (q.empty() || (q[0] != '0' && q[0] != '1')) return 0;
  if (q.size() > 1 && (q[1] != '.' || q.size() > 5)) return 0;
  int result = (q[0] - '0') * 1000, place = 100;
  for (char c : q.substr(std::min<size_t>(2, q.size()))) {
    if (c < '0' || c > '9' || (q[0] == '1' && c != '0')) return 0;
    result += (c - '0') * place;
    place /= 10;
  }
  return result;
}

struct Preferences {
  int br = -1, gz = -1, identity = -1, wildcard = -1;
  explicit Preferences(std::string header) {
    for (auto &c : header) if (c >= 'A' && c <= 'Z') c += 'a' - 'A';
    std::string_view rest(header);
    while (!rest.empty()) {
      auto comma = rest.find(',');
      auto item = trim(rest.substr(0, comma));
      auto semi = item.find(';');
      auto name = trim(item.substr(0, semi));
      int q = 1000;
      if (semi != item.npos) {
        auto param = trim(item.substr(semi + 1));
        q = param.starts_with("q=") ? quality(param.substr(2)) : 0;
      }
      if (name == "br") br = q;
      else if (name == "gzip") gz = q;
      else if (name == "identity") identity = q;
      else if (name == "*") wildcard = q;
      if (comma == rest.npos) break;
      rest.remove_prefix(comma + 1);
    }
    if (br < 0) br = std::max(wildcard, 0);
    if (gz < 0) gz = std::max(wildcard, 0);
    if (identity < 0) identity = wildcard == 0 ? 0 : 1;
  }
};

bool matches(std::string_view list, std::string_view etag) {
  list = trim(list);
  if (list == "*") return true;
  while (!list.empty()) {
    if (list.front() == ',') { list = trim(list.substr(1)); continue; }
    if (list.starts_with("W/")) list.remove_prefix(2);
    if (!list.starts_with('"')) return false;
    auto end = list.find('"', 1);
    if (end == list.npos) return false;
    auto tag = list.substr(0, end + 1);
    list = trim(list.substr(end + 1));
    if (!list.empty() && list.front() != ',') return false;
    if (tag == etag) return true;
  }
  return false;
}
} // namespace

bool PublicAssets::insert(const std::string &url, std::string bytes, bool text) {
  if (bytes.size() > budget - used) return false;
  auto make = [](std::string value) {
    auto etag = '"' + digest(value) + '"';
    return Representation{std::move(value), std::move(etag)};
  };
  Asset asset{make(std::move(bytes)), {}, {}};
  size_t cost = asset.identity.bytes.size();
  if (text && cost >= 256) {
    auto add = [&](auto &destination, std::string value) {
      if (value.size() < asset.identity.bytes.size() && value.size() <= budget - used - cost) {
        cost += value.size();
        destination = make(std::move(value));
      }
    };
    add(asset.brotli, brotli(asset.identity.bytes));
    add(asset.gzip, gzip(asset.identity.bytes));
  }
  if (!assets.emplace(url, std::move(asset)).second) throw std::runtime_error("Duplicate public URL");
  used += cost;
  return true;
}

void PublicAssets::warm(const std::map<std::string, fs::path> &files) {
  for (const auto &[url, file] : files) {
    if (used == budget) break;
    try {
      auto bytes = readPublicFile(file.parent_path(), file.filename(), std::min(fileLimit, budget - used));
      auto ext = file.extension();
      insert(url, std::move(bytes), ext == ".js" || ext == ".mjs" || ext == ".css" || ext == ".svg");
    } catch (const RequestError &e) {
      if (e.status != 404) throw;
      // Larger files keep the bounded range reader. Missing or unsafe files still fail there.
    }
  }
}

std::string PublicAssets::addJson(std::string bytes) {
  auto url = "/ui/context-" + digest(bytes) + ".json";
  if (bytes.size() > fileLimit || !insert(url, std::move(bytes), true))
    return {};
  return url;
}

Reply PublicAssets::serve(const std::string &url, const MediaRequest &media,
                          const std::string &acceptEncoding, const std::string &ifNoneMatch,
                          const std::string &ifRange) const {
  const Asset &asset = assets.at(url);
  const Preferences prefs(acceptEncoding);
  const Representation *rep = &asset.identity;
  std::string coding;
  int best = prefs.identity;
  auto choose = [&](const auto &candidate, int q, const char *name) {
    if (candidate && q > 0 && q >= best) { rep = &*candidate; best = q; coding = name; }
  };
  choose(asset.gzip, prefs.gz, "gzip");
  choose(asset.brotli, prefs.br, "br");
  if (best == 0) throw RequestError(406, "accept");
  Reply r;
  r.bytes.emplace();
  r.headers["ETag"] = rep->etag;
  r.headers["Vary"] = "Accept-Encoding";
  if (!coding.empty()) r.headers["Content-Encoding"] = coding;
  if (matches(ifNoneMatch, rep->etag)) {
    r.status = 304;
    return r;
  }
  auto range = ByteRange::select(rep->bytes.size(), ifRange.empty() || ifRange == rep->etag ? media.range : "");
  r.status = range.status;
  range.headers(r.headers);
  if (range.status == 416) r.headers.erase("Content-Encoding");
  if (!media.head && range.length) r.bytes->assign(rep->bytes, range.offset, range.length);
  return r;
}
} // namespace rgl
