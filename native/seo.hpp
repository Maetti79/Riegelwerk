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
std::string pathFor(const Json &routes, std::string_view name, const std::string &language, const std::string &id = {});
std::string head(const Json &page, const Json &routes, const Json &messages,
                 const Config &, int status = 200, std::string_view nonce = {});
std::string productIntro(const Json &product, const std::string &lang, const Json &routes,
                         const Json &messages, const Json &state, const std::string &assetPrefix);
std::string robots(const Config &);
std::string sitemap(const Json &routes, const Json &products, const Json &categories, const Config &, size_t part = 0, const Json &pages = Json::array());
} // namespace rgl::seo
