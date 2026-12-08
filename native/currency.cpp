#include "currency.hpp"
#include <algorithm>
#include <map>

namespace rgl::currency {
namespace {
struct Info { int minimum; const char *symbol; };
const std::map<std::string, Info> &table() {
  static const std::map<std::string, Info> info{
      {"EUR", {50, "€"}},   {"USD", {50, "$"}},   {"GBP", {30, "£"}},
      {"CHF", {50, "CHF"}}, {"SEK", {300, "kr"}}, {"DKK", {250, "kr."}},
      {"NOK", {300, "kr"}}, {"PLN", {200, "zł"}}, {"CZK", {1500, "Kč"}}};
  return info;
}
} // namespace
const std::vector<std::string> &supported() {
  static const std::vector<std::string> list{"EUR", "USD", "GBP", "CHF", "SEK",
                                             "DKK", "NOK", "PLN", "CZK"};
  return list;
}
bool known(const std::string &iso) { return table().contains(iso); }
int minimum(const std::string &iso) { return table().at(iso).minimum; }
std::string path(const std::string &iso) {
  if (iso == "EUR") return "$.price";
  if (iso == "USD") return "$.usdPrice";
  return "$.prices." + iso;
}
std::optional<int64_t> price(const Json &product, const std::string &iso) {
  if (!known(iso) || !product.is_object()) return {};
  const Json *value = nullptr;
  if (iso == "EUR" || iso == "USD") {
    auto it = product.find(iso == "EUR" ? "price" : "usdPrice");
    if (it != product.end()) value = &*it;
  } else if (auto prices = product.find("prices");
             prices != product.end() && prices->is_object()) {
    auto it = prices->find(iso);
    if (it != prices->end()) value = &*it;
  }
  if (!value || !value->is_number_integer() || *value <= 0) return {};
  return value->get<int64_t>();
}
std::string symbol(const std::string &iso, const std::string &language) {
  if (iso == "USD")
    return language == "en" || language == "es" ? "US$" : language == "fr" ? "$US"
           : language == "it"                     ? "USD"
                                                  : "$";
  return table().at(iso).symbol;
}
} // namespace rgl::currency
