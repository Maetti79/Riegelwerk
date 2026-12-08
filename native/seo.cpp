#include "seo.hpp"
#include "shop_locale.hpp"
#include <algorithm>
#include <array>
#include <regex>
#include <set>
#include <vector>

namespace rgl::seo {
namespace {
constexpr std::array<std::string_view,5> sections{"home", "catalog", "categories", "faq", "developers"};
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
std::string tr(const Json &messages, const std::string &key, const std::string &lang) {
  auto it = messages.find(key);
  if (it == messages.end()) return key;
  return shopLocale::text(*it, lang, key);
}
std::string price(int64_t cents) {
  return std::to_string(cents / 100) + (cents % 100 < 10 ? ".0" : ".") + std::to_string(cents % 100);
}
// The first 160 characters of a text on one line, cut at a word.
std::string summary(const std::string &text) {
  std::string flat;
  for (char c : text) flat += (c == '\n' || c == '\r' || c == '\t') ? ' ' : c;
  if (flat.size() <= 160) return flat;
  auto cut = flat.rfind(' ', 157);
  if (cut == std::string::npos || cut < 80) cut = 157;
  while (cut > 0 && (static_cast<unsigned char>(flat[cut]) & 0xC0) == 0x80) --cut;
  return flat.substr(0, cut) + "…";
}
std::string categoryLabel(const Json &categories, const Json &messages, const std::string &id, const std::string &lang) {
  const auto entry = shopLocale::category(categories,id);
  return entry ? shopLocale::text(entry->at("labels"),lang,id) : tr(messages,id,lang);
}
std::string xmlAlternate(std::string_view lang, const std::string &escapedUrl) {
  return "<xhtml:link rel=\"alternate\" hreflang=\"" + std::string(lang) + "\" href=\"" + escapedUrl + "\"/>";
}
} // namespace

std::string pathFor(const Json &routes, std::string_view name, const std::string &lang, const std::string &id) {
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
  const auto lang = route.value("lang","de");
  const auto &merchant = state.at("commerce");
  const auto &categories = merchant.at("categories");
  const auto currency = state.value("currency","EUR");
  auto t = [&](const std::string &key) {
    if (merchant.contains("content") && merchant.at("content").contains(key)) {
      const auto override = shopLocale::text(merchant.at("content").at(key), lang);
      if (!override.empty()) return override;
    }
    return tr(messages, key, lang);
  };
  const auto brand = state.at("design").value("brand", "Riegelwerk");
  auto name = route.value("name", "missing");
  auto id = route.contains("params") ? route.at("params").value("id", "") : std::string{};
  const Json *product = nullptr;
  if (name == "product") {
    for (const auto &p : state.at("products"))
      if (p.at("id") == id && p.value("active", false)) { product = &p; break; }
  }
  const Json *custom = name == "page" && merchant.contains("page") ? &merchant.at("page") : nullptr;
  if (status == 404 || status == 410 || (name == "product" && !product) || (name == "category" && !shopLocale::category(categories,id)) ||
      (name == "page" && !custom))
    name = "missing";
  const auto &query = page.contains("query") ? page.at("query") : Json::object();
  const auto key = query.value("q", "");
  bool search = (name == "catalog" || name == "home" || name == "category") &&
                key.find_first_not_of(" \t\r\n") != key.npos;
  const auto filter = query.value("category", "");
  if (name == "catalog" && shopLocale::category(categories,filter)) { name = "category"; id = filter; }
  int pageNo = 1;
  if ((name == "catalog" || name == "category") && state.contains("listing") && state.at("listing").is_object())
    pageNo = std::max(1, state.at("listing").value("page", 1));
  const auto sort = query.value("sort", "");
  const bool alternateOrder = pageNo > 1 && (sort == "low" || sort == "high" || sort == "nameSort");
  bool eligible = status >= 200 && status < 300 && !search && !alternateOrder && (name == "product" || name == "category" || name == "page" ||
      std::find(sections.begin(), sections.end(), name) != sections.end());
  auto link = [&](std::string_view n, const std::string &l, const std::string &item = "") {
    if (cfg.origin.empty()) return std::string{};
    auto path = pathFor(routes, n, l, item);
    return path.empty() ? "" : cfg.origin + path;
  };
  auto caption = name == "product"
    ? product->at("name").get<std::string>() + " – " + shopLocale::text(product->at("kind"),lang)
    : name == "category" ? categoryLabel(categories,messages,id,lang)
    : name == "page" ? shopLocale::anyText(custom->at("title"),lang)
    : name == "home" && merchant.contains("content") && merchant.at("content").contains("footerLine") &&
      !shopLocale::text(merchant.at("content").at("footerLine"),lang).empty()
        ? shopLocale::text(merchant.at("content").at("footerLine"),lang)  // the merchant's subtitle
        : t(name == "home" ? "heroSmall" : name);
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
  auto description = name == "product" ? shopLocale::text(product->at("description"),lang)
                   : name == "page" ? summary(shopLocale::anyText(custom->at("body"),lang)) : t(descriptions.at(name));
  if (name == "category") {
    const auto *cat = shopLocale::category(categories,id);
    if (cat && cat->contains("descriptions") && !shopLocale::text(cat->at("descriptions"),lang).empty())
      description = summary(shopLocale::text(cat->at("descriptions"),lang));
    else if (auto p = description.find("{category}"); p != description.npos) description.replace(p, 10, categoryLabel(categories,messages,id,lang));
  }
  meta("description", description);
  const bool collectionPage = name=="catalog" || name=="category" || name=="categories";
  auto canonical = [&](const std::string &l) {
    auto url = link(name,l,id);
    if (url.empty()) return url;
    if (pageNo>1) url += "?page=" + std::to_string(pageNo);
    if ((name=="product" || collectionPage) && currency!=merchant.value("currency","EUR"))
      url += std::string(pageNo>1 ? "&currency=" : "?currency=") + currency;
    return url;
  };
  auto url = canonical(lang);
  auto image = name == "product" ? imagePath(product->value("image", "")) : "/img/hero.webp";
  auto media = image.empty() || cfg.origin.empty() ? "" : cfg.origin + image;
  auto imageAlt = name == "product" ? caption : t("heroPhotoAlt");
  if (!url.empty()) {
    out += "<link data-rgl-seo rel=\"canonical\"" + attr("href", url) + ">";
    for (auto language : shopLocale::languages) {
      auto href = canonical(std::string(language));
      if (!href.empty()) out += "<link data-rgl-seo rel=\"alternate\"" + attr("hreflang",language) + attr("href",href) + ">";
    }
    out += "<link data-rgl-seo rel=\"alternate\"" + attr("hreflang","x-default") + attr("href",canonical("de")) + ">";
    property("og:url", url);
  }
  property("og:type", name == "product" ? "product" : "website");
  property("og:title", title);
  property("og:description", description);
  property("og:site_name", brand);
  property("og:locale",shopLocale::territory(lang));
  for (auto other : shopLocale::languages)
    if (other != lang && !pathFor(routes,name,std::string(other),id).empty())
      property("og:locale:alternate",shopLocale::territory(std::string(other)));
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
  Json webPage = {{"@type", collectionPage ? "CollectionPage" : "WebPage"}, {"name",caption},
                  {"inLanguage",lang}, {"description",description}};
  if (!url.empty()) {
    webPage["@id"] = url + "#webpage";
    webPage["url"] = url;
    webPage["isPartOf"] = {{"@id",cfg.origin + "/#website"}};
  }
  if (name == "home") {
    Json website = {{"@type","WebSite"}, {"name",brand}, {"inLanguage",Json::array()}};
    for (auto language : shopLocale::languages) if (!pathFor(routes,"home",std::string(language)).empty())
      website["inLanguage"].push_back(std::string(language));
    Json org = {{"@type","Organization"}, {"name",brand}};
    auto seller = merchant.value("company","");
    if (!seller.empty()) org["legalName"] = seller;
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
      if (shopLocale::category(categories,category)) crumb(categoryLabel(categories,messages,category,lang), link("category", lang, category));
    }
    crumb(name == "product" ? product->at("name").get<std::string>() : caption, url);
    webPage["breadcrumb"] = {{"@id",url + "#breadcrumbs"}};
    graph.push_back({{"@type","BreadcrumbList"}, {"@id",url + "#breadcrumbs"}, {"itemListElement",std::move(parts)}});
  }
  if (name == "product") {
    Json item = {{"@type","Product"}, {"name",product->at("name")}, {"description",description},
                 {"productID",id}, {"category",categoryLabel(categories,messages,product->at("category"),lang)}, {"material",shopLocale::text(product->at("material"),lang)},
                 {"size",product->at("size")}};
    if (!url.empty()) {
      item["@id"] = link("product", "de", id) + "#product"; item["url"] = url;
      webPage["mainEntity"] = {{"@id",item.at("@id")}};
    }
    if (!media.empty()) item["image"] = media;
    const auto cents = shopLocale::price(*product,currency);
    if (cfg.offers && cents) {
      auto decimal = price(*cents);
      item["offers"] = {{"@type","Offer"}, {"price",decimal}, {"priceCurrency",currency}};
      if (!url.empty()) item["offers"]["url"] = url;
      property("product:price:amount", decimal);
      property("product:price:currency", currency);
    }
    graph.push_back(std::move(item));
  }
  graph.insert(graph.begin(), webPage);
  out += "<script data-rgl-seo type=\"application/ld+json\"";
  if (!nonce.empty()) out += attr("nonce", nonce);
  return out + ">" + scriptJson({{"@context","https://schema.org"}, {"@graph",std::move(graph)}}) + "</script>";
}

