#pragma once
#include "language.hpp"
#include <array>
#include <optional>
#include <string_view>

namespace rgl::shopLocale {
inline constexpr std::array<std::string_view,5> languages{"de","en","fr","it","es"};
bool supported(std::string_view language);
std::string fromPath(std::string_view path);
std::string preferred(std::string_view cookies, std::string_view acceptLanguage);
std::string text(const Json &translations, const std::string &language, const std::string &fallback = {});
// Like text, but falls back to any language that has a value (for merchant pages).
std::string anyText(const Json &translations, const std::string &language);
const Json *category(const Json &categories, const std::string &id);
std::optional<int64_t> price(const Json &product, const std::string &currency);
std::string money(int64_t cents, const std::string &currency, const std::string &language);
std::string territory(const std::string &language);
} // namespace rgl::shopLocale
