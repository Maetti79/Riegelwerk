#include "shop_locale.hpp"
#include "currency.hpp"
#include <algorithm>
#include <charconv>

namespace rgl::shopLocale {
namespace {
std::string_view trim(std::string_view value) {
  const auto left = value.find_first_not_of(" \t");
  if (left == value.npos) return {};
  return value.substr(left,value.find_last_not_of(" \t") + 1 - left);
}
std::string_view take(std::string_view &list, char separator) {
  const auto end = list.find(separator);
  const auto first = list.substr(0,end);
  list = end == list.npos ? std::string_view() : list.substr(end+1);
  return trim(first);
}
} // namespace

bool supported(std::string_view language) {
  return std::find(languages.begin(),languages.end(),language) != languages.end();
}
std::string fromPath(std::string_view path) {
  if (!path.starts_with('/') || path.size()<3 || (path.size()>3 && path[3]!='/')) return {};
  const auto language = path.substr(1,2);
  return supported(language) ? std::string(language) : std::string();
}
std::string preferred(std::string_view cookies, std::string_view acceptLanguage) {
  std::string_view current, previous;
  bool allowed = false;
  while (!cookies.empty()) {
    const auto item = take(cookies,';');
    const auto eq = item.find('=');
    if (eq == item.npos) continue;
    const auto name = item.substr(0,eq), value = item.substr(eq+1);
    if (name == "rgl_preferences") allowed = value == "v1.allow";
    if (name == "rgl_lang" && supported(value)) current = value;
    if (name == "wa_lang" && supported(value)) previous = value;
  }
  if (allowed && !current.empty()) return std::string(current);
  if (allowed && !previous.empty()) return std::string(previous);

  float best = 0;
  std::string selected = "de";
  while (!acceptLanguage.empty()) {
    auto entry = take(acceptLanguage,',');
    auto tag = take(entry,';');
    tag = tag.substr(0,tag.find('-'));
    std::string language(tag);
    for (auto &ch : language) if (ch>='A' && ch<='Z') ch += 'a'-'A';
    if (!supported(language)) continue;
    float weight = 1;
    entry=trim(entry);
    if (!entry.empty()) {
      auto name=take(entry,'=');
      if ((name!="q" && name!="Q") || entry.empty()) continue;
      entry=trim(entry);
      const auto [end,error] = std::from_chars(entry.data(),entry.data()+entry.size(),weight,std::chars_format::fixed);
      if (error != std::errc{} || end != entry.data()+entry.size() || weight>1) continue;
    }
    if (weight>best) { best=weight; selected=std::move(language); }
  }
  return selected;
}
std::string anyText(const Json &translations, const std::string &language) {
  auto found = text(translations, language);
  if (!found.empty() || !translations.is_object()) return found;
  for (const auto &[key, value] : translations.items())
    if (value.is_string() && !value.get_ref<const std::string &>().empty()) return value.get<std::string>();
  return {};
}
std::string text(const Json &translations, const std::string &language,const std::string &fallback) {
  const auto translated = [&](const std::string &key) -> const std::string * {
    const auto it = translations.find(key);
    return it != translations.end() && it->is_string() && !it->get_ref<const std::string &>().empty()
      ? &it->get_ref<const std::string &>() : nullptr;
  };
  if (auto value = translated(language)) return *value;
  if (auto value = translated("en")) return *value;
  if (auto value = translated("de")) return *value;
  return fallback;
}
const Json *category(const Json &categories, const std::string &id) {
  const auto item = std::find_if(categories.begin(),categories.end(),[&](const Json &entry){
    return entry.is_object() && entry.value("id","") == id;
  });
  return item == categories.end() ? nullptr : &*item;
}
std::optional<int64_t> price(const Json &product, const std::string &currency) {
  return currency::price(product,currency);
}
std::string money(int64_t cents, const std::string &currency, const std::string &language) {
  // Match the currency formats used by Intl.NumberFormat in the storefront.
  struct Format { std::string group, decimal, usd; size_t minimum; };
  static const std::map<std::string,Format> formats{
    {"de",{".",",","$",4}}, {"en",{",",".","US$",4}}, {"fr",{" ",",","$US",4}},
    {"it",{".",",","USD",5}}, {"es",{".",",","US$",5}}
  };
  const auto &style=formats.at(language);
  auto whole=std::to_string(cents/100);
  if (whole.size()>=style.minimum) {
    for (size_t pos=whole.size(); pos>3; pos-=3) whole.insert(pos-3,style.group);
  }
  std::string result=whole+style.decimal+std::to_string(100+cents%100).substr(1);
  const auto symbol=currency=="USD" ? style.usd : currency::symbol(currency,language);
  return language=="en" ? symbol+result : result+" "+symbol;
}
std::string territory(const std::string &language) {
  if (language=="en") return "en_GB";
  if (language=="fr") return "fr_FR";
  if (language=="it") return "it_IT";
  if (language=="es") return "es_ES";
  return "de_DE";
}
} // namespace rgl::shopLocale