std::string productIntro(const Json &product, const std::string &lang, const Json &routes,
                         const Json &messages, const Json &state, const std::string &assetPrefix) {
  const auto category = product.at("category").get<std::string>();
  const auto &categories = state.at("commerce").at("categories");
  const auto currency = state.value("currency","EUR");
  const auto cents = shopLocale::price(product,currency);
  const auto cost = cents ? shopLocale::money(*cents,currency,lang) : tr(messages,"noCurrencyPrice",lang);
  auto img = imagePath(product.value("image", ""));
  if (img.starts_with("/img/")) img = assetPrefix + img;
  auto name = esc(product.at("name").get<std::string>());
  std::string out = "<div class=\"crumb\"><a" + attr("href", pathFor(routes,"catalog",lang)) + ">" +
      esc(tr(messages,"catalog",lang)) + "</a> / <a" + attr("href",pathFor(routes,"category",lang,category)) +
      ">" + esc(categoryLabel(categories,messages,category,lang)) + "</a></div><div class=\"detail-grid\">";
  if (!img.empty()) out += "<img class=\"detail-picture\"" + attr("src", img) + attr("alt", product.at("name").get<std::string>()) + ">";
  return out + "<div class=\"detail-copy\"><div class=\"eyebrow\">" + esc(shopLocale::text(product.at("kind"),lang)) +
      "</div><h1>" + name + "</h1><p class=\"detail-price\">" + esc(cost) + "</p><p>" +
      esc(shopLocale::text(product.at("description"),lang)) + "</p></div></div>";
}

