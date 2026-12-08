#include "admin_reports.hpp"
#include "currency.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <algorithm>
#include <chrono>
#include <set>

namespace rgl {
namespace {
constexpr int pageSize = 20;
using Fields = std::vector<std::string>;

std::string field(const Json &args, const char *name, size_t max, bool required = false) {
  const auto it = args.find(name);
  if (it == args.end() && !required) return "";
  if (it == args.end() || !it->is_string()) throw RequestError(400, "form");
  auto value = it->get<std::string>();
  if (value.size() > max || std::any_of(value.begin(),value.end(),[](unsigned char ch){ return ch<32 || ch==127; })) throw RequestError(400, "form");
  auto first = value.find_first_not_of(' ');
  value = first == value.npos ? "" : value.substr(first, value.find_last_not_of(' ') - first + 1);
  if (required && value.empty()) throw RequestError(400, "form");
  return value;
}
int pageNumber(const Json &in) {
  auto it = in.find("page");
  if (it == in.end()) return 1;
  if (!it->is_number_integer() || *it < 1 || *it > 1000000) throw RequestError(400,"form");
  return it->get<int>();
}
std::chrono::sys_days isoDay(const std::string &s) {
  if (s.size() != 10 || s[4] != '-' || s[7] != '-') throw RequestError(400,"form");
  for (size_t i = 0; i < s.size(); ++i)
    if (i != 4 && i != 7 && (s[i] < '0' || s[i] > '9')) throw RequestError(400,"form");
  using namespace std::chrono;
  const auto date = year{std::stoi(s.substr(0,4))}/month{unsigned(std::stoi(s.substr(5,2)))}/day{unsigned(std::stoi(s.substr(8,2)))};
  if (!date.ok() || int(date.year()) < 1) throw RequestError(400,"form");
  return sys_days(date);
}
std::string fold(std::string s) {
  for (auto &ch : s) if (ch >= 'A' && ch <= 'Z') ch += 'a'-'A';
  for (const auto &[from, to] : {std::pair{"Ä","ä"}, {"Ö","ö"}, {"Ü","ü"}, {"ẞ","ß"}}) {
    std::string::size_type i = 0;
    while ((i = s.find(from,i)) != s.npos) { s.replace(i,std::char_traits<char>::length(from),to); i += std::char_traits<char>::length(to); }
  }
  return s;
}
Json pageOf(Json rows, int count, int page) {
  return {{"rows",std::move(rows)},{"count",count},{"page",page},{"pageSize",pageSize}};
}
std::string modeOf(const Json &snapshot, bool stripeLive) {
  const auto mode = snapshot.value("mode", "demo");
  return mode == "stripe" ? (stripeLive ? "live" : "test") : mode;
}
std::string paymentOf(const std::string &state, const std::string &mode) {
  return state.empty() ? (mode == "demo" ? "demo" : "pending") : state;
}
int64_t refundedAmount(sqlite3 *db, const std::string &order) {
  Query q(db,"SELECT coalesce(sum(amount),0) FROM refunds WHERE purchase=? AND state IN ('pending','succeeded','demo')",{order});
  q.row();
  return sqlite3_column_int64(q.s,0);
}
bool settled(const std::string &payment, const std::string &fulfillment) {
  return (payment == "paid" || payment == "demo") &&
         fulfillment != "canceled" && fulfillment != "cancelled";
}
Json addressFields(const Json &address) {
  Json out = Json::object();
  for (const auto *key : {"name","street","city","country","postal"})
    out[key] = address.value(key, "");
  return out;
}
Json publicDetail(const Json &item, const std::string &id, const std::string &owner,
                  const std::string &status, const std::string &created, const std::string &payment) {
  Json out = {{"id",id},{"customerId",owner},{"status",status},{"created",created},{"items",Json::array()}};
  for (const auto *key : {"name","email","street","city","country","postal","total"}) out[key] = item.at(key);
  const auto total = item.at("total").get<int64_t>();
  out["subtotal"] = item.value("subtotal",total);
  out["shipping"] = item.value("shipping",int64_t{0});
  out["gross"] = item.value("gross",total);
  out["discount"] = item.value("discount",int64_t{0});
  out["tax"] = item.value("tax",int64_t{0});
  out["taxMode"] = item.value("taxMode","unset");
  out["taxRateBps"] = item.value("taxRateBps",0);
  out["currency"] = item.value("currency","EUR");
  out["billing"] = addressFields(item.contains("billing") ? item.at("billing") : item);
  out["shippingAddress"] = addressFields(item.contains("shippingAddress") ? item.at("shippingAddress") : item);
  out["paymentStatus"] = payment;
  out["invoiceAvailable"] = settled(payment,status);
  for (const auto &line : item.at("items")) {
    Json row;
    for (const auto *key : {"id","name","qty","price"}) row[key] = line.at(key);
    out["items"].push_back(std::move(row));
  }
  return out;
}
} // namespace

Json AdminReports::summary(const Vault &vault, const std::string &key, const std::string &encrypted, bool order) {
  const auto digest = tokenHash(encrypted);
  {
    std::lock_guard lock(mutex);
    auto it = cache.find(key);
    if (it != cache.end() && it->second.digest == digest) return it->second.summary;
  }
  const auto data = vault.open(key, Json::parse(encrypted));
  Json result = {{"name",data.at("name")},{"email",data.at("email")}};
  if (order) {
    result["total"] = data.at("total");
    result["gross"] = data.value("gross",data.at("total").get<int64_t>());
    result["currency"] = data.value("currency","EUR");
    result["mode"] = data.value("mode","demo");
  }
  std::lock_guard lock(mutex);
  if (!cache.contains(key)) {
    if (age.size() == 8192) { cache.erase(age.front()); age.pop_front(); }
    age.push_back(key);
  }
  cache[key] = {digest,result};
  return result;
}

Json AdminReports::read(sqlite3 *db, const Vault &vault, const std::string &action, const Json &in,
                        bool liveOnly) {
  if (!in.is_object()) throw RequestError(400,"form");
  auto currency = field(in,"currency",3);
  if (currency.empty()) currency = "EUR";
  if (!currency::known(currency)) throw RequestError(400,"form");
  auto sale = [&](const std::string &id, const std::string &cipher) {
    return summary(vault,"formwerk/order/"+id+"/detail/v1",cipher,true);
  };
  auto contact = [&](const std::string &uid, const std::string &cipher) {
    return summary(vault,"formwerk/account/"+uid+"/contact/v1",cipher,false);
  };
  auto byId = [&](const std::string &uid) {
    Query q(db,"SELECT contact FROM customer_accounts WHERE id=?",{uid});
    return q.row() ? contact(uid,q.text(0)) : Json(nullptr);
  };
  auto customerRow = [&](const std::string &uid, Json person, bool recent) {
    Query q(db,"SELECT p.id,p.created,p.status,p.detail,s.state,s.live FROM purchases p "
               "LEFT JOIN stripe_payments s ON s.purchase=p.id WHERE p.owner=? ORDER BY p.created DESC,p.id DESC",{"u:"+uid});
    int count = 0;
    std::map<std::string,int64_t> revenue{{"EUR",0},{"USD",0}}; // further currencies appear once used
    if (recent) person["recent"] = Json::array();
    while (q.row()) {
      const auto id = q.text(0);
      const auto summary = sale(id,q.text(3));
      const auto mode = modeOf(summary,sqlite3_column_int(q.s,5));
      if (liveOnly && mode != "live") continue;
      const auto orderCurrency = summary.at("currency").get<std::string>();
      const auto state = q.text(2), payment = paymentOf(q.text(4),mode);
      const bool recognized = settled(payment,state);
      if (recognized) revenue[orderCurrency] += summary.at("gross").get<int64_t>() - refundedAmount(db,id);
      if (recent && count < 10)
        person["recent"].push_back({{"id",id},{"created",q.text(1)},{"status",state},{"currency",orderCurrency},
                                    {"gross",summary.at("gross")},{"total",summary.at("total")},
                                    {"paymentStatus",payment},{"invoiceAvailable",recognized}});
      ++count;
    }
    person.update(Json{{"id",uid},{"orders",count},{"revenue",revenue.at(currency)},
                       {"currency",currency},{"revenueByCurrency",revenue}});
    return person;
  };
  if (action == "orderDetail") {
    auto id = field(in,"id",160,true);
    Query q(db,"SELECT substr(p.owner,3),p.status,p.created,p.detail,s.state,s.live FROM purchases p "
               "LEFT JOIN stripe_payments s ON s.purchase=p.id WHERE p.id=?",{id});
    if (!q.row()) throw RequestError(404,"missing");
    const auto item = vault.open("formwerk/order/"+id+"/detail/v1", Json::parse(q.text(3)));
    const auto mode = modeOf(item,sqlite3_column_int(q.s,5));
    auto detail = publicDetail(item,id,q.text(0),q.text(1),q.text(2),paymentOf(q.text(4),mode));
    detail["mode"] = mode;
    return detail;
  }
  if (action == "customerDetail") {
    auto id = field(in,"id",160,true);
    auto person = byId(id);
    if (person.is_null()) throw RequestError(404,"missing");
    return customerRow(id,std::move(person),true);
  }
  const auto query = field(in,"q",120), needle = fold(query);
  const int page = pageNumber(in), skip = (page-1)*pageSize;
  auto searchPerson = [&](const Json &person) {
    return !person.is_null() && (fold(person.at("name")).find(needle) != std::string::npos ||
                                 fold(person.at("email")).find(needle) != std::string::npos);
  };
  Json rows = Json::array();
  int count = 0;
  if (action == "adminProducts") {
    std::string where = " FROM records WHERE collection='products' AND (?='' OR instr(lower(id),lower(?))>0 OR instr(lower(json_extract(data,'$.name')),lower(?))>0)";
    Fields args = {query,query,query};
    Query num(db,("SELECT count(*)"+where).c_str(),args);
    num.row(); count=sqlite3_column_int(num.s,0);
    args.insert(args.end(), {std::to_string(pageSize),std::to_string(skip)});
    Query products(db,("SELECT data"+where+" ORDER BY json_extract(data,'$.rank'),json_extract(data,'$.name'),id LIMIT ? OFFSET ?").c_str(),args);
    while (products.row()) rows.push_back(Json::parse(products.text(0)));
    return pageOf(std::move(rows),count,page);
  }
  if (action == "customers") {
    std::string sql = "SELECT id,contact FROM customer_accounts ORDER BY id";
    Fields params;
    if (needle.empty()) {
      Query num(db,"SELECT count(*) FROM customer_accounts"); num.row(); count = sqlite3_column_int(num.s,0);
      sql += " LIMIT ? OFFSET ?"; params={std::to_string(pageSize),std::to_string(skip)};
    }
    Query people(db,sql.c_str(),params);
    while (people.row()) {
      auto id = people.text(0);
      auto person = contact(id,people.text(1));
      if (!needle.empty()) {
        if (fold(id).find(needle) == std::string::npos && !searchPerson(person)) continue;
        if (++count <= skip || count > skip+pageSize) continue;
      }
      rows.push_back(customerRow(id,std::move(person),false));
    }
    auto result = pageOf(std::move(rows),count,page);
    result["filters"] = {{"q",query},{"page",page}};
    return result;
  }
  if (action != "dashboard") throw RequestError(404,"missing");
  auto from = field(in,"from",10), to = field(in,"to",10), status = field(in,"status",12),
       customer = field(in,"customerId",160);
  if (!from.empty()) isoDay(from);
  if (!to.empty()) isoDay(to);
  if (!from.empty() && !to.empty() && from > to) throw RequestError(400,"form");
  if (!status.empty() && status!="new" && status!="prepared" && status!="shipped" && status!="complete" &&
      status!="returned" && status!="canceled") throw RequestError(400,"form");
  const bool daily = !from.empty() && !to.empty() && (isoDay(to)-isoDay(from)).count() < 93;
  std::string sql = "SELECT p.id,p.owner,p.created,p.status,p.detail,s.state,s.live FROM purchases p "
                    "LEFT JOIN stripe_payments s ON s.purchase=p.id WHERE 1=1";
  Fields params;
  if (!from.empty()) { sql += " AND created>=?"; params.push_back(from); }
  if (!to.empty()) { sql += " AND created<coalesce(date(?,'+1 day'),'9999-12-32')"; params.push_back(to); }
  if (!customer.empty()) { sql += " AND owner=?"; params.push_back("u:"+customer); }
  if (!status.empty()) { sql += " AND p.status=?"; params.push_back(status); }
  sql += " ORDER BY created DESC,id DESC";
  Query sales(db,sql.c_str(),params);
  struct Bucket {int count=0; int64_t revenue=0;};
  std::map<std::string,Bucket> bins;
  std::map<std::string,int> statuses;
  std::set<std::string> buyers;
  int64_t revenue=0;
  int settledOrders=0;
  while (sales.row()) {
    auto id=sales.text(0), owner=sales.text(1), created=sales.text(2), state=sales.text(3);
    const auto uid = owner.starts_with("u:") ? owner.substr(2) : std::string();
    auto summary = sale(id,sales.text(4));
    const auto mode = modeOf(summary,sqlite3_column_int(sales.s,6));
    if ((liveOnly && mode != "live") || summary.at("currency") != currency) continue;
    Json person;
    if (!needle.empty() && fold(id).find(needle)==id.npos && fold(uid).find(needle)==id.npos) {
      person = byId(uid);
      if (!searchPerson(person) && !searchPerson(summary)) continue;
    }
    const auto payment = paymentOf(sales.text(5),mode);
    const bool recognized = settled(payment,state);
    // Revenue is net of refunds.
    const auto amount = recognized ? summary.at("gross").get<int64_t>() - refundedAmount(db,id) : 0;
    revenue += amount;
    if (recognized) {
      ++settledOrders;
      buyers.insert(owner);
    }
    auto &bin = bins[daily ? created.substr(0,10) : created.substr(0,7)+"-01"];
    ++bin.count; bin.revenue+=amount;
    ++statuses[state];
    ++count;
    if (count > skip && count <= skip+pageSize) {
      if (person.is_null()) person = byId(uid);
      rows.push_back({{"id",id},{"customerId",uid},{"customerName",person.is_null() ? summary.value("name","") : person.value("name","")},
                      {"created",created},{"status",state},{"total",summary.at("total")},{"gross",summary.at("gross")},
                      {"paymentStatus",payment},{"mode",mode},{"invoiceAvailable",recognized},{"currency",currency}});
    }
  }
  Json trend=Json::array(), distribution=Json::array();
  for (const auto &[date,b] : bins) trend.push_back({{"day",date},{"orders",b.count},{"revenue",b.revenue}});
  for (const char *state : {"new","prepared","shipped","complete","returned","canceled"}) distribution.push_back({{"status",state},{"count",statuses[state]}});
  return {{"currency",currency},{"liveOnly",liveOnly},{"filters",{{"from",from},{"to",to},{"status",status},{"q",query},{"page",page},{"customerId",customer},{"currency",currency}}},
          {"interval",daily?"day":"month"},{"kpis",{{"orders",count},{"buyers",buyers.size()},{"revenue",revenue},
          {"average",settledOrders ? (revenue+settledOrders/2)/settledOrders : 0}}},{"trend",std::move(trend)},{"statuses",std::move(distribution)},
          {"orders",pageOf(std::move(rows),count,page)}};
}
} // namespace rgl
