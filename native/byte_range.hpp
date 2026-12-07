#pragma once
#include <cstddef>
#include <map>
#include <string>
#include <string_view>

namespace rgl {
struct MediaRequest {
  std::string range;
  bool head = false;
};
struct ByteRange {
  size_t total, offset, length;
  int status;
  static ByteRange select(size_t total, std::string_view header);
  void headers(std::map<std::string, std::string> &out) const;
};
} // namespace rgl
