#include "page_state.hpp"
#include "sql.hpp"
#include "shop_locale.hpp"
#include "currency.hpp"
#include <algorithm>
#include <charconv>
#include <codecvt>
#include <locale>

namespace rgl {
namespace {
constexpr int featureCount = 6, pageSize = 24;
constexpr auto active = " FROM records WHERE collection='products' AND json_extract(data,'$.active')=1";
constexpr auto rank = "json_extract(data,'$.rank'),json_extract(data,'$.name'),id";
// Curated listings exclude an unavailable price list. The basket retains
// such a line so its owner can remove it or switch currency.
std::string forCurrency(const Json &state) {
  const auto iso = state.value("currency","EUR");
  if (iso == "EUR" || !currency::known(iso)) return std::string(active);
  const auto path = currency::path(iso);
  return std::string(active) + " AND json_type(data,'" + path + "')='integer' AND json_extract(data,'" + path + "')>0";
}

// Listings walk the product_rank index (app.cpp) in display order. Without
// statistics the planner picks the primary key and sorts every product.
std::string ranked(std::string where) {
  const std::string from = " FROM records WHERE";
  return where.replace(where.find(from), from.size(), " FROM records INDEXED BY product_rank WHERE");
}

// SQLite's built-in lower() only handles ASCII. Shop descriptions use UTF-8.
std::string fold(std::string text) {
  static const std::locale locale = [] {
    try { return std::locale("C.UTF-8"); } catch (const std::runtime_error &) { return std::locale::classic(); }
  }();
  std::wstring_convert<std::codecvt_utf8<wchar_t>> utf8;
  auto wide = utf8.from_bytes(text);
  auto &ctype = std::use_facet<std::ctype<wchar_t>>(locale);
  if (!wide.empty()) ctype.tolower(wide.data(), wide.data()+wide.size());
  return utf8.to_bytes(wide);
}
void sqlFold(sqlite3_context *context, int, sqlite3_value **args) {
  try {
    auto p = reinterpret_cast<const char *>(sqlite3_value_text(args[0]));
    auto value = fold(p ? p : "");
    sqlite3_result_text(context, value.data(), value.size(), SQLITE_TRANSIENT);
  } catch (...) { sqlite3_result_error(context, "Invalid catalog text", -1); }
}
const std::locale &collation(const std::string &lang) {
  auto make = [](const char *name) {
    try { return std::locale(name); } catch (const std::runtime_error &) { return std::locale::classic(); }
  };
  static const std::map<std::string,std::locale> locales = {
    {"de", make("de_DE.UTF-8")}, {"en", make("en_GB.UTF-8")}, {"fr", make("fr_FR.UTF-8")},
    {"it", make("it_IT.UTF-8")}, {"es", make("es_ES.UTF-8")}
  };
  return locales.at(lang);
}
int compareNames(void *context, int n, const void *left, int m, const void *right) {
  const auto &order = std::use_facet<std::collate<char>>(*static_cast<const std::locale *>(context));
  auto a = static_cast<const char *>(left), b = static_cast<const char *>(right);
  return order.compare(a,a+n,b,b+m);
}
Json card(const Json &p, const std::string &lang) {
  Json fields;
  for (const auto *key : {"id","name","image","category","price","active"}) fields[key] = p.at(key);
  for (const auto *key : {"usdPrice","prices","stock","type"}) if (p.contains(key)) fields[key] = p.at(key);
  for (const auto *key : {"kind","material"}) fields[key] = {{lang,shopLocale::text(p.at(key),lang)}};
  return fields;
}
int number(const std::string &s) {
  int value = 0;
  auto [end,ec] = std::from_chars(s.data(),s.data()+s.size(),value);
  return ec==std::errc{} && end==s.data()+s.size() && value>0 ? value : 1;
}
void listing(sqlite3 *db, const Json &route, const Json &q,
             const std::string &lang, Json &state) {
  auto name=route.at("name").get<std::string>();
  auto category = name=="category" ? route.at("params").at("id").get<std::string>() : q.value("category","");
  const auto sort = q.value("sort","");
  const auto &categories = state.at("commerce").at("categories");
  std::string where = ranked(forCurrency(state));
  std::vector<std::string> args;
  if (shopLocale::category(categories,category)) {
    where += " AND json_extract(data,'$.category')=?";
    args.push_back(category);
  }
  std::string search=q.value("q","");
  auto first=search.find_first_not_of(" \t\r\n");
  if (first!=search.npos) {
    search=search.substr(first,search.find_last_not_of(" \t\r\n")-first+1);
    sqlite3_create_function_v2(db,"rgl_fold",1,SQLITE_UTF8|SQLITE_DETERMINISTIC,nullptr,sqlFold,nullptr,nullptr,nullptr);
    std::string needle;
    try { needle=fold(search); } catch (const std::range_error &) { throw RequestError(400,"form"); }
    // A translated category label matches just as it does in the public shop.
    where += " AND (instr(rgl_fold(json_extract(data,'$.name')),?)";
    args.push_back(needle);
    for (const std::string key : {"kind","material"}) {
      where += " OR instr(rgl_fold(coalesce(nullif(json_extract(data,?),''),json_extract(data,'$."+key+".en'),json_extract(data,'$."+key+".de'))),?)";
      args.push_back("$."+key+"."+lang);
      args.push_back(needle);
    }
    // Categories are shop data; their keys and labels are always parameters.
    for (const auto &entry : categories) {
      const auto label = shopLocale::text(entry.at("labels"),lang,entry.at("id"));
      if (fold(label).find(needle) != std::string::npos) {
        where += " OR json_extract(data,'$.category')=?";
        args.push_back(entry.at("id"));
      }
    }
    where += ")";
  }
  std::string order=" ORDER BY ";
  if (sort=="low" || sort=="high") {
    const auto iso = state.value("currency","EUR");
    order += "json_extract(data,'" + currency::path(currency::known(iso) ? iso : "EUR") + "')";
    order += sort=="low" ? " ASC," : " DESC,";
  }
  if (sort=="nameSort") {
    sqlite3_create_collation_v2(db,"rgl_catalog",SQLITE_UTF8,const_cast<std::locale *>(&collation(lang)),compareNames,nullptr);
    order += "json_extract(data,'$.name') COLLATE rgl_catalog,";
  }
  order += rank;
  Query count(db,("SELECT count(*)"+where).c_str(),args);
  count.row();
  auto total=sqlite3_column_int64(count.s,0);
  const auto limit = name=="home" ? featureCount : pageSize;
  const auto pages = std::max<sqlite3_int64>(1,(total+limit-1)/limit);
  const auto page = name=="home" ? 1 : std::min<sqlite3_int64>(number(q.value("page","1")),pages);
  args.push_back(std::to_string(limit)); args.push_back(std::to_string((page-1)*limit));
  Query rows(db,("SELECT data"+where+order+" LIMIT ? OFFSET ?").c_str(),args);
  while (rows.row()) state["products"].push_back(card(Json::parse(rows.text(0)),lang));
  state["listing"] = {{"total",total},{"page",page},{"pages",pages},{"pageSize",limit}};
}
} // namespace

void pageProducts(sqlite3 *db, const Json &route, const Json &q, const Json &,
                  const std::string &owner, Json &state) {
  const auto name=route.at("name").get<std::string>(), lang=route.at("lang").get<std::string>();
  auto &items=state["products"];
  items=Json::array();
  if (!shopLocale::supported(lang)) throw RequestError(400,"form");
  if (name=="category" && !shopLocale::category(state.at("commerce").at("categories"),route.at("params").at("id"))) return;
  if (name=="home" || name=="catalog" || name=="category" || name=="search") {
    listing(db,route,q,lang,state);
    return;
  }
  if (name=="product") {
    std::string id=route.at("params").at("id");
    Query product(db,("SELECT data"+std::string(active)+" AND id=?").c_str(),{id});
    if (!product.row()) return;
    auto detail = Json::parse(product.text(0));
    for (const auto *key : {"kind","description","material"})
      detail[key] = {{lang,shopLocale::text(detail.at(key),lang)}};
    items.push_back(std::move(detail));
    Query related(db,("SELECT data"+ranked(forCurrency(state))+" AND id<>? ORDER BY "+rank+" LIMIT 3").c_str(),{id});
    while (related.row()) items.push_back(card(Json::parse(related.text(0)),lang));
    return;
  }
  if (name=="cart" || name=="checkout") {
    Query products(db,("SELECT data"+std::string(active)+" AND id IN (SELECT product FROM basket WHERE owner=?)").c_str(),{owner});
    while (products.row()) items.push_back(card(Json::parse(products.text(0)),lang));
    return;
  }
  if (name=="categories") {
    Query groups(db,("SELECT category,count(*),max(CASE WHEN position=1 THEN image END) FROM (SELECT json_extract(data,'$.category') AS category,json_extract(data,'$.image') AS image,"
      "row_number() OVER (PARTITION BY json_extract(data,'$.category') ORDER BY "+std::string(rank)+") AS position"+forCurrency(state)+") GROUP BY category").c_str());
    auto &stats = state["categoryStats"] = Json::object();
    while(groups.row()) stats[groups.text(0)]={{"count",sqlite3_column_int64(groups.s,1)},{"image",groups.text(2)}};
    return;
  }
  if (name=="developers") {
    Query row(db,("SELECT data"+ranked(forCurrency(state))+" ORDER BY "+rank+" LIMIT 1").c_str());
    if (row.row()) items.push_back(card(Json::parse(row.text(0)),lang));
  }
}
} // namespace rgl
