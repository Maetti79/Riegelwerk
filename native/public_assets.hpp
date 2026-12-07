#pragma once
#include <filesystem>
#include <map>
#include <optional>
#include <string>

namespace rgl {
struct Reply;
struct MediaRequest;

// A release snapshot of explicitly public bytes, built before serving requests.
class PublicAssets {
  struct Representation {
    std::string bytes, etag;
  };
  struct Asset {
    Representation identity;
    std::optional<Representation> gzip, brotli;
  };
  std::map<std::string, Asset> assets;
  std::size_t used = 0;
  bool insert(const std::string &url, std::string bytes, bool text);

public:
  void warm(const std::map<std::string, std::filesystem::path> &files);
  std::string addJson(std::string bytes);
  bool contains(const std::string &url) const { return assets.contains(url); }
  Reply serve(const std::string &url, const MediaRequest &media,
              const std::string &acceptEncoding, const std::string &ifNoneMatch,
              const std::string &ifRange) const;
};
} // namespace rgl