std::string robots(const Config &cfg) {
  // Crawlers must be allowed to read the HTML's noindex directive on opt-out deployments.
  std::string rules = "User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /mcp\n";
  if (cfg.index) rules += "Sitemap: " + cfg.origin + "/sitemap.xml\n";
  return rules;
}

std::string sitemap(const Json &routes, const Json &products, const Json &categories, const Config &cfg, size_t part,
                    const Json &staticPages) {
  if (!cfg.index) return "";
  using Path = std::pair<std::string,std::string>;
  std::vector<Path> paths;
  for (auto section : sections) paths.emplace_back(section, "");
  for (const auto &category : categories) paths.emplace_back("category",category.at("id").get<std::string>());
  for (const auto &page : staticPages) paths.emplace_back("page",page.get<std::string>());
  std::set<std::string> ids;
  for (const auto &p : products) {
    auto id = p.value("id", "");
    if (p.value("active", false) && slug(id)) ids.insert(std::move(id));
  }
  for (const auto &id : ids) paths.emplace_back("product",id);
  constexpr size_t pageSize = 2000; // Five URLs and their hreflang targets per entry.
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
    std::vector<std::string> urls;
    std::string alternates;
    for (auto language : shopLocale::languages) {
      const auto path = pathFor(routes,name,std::string(language),id);
      if (path.empty()) continue;
      urls.push_back(esc(cfg.origin+path));
      alternates += xmlAlternate(language,urls.back());
    }
    if (!urls.empty()) alternates += xmlAlternate("x-default",urls.front());
    for (const auto &url : urls)
      out += "<url><loc>"+url+"</loc>"+alternates+"</url>";
  }
  return out + "</urlset>";
}
} // namespace rgl::seo
