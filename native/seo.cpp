#include "seo.hpp"
#include <algorithm>
#include <array>
#include <regex>
#include <set>
#include <vector>

namespace rgl::seo {
namespace {
constexpr std::array<std::string_view,5> sections{"home", "catalog", "categories", "faq", "developers"};
constexpr std::array<std::string_view,4> categories{"light", "table", "living", "desk"};
bool isCategory(const std::string &s) {
  return std::find(categories.begin(), categories.end(), s) != categories.end();
}
bool slug(const std::string &s) {
  auto alnum = [](char c) { return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9'); };
  return !s.empty() && s.size() <= 60 && alnum(s.front()) &&
      std::all_of(s.begin(), s.end(), [&](char c) { return alnum(c) || c == '-'; });
}
std::string imagePath(const std::string &s) {
  static const std::regex path(R"(^/(img/[a-z0-9-]+\.webp|media/[a-f0-9-]{32,36}\.(png|webp|jpeg))$)");
  return std::regex_match(s, path) ? s : "";
}
std::string esc(std::string_view s) {
  std::string out;
  for (char c : s) {
    switch (c) {
      case '&': out += "&amp;"; break;
      case '<': out += "&lt;"; break;
      case '>': out += "&gt;"; break;
      case '"': out += "&quot;"; break;
      case '\'': out += "&#39;"; break;
      default: out += c;
    }
  }
  return out;
}
std::string attr(std::string_view name, std::string_view value) {
  return " " + std::string(name) + "=\"" + esc(value) + "\"";
}
std::string scriptJson(const Json &value) {
  const auto json = value.dump();
  std::string out;
  out.reserve(json.size());
  for (size_t i = 0; i < json.size(); ++i) {
    char c = json[i];
    if (c == '<') out += "\\u003c";
    else if (c == '>') out += "\\u003e";
    else if (c == '&') out += "\\u0026";
    else if (i + 2 < json.size() && static_cast<unsigned char>(c) == 0xe2 &&
             static_cast<unsigned char>(json[i+1]) == 0x80 &&
             (static_cast<unsigned char>(json[i+2]) == 0xa8 || static_cast<unsigned char>(json[i+2]) == 0xa9)) {
      out += static_cast<unsigned char>(json[i+2]) == 0xa8 ? "\\u2028" : "\\u2029";
      i += 2;
    } else out += c;
  }
  return out;
}
std::string pathFor(const Json &routes, std::string_view name, const std::string &lang, const std::string &id = {}) {
  for (const auto &row : routes) {
    if (row.at("name") != name || !row.at("paths").contains(lang)) continue;
    auto part = row.at("paths").at(lang).get<std::string>();
    if (auto pos = part.find(":id"); pos != part.npos) {
      if (!slug(id)) return "";
      part.replace(pos, 3, id);
    }
    return "/" + lang + (part.empty() ? "" : "/" + part);
  }
  return "";
}
std::string tr(const Json &messages, const std::string &key, const std::string &lang) {
  auto it = messages.find(key);
  if (it == messages.end()) return key;
  return it->value(lang, it->value("de", key));
}
std::string price(int64_t cents) {
  return std::to_string(cents / 100) + (cents % 100 < 10 ? ".0" : ".") + std::to_string(cents % 100);
}
std::string xmlAlternate(std::string_view lang, const std::string &escapedUrl) {
  return "<xhtml:link rel=\"alternate\" hreflang=\"" + std::string(lang) + "\" href=\"" + escapedUrl + "\"/>";
}
} // namespace

Config config(std::string origin, std::string_view enabled, std::string_view offers) {
  std::transform(origin.begin(), origin.end(), origin.begin(), [](char c) {
    return static_cast<char>(c >= 'A' && c <= 'Z' ? c + ('a' - 'A') : c);
  });
  if (origin.ends_with('/')) origin.pop_back();
  static const std::regex pattern(R"(^(https?)://(\[::1\]|[a-z0-9.-]+)(:([0-9]{1,5}))?$)");
  static const std::regex label(R"(^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$)");
  std::smatch m;
  bool ok = origin.size() <= 270 && std::regex_match(origin, m, pattern);
  if (ok) {
    const auto host = m[2].str();
    const bool local = host == "[::1]" || host == "localhost" || host == "127.0.0.1";
    ok = m[1] == "https" || local;
    if (!local) {
      ok = ok && host.size() <= 253 && !host.ends_with('.');
      for (size_t p = 0; ok && p < host.size();) {
        auto end = host.find('.', p);
        ok = std::regex_match(host.substr(p, end == host.npos ? end : end-p), label);
        if (end == host.npos) break;
        p = end + 1;
      }
    }
    if (ok && m[4].matched) {
      auto port = std::stoi(m[4].str());
      ok = port >= 1 && port <= 65535;
    }
  }
  return {ok ? origin : "", ok && enabled == "true", offers == "true"};
}

std::string head(const Json &page, const Json &routes, const Json &messages,
                 const Config &cfg, int status, std::string_view nonce) {
  const auto &route = page.at("route"), &state = page.at("state");
  const auto lang = route.value("lang", "") == "en" ? std::string("en") : std::string("de");
  auto t = [&](const std::string &key) { return tr(messages, key, lang); };
  const auto brand = state.at("design").value("brand", "Riegelwerk");
  auto name = route.value("name", "missing");
  auto id = route.contains("params") ? route.at("params").value("id", "") : std::string{};
  const Json *product = nullptr;
  if (name == "product") {
    for (const auto &p : state.at("products"))
      if (p.at("id") == id && p.value("active", false)) { product = &p; break; }
  }
  if (status == 404 || status == 410 || (name == "product" && !product) || (name == "category" && !isCategory(id)))
    name = "missing";
  const auto &query = page.contains("query") ? page.at("query") : Json::object();
  const auto key = query.value("q", "");
  bool search = (name == "catalog" || name == "home" || name == "category") &&
                key.find_first_not_of(" \t\r\n") != key.npos;
  const auto filter = query.value("category", "");
  if (name == "catalog" && isCategory(filter)) { name = "category"; id = filter; }
  int pageNo = 1;
  if ((name == "catalog" || name == "category") && state.contains("listing") && state.at("listing").is_object())
    pageNo = std::max(1, state.at("listing").value("page", 1));
  const auto sort = query.value("sort", "");
  const bool alternateOrder = pageNo > 1 && (sort == "low" || sort == "high" || sort == "nameSort");
  bool eligible = status >= 200 && status < 300 && !search && !alternateOrder && (name == "product" || name == "category" ||
      std::find(sections.begin(), sections.end(), name) != sections.end());
  auto link = [&](std::string_view n, const std::string &l, const std::string &item = "") {
    if (cfg.origin.empty()) return std::string{};
    auto path = pathFor(routes, n, l, item);
    return path.empty() ? "" : cfg.origin + path;
  };
  auto caption = name == "product"
    ? product->at("name").get<std::string>() + " – " + product->at("kind").at(lang).get<std::string>()
    : name == "category" ? t(id) : t(name == "home" ? "heroSmall" : name);
  if (pageNo > 1) {
    auto number = t("seoPage");
    if (auto p = number.find("{page}"); p != number.npos) number.replace(p,6,std::to_string(pageNo));
    caption += " · " + number;
  }
  auto title = caption + " · " + brand;
  std::string out = "<title data-rgl-seo>" + esc(title) + "</title>";
  auto meta = [&](std::string_view name, std::string_view content) {
    out += "<meta data-rgl-seo" + attr("name", name) + attr("content", content) + ">";
  };
  auto property = [&](std::string_view name, std::string_view content) {
    out += "<meta data-rgl-seo" + attr("property", name) + attr("content", content) + ">";
  };
  meta("robots", cfg.index && eligible ? "index,follow" : "noindex,nofollow");
  if (!eligible) return out;
  static const std::map<std::string, std::string> descriptions = {{"home","heroText"}, {"catalog","seoCatalog"},
    {"categories","seoCategories"}, {"category","seoCategory"}, {"faq","seoFaq"}, {"developers","developerIntro"}};
  auto description = name == "product" ? product->at("description").at(lang).get<std::string>() : t(descriptions.at(name));
  if (name == "category") {
    if (auto p = description.find("{category}"); p != description.npos) description.replace(p, 10, t(id));
  }
  meta("description", description);
  auto canonical = [&](const std::string &l) {
    auto url = link(name,l,id);
    if (!url.empty() && pageNo > 1) url += "?page=" + std::to_string(pageNo);
    return url;
  };
  auto url = canonical(lang);
  auto image = name == "product" ? imagePath(product->value("image", "")) : "/img/hero.webp";
  auto media = image.empty() || cfg.origin.empty() ? "" : cfg.origin + image;
  auto imageAlt = name == "product" ? caption : t("heroPhotoAlt");
  if (!url.empty()) {
    out += "<link data-rgl-seo rel=\"canonical\"" + attr("href", url) + ">";
    for (const std::string l : {"de", "en", "x-default"})
      out += "<link data-rgl-seo rel=\"alternate\"" + attr("hreflang", l) +
             attr("href", canonical(l == "x-default" ? "de" : l)) + ">";
    property("og:url", url);
  }
  property("og:type", name == "product" ? "product" : "website");
  property("og:title", title);
  property("og:description", description);
  property("og:site_name", brand);
  property("og:locale", lang == "en" ? "en_GB" : "de_DE");
  property("og:locale:alternate", lang == "en" ? "de_DE" : "en_GB");
  meta("twitter:card", media.empty() ? "summary" : "summary_large_image");
  meta("twitter:title", title);
  meta("twitter:description", description);
  if (!media.empty()) {
    property("og:image", media);
    property("og:image:alt", imageAlt);
    meta("twitter:image", media);
    meta("twitter:image:alt", imageAlt);
  }

  Json graph = Json::array();
  bool collection = name == "catalog" || name == "category" || name == "categories";
  Json webPage = {{"@type", collection ? "CollectionPage" : "WebPage"}, {"name",caption},
                  {"inLanguage",lang}, {"description",description}};
  if (!url.empty()) {
    webPage["@id"] = url + "#webpage";
    webPage["url"] = url;
    webPage["isPartOf"] = {{"@id",cfg.origin + "/#website"}};
  }
  if (name == "home") {
    Json website = {{"@type","WebSite"}, {"name",brand}, {"inLanguage",{"de","en"}}};
    Json org = {{"@type","Organization"}, {"name",brand}};
    if (!url.empty()) {
      website["@id"] = cfg.origin + "/#website"; website["url"] = cfg.origin + "/";
      website["publisher"] = {{"@id",cfg.origin + "/#organization"}};
      org["@id"] = cfg.origin + "/#organization"; org["url"] = cfg.origin + "/";
      auto logo = imagePath(state.at("design").value("logo", ""));
      org["logo"] = cfg.origin + (logo.empty() ? "/ui/riegelwerk-mark.svg" : logo);
    }
    graph.push_back(std::move(website));
    graph.push_back(std::move(org));
  }
  if (!url.empty() && name != "home") {
    Json parts = Json::array();
    auto crumb = [&](const std::string &label, const std::string &href) {
      parts.push_back({{"@type","ListItem"}, {"position",parts.size()+1}, {"name",label}, {"item",href}});
    };
    crumb(t("home"), link("home", lang));
    if (name == "category" || name == "product") crumb(t("catalog"), link("catalog", lang));
    if (name == "product") {
      const auto category = product->at("category").get<std::string>();
      if (isCategory(category)) crumb(t(category), link("category", lang, category));
    }
    crumb(name == "product" ? product->at("name").get<std::string>() : caption, url);
    webPage["breadcrumb"] = {{"@id",url + "#breadcrumbs"}};
    graph.push_back({{"@type","BreadcrumbList"}, {"@id",url + "#breadcrumbs"}, {"itemListElement",std::move(parts)}});
  }
  if (name == "product") {
    Json item = {{"@type","Product"}, {"name",product->at("name")}, {"description",description},
                 {"productID",id}, {"category",t(product->at("category"))}, {"material",product->at("material").at(lang)},
                 {"size",product->at("size")}};
    if (!url.empty()) {
      item["@id"] = link("product", "de", id) + "#product"; item["url"] = url;
      webPage["mainEntity"] = {{"@id",item.at("@id")}};
    }
    if (!media.empty()) item["image"] = media;
    if (cfg.offers && product->at("price").is_number_integer() && product->at("price") >= 0) {
      auto decimal = price(product->at("price").get<int64_t>());
      item["offers"] = {{"@type","Offer"}, {"price",decimal}, {"priceCurrency","EUR"}};
      if (!url.empty()) item["offers"]["url"] = url;
      property("product:price:amount", decimal);
      property("product:price:currency", "EUR");
    }
    graph.push_back(std::move(item));
  }
  graph.insert(graph.begin(), webPage);
  out += "<script data-rgl-seo type=\"application/ld+json\"";
  if (!nonce.empty()) out += attr("nonce", nonce);
  return out + ">" + scriptJson({{"@context","https://schema.org"}, {"@graph",std::move(graph)}}) + "</script>";
}

std::string productIntro(const Json &product, const std::string &lang, const Json &routes,
                         const Json &messages, const std::string &assetPrefix) {
  const auto category = product.at("category").get<std::string>();
  auto cost = price(product.at("price").get<int64_t>());
  if (lang == "de") { std::replace(cost.begin(), cost.end(), '.', ','); cost += " €"; }
  else cost = "€" + cost;
  auto img = imagePath(product.value("image", ""));
  if (img.starts_with("/img/")) img = assetPrefix + img;
  auto name = esc(product.at("name").get<std::string>());
  std::string out = "<div class=\"crumb\"><a" + attr("href", pathFor(routes,"catalog",lang)) + ">" +
      esc(tr(messages,"catalog",lang)) + "</a> / <a" + attr("href",pathFor(routes,"category",lang,category)) +
      ">" + esc(tr(messages,category,lang)) + "</a></div><div class=\"detail-grid\">";
  if (!img.empty()) out += "<img class=\"detail-picture\"" + attr("src", img) + attr("alt", product.at("name").get<std::string>()) + ">";
  return out + "<div class=\"detail-copy\"><div class=\"eyebrow\">" + esc(product.at("kind").at(lang).get<std::string>()) +
      "</div><h1>" + name + "</h1><p class=\"detail-price\">" + esc(cost) + "</p><p>" +
      esc(product.at("description").at(lang).get<std::string>()) + "</p></div></div>";
}

std::string robots(const Config &cfg) {
  // Crawlers must be allowed to read the HTML's noindex directive on opt-out deployments.
  std::string rules = "User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /mcp\n";
  if (cfg.index) rules += "Sitemap: " + cfg.origin + "/sitemap.xml\n";
  return rules;
}

std::string sitemap(const Json &routes, const Json &products, const Config &cfg, size_t part) {
  if (!cfg.index) return "";
  using Path = std::pair<std::string,std::string>;
  std::vector<Path> paths;
  for (auto section : sections) paths.emplace_back(section, "");
  for (auto category : categories) paths.emplace_back("category",category);
  std::set<std::string> ids;
  for (const auto &p : products) {
    auto id = p.value("id", "");
    if (p.value("active", false) && slug(id)) ids.insert(std::move(id));
  }
  for (const auto &id : ids) paths.emplace_back("product",id);
  constexpr size_t pageSize = 4000;
  auto pages = (paths.size() + pageSize - 1) / pageSize;
  if (part > pages || (pages == 1 && part)) return "";
  std::string out = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
  const std::string ns = " xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\"";
  if (pages > 1 && !part) {
    out += "<sitemapindex" + ns + ">";
    for (size_t i = 1; i <= pages; ++i)
      out += "<sitemap><loc>" + esc(cfg.origin + "/sitemap.xml?p=" + std::to_string(i)) + "</loc></sitemap>";
    return out + "</sitemapindex>";
  }
  out += "<urlset" + ns + " xmlns:xhtml=\"http://www.w3.org/1999/xhtml\">";
  auto start = part ? (part-1)*pageSize : 0;
  auto end = std::min(start + pageSize, paths.size());
  for (size_t i = start; i < end; ++i) {
    const auto &[name,id] = paths[i];
    auto de = pathFor(routes, name, "de", id), en = pathFor(routes, name, "en", id);
    if (de.empty() || en.empty()) continue;
    de = esc(cfg.origin + de); en = esc(cfg.origin + en);
    const auto alts = xmlAlternate("de",de) + xmlAlternate("en",en) + xmlAlternate("x-default",de);
    out += "<url><loc>" + de + "</loc>" + alts + "</url><url><loc>" + en + "</loc>" + alts + "</url>";
  }
  return out + "</urlset>";
}
} // namespace rgl::seo
