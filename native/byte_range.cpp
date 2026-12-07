#include "byte_range.hpp"
#include <algorithm>
#include <limits>
#include <cctype>
#include <optional>

namespace rgl {
namespace {
std::optional<size_t> decimal(std::string_view s) {
  if (s.empty()) return std::nullopt;
  size_t n = 0;
  constexpr auto max = std::numeric_limits<size_t>::max();
  for (char c : s) {
    if (c < '0' || c > '9') return std::nullopt;
    auto digit = static_cast<size_t>(c - '0');
    n = n > (max - digit) / 10 ? max : n * 10 + digit;
  }
  return n;
}
} // namespace
ByteRange ByteRange::select(size_t total, std::string_view header) {
  ByteRange full{total, 0, total, 200}, unsatisfied{total, 0, 0, 416};
  auto unit = header.substr(0, 6);
  if (unit.size() != 6 || !std::equal(unit.begin(), unit.end(), "bytes=",
      [](char c, char wanted) { return std::tolower(static_cast<unsigned char>(c)) == wanted; }))
    return full;
  auto spec = header.substr(6);
  auto dash = spec.find('-');
  if (dash == spec.npos || spec.find(',') != spec.npos) return full;
  auto start = decimal(spec.substr(0, dash));
  auto end = decimal(spec.substr(dash + 1));
  if (dash == 0) {
    if (!end) return full;
    auto length = std::min(total, *end);
    return length ? ByteRange{total, total - length, length, 206} : unsatisfied;
  }
  if (!start || (!end && dash + 1 < spec.size()) || (end && *end < *start))
    return full;
  if (*start >= total) return unsatisfied;
  auto last = std::min(end.value_or(total - 1), total - 1);
  return {total, *start, last - *start + 1, 206};
}
void ByteRange::headers(std::map<std::string,std::string> &out) const {
  out["Accept-Ranges"] = "bytes";
  out["Content-Length"] = std::to_string(length);
  if (status == 206)
    out["Content-Range"] = "bytes " + std::to_string(offset) + "-" +
        std::to_string(offset + length - 1) + "/" + std::to_string(total);
  else if (status == 416)
    out["Content-Range"] = "bytes */" + std::to_string(total);
}
} // namespace rgl
