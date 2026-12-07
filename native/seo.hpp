#pragma once
#include "language.hpp"
#include <cstddef>
#include <string>
#include <string_view>

namespace rgl::seo {
struct Config {
  std::string origin;
  bool index = false, offers = false;
};
Config config(std::string origin = {}, std::string_view index = {}, std::string_view offers = {});
std::string head(const Json &page, const Json &routes, const Json &messages,
                 const Config &, int status = 200, std::string_view nonce = {});
std::string productIntro(const Json &product, const std::string &lang, const Json &routes,
                         const Json &messages, const std::string &assetPrefix);
std::string robots(const Config &);
std::string sitemap(const Json &routes, const Json &products, const Config &, size_t part = 0);
} // namespace rgl::seo
