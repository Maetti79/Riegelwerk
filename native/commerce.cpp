#include "commerce.hpp"
#include "app.hpp"
#include "currency.hpp"
#include "inventory.hpp"
#include "vault.hpp"
#include <algorithm>
#include <regex>
#include <map>
#include <set>

namespace rgl::commerce {
namespace {
const std::vector<std::string> locales{"de","en","fr","it","es"};
void require(bool ok, const char *reason="form") { if (!ok) throw RequestError(400,reason); }
bool stringField(const Json &v, size_t max, bool multiline=false) {
  if (!v.is_string()) return false;
  const auto &s=v.get_ref<const std::string &>();
  return s.size()<=max && std::none_of(s.begin(),s.end(),[&](unsigned char c){return c==127 || (c<32 && !(multiline && (c=='\n'||c=='\r'||c=='\t')));});
}
bool present(const std::string &v) {return v.find_first_not_of(" \t\r\n")!=v.npos;}
bool country(const Json &v) {
  return v.is_string() && std::regex_match(v.get_ref<const std::string &>(),std::regex("[A-Z]{2}"));
}
int cents(const Json &v, int max=99999999) {
  require(v.is_number_integer() && v>=0 && v<=max);
  return v.get<int>();
}
const Json defaultLabels(const std::string &de,const std::string &en,const std::string &fr,const std::string &it,const std::string &es){
  return {{"de",de},{"en",en},{"fr",fr},{"it",it},{"es",es}};
}
// Settings written before currencies, tax classes and downloads existed get
// the equivalent defaults: EUR and USD, one standard rate, 7 days / 5 downloads.
Json normalized(Json s) {
  if (!s.contains("currencies") || !s["currencies"].is_array()) s["currencies"]={"EUR","USD"};
  if (!s.contains("taxClasses") || !s["taxClasses"].is_array() || s["taxClasses"].empty())
    s["taxClasses"]=Json::array({{{"id","standard"},{"labels",defaultLabels("Normalsatz","Standard rate","Taux normal","Aliquota ordinaria","Tipo general")},{"rateBps",s.value("taxRateBps",0)}}});
  s["taxRateBps"]=s["taxClasses"][0].value("rateBps",0);
  if (!s.contains("downloads") || !s["downloads"].is_object()) s["downloads"]={{"days",7},{"limit",5}};
  if (!s.contains("content") || !s["content"].is_object()) s["content"]=Json::object();
  if (!s.contains("shippingCents") || !s["shippingCents"].is_object()) s["shippingCents"]=Json::object();
  for (const auto &iso:s["currencies"]) if (!s["shippingCents"].contains(iso)) s["shippingCents"][iso.get<std::string>()]=0;
  return s;
}
Json saved(sqlite3 *db) {
  Query q(db,"SELECT data FROM records WHERE collection='settings' AND id='merchant'");
  if (!q.row()) throw std::runtime_error("Merchant settings unavailable");
  return normalized(Json::parse(q.text(0)));
}
bool ready(const Json &v) {
  for (const char *key : {"company","address","email"}) if (!present(v.value(key,""))) return false;
  if (v.at("taxMode")=="unset" || v.at("countries").empty()) return false;
  for (const char *key : {"imprint","terms","privacy","cookies"})
    for (const auto &l:locales) if (!present(v.at("legal").at(key).value(l,""))) return false;
  return true;
}
Json voucherRow(Query &q) {
  return {{"id",q.text(0)},{"last4",q.text(1)},{"currency",q.text(2)},{"issued",sqlite3_column_int64(q.s,3)},
          {"remaining",sqlite3_column_int64(q.s,4)},{"active",sqlite3_column_int(q.s,5)!=0}};
}
std::string displayCode(const std::string &hex) {
  return "RGL-"+hex.substr(0,6)+"-"+hex.substr(6,6)+"-"+hex.substr(12,6)+"-"+hex.substr(18,6);
}
std::string canonicalCode(std::string code) {
  for (auto &c:code) if(c>='a'&&c<='z') c-=32;
  if (!std::regex_match(code,std::regex("RGL-([0-9A-F]{6}-){3}[0-9A-F]{6}"))) throw RequestError(409,"voucherInvalid");
  return code;
}
}
void initialize(Connection &c,const Json &base) {
  {
    // Version 0.4 limited stored preferences to EUR and USD in the schema.
    Query old(c.db,"SELECT 1 FROM sqlite_master WHERE name='shop_currency' AND sql LIKE '%''EUR'',''USD''%'");
    if (old.row()) {
      old.release();
      c.exec("BEGIN IMMEDIATE;DROP TRIGGER IF EXISTS expire_guest_currency;"
             "ALTER TABLE shop_currency RENAME TO shop_currency_v1;"
             "CREATE TABLE shop_currency(owner TEXT PRIMARY KEY,iso TEXT NOT NULL CHECK(length(iso)=3));"
             "INSERT INTO shop_currency SELECT owner,iso FROM shop_currency_v1;DROP TABLE shop_currency_v1;COMMIT;");
    }
  }
  c.exec("CREATE TABLE IF NOT EXISTS shop_currency(owner TEXT PRIMARY KEY,iso TEXT NOT NULL CHECK(length(iso)=3));"
    "CREATE TRIGGER IF NOT EXISTS expire_guest_currency AFTER DELETE ON customer_sessions WHEN OLD.owner GLOB 'g:*' BEGIN DELETE FROM shop_currency WHERE owner=OLD.owner; END;"
    "CREATE TABLE IF NOT EXISTS merchant_vouchers(id TEXT PRIMARY KEY,digest TEXT NOT NULL UNIQUE,last4 TEXT NOT NULL,currency TEXT NOT NULL,issued INTEGER NOT NULL CHECK(issued>0),remaining INTEGER NOT NULL CHECK(remaining BETWEEN 0 AND issued),active INTEGER NOT NULL,live INTEGER NOT NULL,issuer TEXT NOT NULL,request_key TEXT NOT NULL,UNIQUE(issuer,request_key));"
    "CREATE TABLE IF NOT EXISTS voucher_holds(purchase TEXT PRIMARY KEY,voucher TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),state TEXT NOT NULL,expires INTEGER NOT NULL);"
    "CREATE INDEX IF NOT EXISTS voucher_expiry ON voucher_holds(state,expires);");
  auto value=base;
  value["revision"]="initial";
  Query(c.db,"INSERT OR IGNORE INTO records VALUES('settings','merchant',?)",{value.dump()}).row();
}
std::string currency(const Json &v) {
  if(!v.is_string() || !currency::known(v.get<std::string>())) throw RequestError(400,"field.currency");
  return v.get<std::string>();
}
std::string enabledCurrency(const Json &s,const Json &v) {
  const auto iso=currency(v);
  const auto &list=s.at("currencies");
  if(std::find(list.begin(),list.end(),iso)==list.end()) throw RequestError(400,"field.currency");
  return iso;
}
std::string taxClassOf(const Json &s,const Json &product) {
  const auto &classes=s.at("taxClasses");
  const auto wanted=product.value("taxClass",classes[0].value("id","standard"));
  for(const auto &c:classes) if(c.at("id")==wanted) return wanted;
  return classes[0].at("id");
}
Json settings(sqlite3 *db,const stripe::Configuration &pay) {
  auto s=saved(db);
  s["checkoutEnabled"]=s.value("selling",false) && ready(s) && pay.enabled && pay.live;
  s["mode"]=pay.live?"live":pay.enabled?"test":"demo";
  return s;
}
Json storefrontSettings(sqlite3 *db,const stripe::Configuration &pay,const std::string &page,const std::string &lang,
                        const std::string &param) {
  auto s=settings(db,pay);
  const auto docs=std::move(s["legal"]);
  s["legal"]=Json::object();
  if(docs.contains(page)) s["legal"][page]={{lang,docs.at(page).value(lang,"")}};
  // Visitors get titles of published pages for links; the text only of the page they open.
  const auto pages=s.value("pages",Json::array());
  s["pages"]=Json::array();
  for(const auto &entry:pages){
    if(!entry.value("published",false)) continue;
    s["pages"].push_back({{"id",entry.at("id")},{"title",entry.at("title")},{"footer",entry.value("footer",false)}});
    if(page=="page" && entry.at("id")==param)
      s["page"]={{"id",entry.at("id")},{"title",entry.at("title")},{"body",entry.at("body")}};
  }
  s.erase("revision");
  return s;
}
Json saveSettings(sqlite3 *db,const Json &v,const stripe::Configuration &pay) {
  require(v.is_object()); auto out=saved(db);
  if (!v.contains("revision") || v["revision"]!=out["revision"]) throw RequestError(409,"cartChanged");
  for (const char *key:{"company","email","address","vatId"}) {
    require(v.contains(key) && stringField(v.at(key),std::string(key)=="address"?600:254,std::string(key)=="address"));
    out[key]=v.at(key);
  }
  require(out["email"]=="" || std::regex_match(out["email"].get<std::string>(),std::regex(R"([^\s@]+@[^\s@]+\.[^\s@]+)")));
  require(v.contains("currency")&&v.contains("selling")&&v["selling"].is_boolean()&&v.contains("taxMode"));
  out["selling"]=v["selling"];
  if(v.contains("currencies")){
    require(v["currencies"].is_array()&&!v["currencies"].empty()&&v["currencies"].size()<=currency::supported().size(),"field.currencies");
    out["currencies"]=Json::array();std::set<std::string> seen;
    for(const auto &iso:v["currencies"]){require(seen.insert(currency(iso)).second,"field.currencies");out["currencies"].push_back(iso);}
  }
  out["currency"]=enabledCurrency(out,v["currency"]);
  require(v["taxMode"]=="unset" || v["taxMode"]=="small_business" || v["taxMode"]=="inclusive_vat");
  out["taxMode"]=v["taxMode"];
  if(v.contains("taxClasses")){
    require(v["taxClasses"].is_array()&&!v["taxClasses"].empty()&&v["taxClasses"].size()<=20,"field.taxClasses");
    out["taxClasses"]=Json::array();std::set<std::string> ids;
    for(const auto &c:v["taxClasses"]){
      require(c.is_object()&&c.contains("id")&&stringField(c["id"],40)&&std::regex_match(c["id"].get<std::string>(),std::regex("[a-z][a-z0-9-]{0,39}"))&&ids.insert(c["id"]).second,"field.taxClasses");
      require(c.contains("labels")&&c["labels"].is_object()&&c.contains("rateBps"),"field.taxClasses");Json labels=Json::object();
      for(const auto &l:locales){require(c["labels"].contains(l)&&stringField(c["labels"][l],60)&&present(c["labels"][l]),"field.taxClasses");labels[l]=c["labels"][l];}
      out["taxClasses"].push_back({{"id",c["id"]},{"labels",labels},{"rateBps",cents(c["rateBps"],10000)}});
    }
    Query used(db,"SELECT DISTINCT json_extract(data,'$.taxClass') FROM records WHERE collection='products' AND json_extract(data,'$.taxClass') IS NOT NULL");
    while(used.row()) if(!ids.contains(used.text(0))) throw RequestError(409,"taxClassInUse");
  } else if(v.contains("taxRateBps"))
    out["taxClasses"][0]["rateBps"]=cents(v["taxRateBps"],10000);
  for(const auto &c:out["taxClasses"]) require(out["taxMode"]=="inclusive_vat" || c["rateBps"]==0,"field.taxRateBps");
  out["taxRateBps"]=out["taxClasses"][0]["rateBps"];
  if(v.contains("content")){
    // Editable storefront copy. Each key overrides the message of the same name;
    // an empty text falls back to the built-in translation.
    static const std::vector<std::pair<std::string,size_t>> keys{{"heroSmall",80},{"heroTitle",80},{"heroItalic",80},
      {"heroText",400},{"footerLine",200},{"contactIntro",1000}};
    require(v["content"].is_object(),"field.content");
    out["content"]=Json::object();
    for(const auto &[key,max]:keys){
      if(!v["content"].contains(key)) continue;
      const auto &texts=v["content"][key];require(texts.is_object(),"field.content");
      for(const auto &l:locales) if(texts.contains(l)){
        require(stringField(texts[l],max,key=="contactIntro"||key=="heroText"),"field.content");
        if(present(texts[l].get<std::string>())) out["content"][key][l]=texts[l];
      }
    }
    if(v["content"].contains("heroImage") && v["content"]["heroImage"]!=""){
      require(stringField(v["content"]["heroImage"],100)&&std::regex_match(v["content"]["heroImage"].get<std::string>(),
        std::regex(R"(/(img/[a-z0-9-]+\.webp|media/[a-f0-9-]{32,36}\.(png|jpeg|webp)))")),"field.content");
      out["content"]["heroImage"]=v["content"]["heroImage"];
    }
    for(auto &[key,value]:v["content"].items())
      require(key=="heroImage"||std::any_of(keys.begin(),keys.end(),[&](const auto &k){return k.first==key;}),"field.content");
  }
  if(v.contains("downloads")){
    require(v["downloads"].is_object()&&v["downloads"].contains("days")&&v["downloads"].contains("limit"),"field.downloads");
    out["downloads"]={{"days",cents(v["downloads"]["days"],365)},{"limit",cents(v["downloads"]["limit"],100)}};
    require(out["downloads"]["days"]>0&&out["downloads"]["limit"]>0,"field.downloads");
  }
  require(v.contains("countries") && v.at("countries").is_array() && v["countries"].size()<=100);
  out["countries"]=Json::array();std::set<std::string> countries;
  for(const auto &code:v["countries"]){require(country(code)&&countries.insert(code).second);out["countries"].push_back(code);}
  require(v.contains("shippingCents") && v["shippingCents"].is_object());
  out["shippingCents"]=Json::object();
  for(const auto &iso:out["currencies"]) {const auto code=iso.get<std::string>();out["shippingCents"][code]=v["shippingCents"].contains(code)?cents(v["shippingCents"][code],1000000):0;}
  require(v.contains("categories")&&v["categories"].is_array()&&!v["categories"].empty()&&v["categories"].size()<=50);
  out["categories"]=Json::array();std::set<std::string> ids;
  for(const auto &cat:v["categories"]){
    require(cat.is_object()&&cat.contains("id")&&stringField(cat["id"],60)&&std::regex_match(cat["id"].get<std::string>(),std::regex("[a-z][a-z0-9-]{0,59}"))&&ids.insert(cat["id"]).second);
    require(cat.contains("labels")&&cat["labels"].is_object());Json labels=Json::object();
    for(const auto &l:locales){require(cat["labels"].contains(l)&&stringField(cat["labels"][l],90)&&present(cat["labels"][l]));labels[l]=cat["labels"][l];}
    Json entry={{"id",cat["id"]},{"labels",labels}};
    // An optional introduction per language, shown on the category page and as its search description.
    if(cat.contains("descriptions")){
      require(cat["descriptions"].is_object(),"field.description");Json texts=Json::object();
      for(const auto &[l,text]:cat["descriptions"].items()){
        require(std::find(locales.begin(),locales.end(),l)!=locales.end()&&stringField(text,600,true),"field.description");
        if(present(text.get<std::string>())) texts[l]=text;
      }
      if(!texts.empty()) entry["descriptions"]=texts;
    }
    out["categories"].push_back(std::move(entry));
  }
  Query used(db,"SELECT DISTINCT json_extract(data,'$.category') FROM records WHERE collection='products'");
  while(used.row()) if(!ids.contains(used.text(0))) throw RequestError(409,"categoryInUse");
  require(v.contains("legal")&&v["legal"].is_object());
  for(const char *key:{"imprint","terms","privacy","cookies"}){
    require(v["legal"].contains(key)&&v["legal"][key].is_object());
    out["legal"][key]=Json::object();
    for(const auto &l:locales){const auto &doc=v["legal"][key];if(!doc.contains(l))continue;
      require(stringField(doc[l],8000,true));out["legal"][key][l]=doc[l];}
  }
  // Static pages such as "About us" or "Shipping and returns". Each has a
  // URL identifier, a title and text per language, and can be a draft or
  // linked in the footer. Legal pages stay under "legal".
  if(v.contains("pages")){
    require(v["pages"].is_array()&&v["pages"].size()<=30,"field.pages");
    out["pages"]=Json::array();std::set<std::string> pageIds;
    for(const auto &page:v["pages"]){
      require(page.is_object()&&page.contains("id")&&stringField(page["id"],60)&&
              std::regex_match(page["id"].get<std::string>(),std::regex("[a-z][a-z0-9-]{0,59}"))&&pageIds.insert(page["id"]).second,"field.pages");
      require(page.contains("title")&&page["title"].is_object()&&page.contains("body")&&page["body"].is_object(),"field.pages");
      const auto flag=[&](const char *key){
        if(!page.contains(key)) return false;
        require(page.at(key).is_boolean(),"field.pages");
        return page.at(key).get<bool>();
      };
      Json entry={{"id",page["id"]},{"title",Json::object()},{"body",Json::object()},
                  {"published",flag("published")},{"footer",flag("footer")}};
      for(const auto &l:locales){
        if(page["title"].contains(l)){require(stringField(page["title"][l],120),"field.pages");if(present(page["title"][l].get<std::string>()))entry["title"][l]=page["title"][l];}
        if(page["body"].contains(l)){require(stringField(page["body"][l],20000,true),"field.pages");if(present(page["body"][l].get<std::string>()))entry["body"][l]=page["body"][l];}
      }
      for(const auto &[key,value]:page.items()) require(key=="id"||key=="title"||key=="body"||key=="published"||key=="footer","field.pages");
      // A published page needs a title in at least one language.
      require(!entry["published"].get<bool>()||!entry["title"].empty(),"field.pages");
      out["pages"].push_back(std::move(entry));
    }
  }
  require(!out["selling"].get<bool>() || ready(out),"merchantIncomplete");
  out["revision"]=randomHex(12);
  Query(db,"UPDATE records SET data=? WHERE collection='settings' AND id='merchant'",{out.dump()}).row();
  return settings(db,pay);
}
Json runtime(const App &app,const stripe::Configuration &pay) {
  return {{"stripe",pay.live?"live":pay.enabled?"test":"off"},{"smtp",app.settings.contains("smtp")&&app.settings.at("smtp").is_object()},
    {"database","SQLite"},{"storage",app.data.string()},
    {"imageNormalization",app.imageNormalization}};
}
Json address(const Json &v) {
  require(v.is_object(),"field.address");Json out=Json::object();
  for(const auto &[key,max]:std::vector<std::pair<std::string,int>>{{"name",100},{"street",150},{"city",90},{"postal",14},{"country",2}}){
    require(v.contains(key)&&stringField(v.at(key),max)&&present(v.at(key)),"field.address");out[key]=v.at(key);
  }
  require(country(out["country"]),"field.country");return out;
}
std::string preferred(sqlite3 *db,const std::string &owner,const Json &s) {
  Query q(db,"SELECT iso FROM shop_currency WHERE owner=?",{owner});return q.row()?q.text(0):s.value("currency","EUR");
}
void setPreferred(sqlite3 *db,const std::string &owner,const std::string &iso) {
  Query(db,"INSERT INTO shop_currency VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET iso=excluded.iso",{owner,iso}).row();
}
Json listVouchers(sqlite3 *db,bool live) {
  Query q(db,"SELECT id,last4,currency,issued,remaining,active FROM merchant_vouchers WHERE live=? ORDER BY rowid DESC LIMIT 200",{live?"1":"0"});
  auto rows=Json::array();while(q.row()) rows.push_back(voucherRow(q));return rows;
}
Json issue(sqlite3 *db,const Vault &vault,const std::string &owner,const Json &v,bool live) {
  require(v.contains("key")&&stringField(v["key"],36)&&std::regex_match(v["key"].get<std::string>(),std::regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")));
  require(v.contains("value")&&v.contains("currency"));const auto iso=currency(v["currency"]);int amount=cents(v["value"]);require(amount>0);
  const auto key=v["key"].get<std::string>();
  auto code=canonicalCode(displayCode(vault.index("riegelwerk.voucher.issue.v1",owner+"/"+key)));
  const auto digest=vault.index("riegelwerk.voucher.lookup.v1",code);
  Query(db,"INSERT INTO merchant_vouchers VALUES(?,?,?,?,?,?,1,?,?,?) ON CONFLICT(issuer,request_key) DO NOTHING",
    {randomHex(12),digest,code.substr(code.size()-4),iso,std::to_string(amount),std::to_string(amount),live?"1":"0",owner,key}).row();
  Query q(db,"SELECT id,last4,currency,issued,remaining,active,live FROM merchant_vouchers WHERE issuer=? AND request_key=?",{owner,key});
  if(!q.row() || q.text(2)!=iso || sqlite3_column_int(q.s,3)!=amount || bool(sqlite3_column_int(q.s,6))!=live)throw RequestError(409,"keyConflict");
  auto out=voucherRow(q);out["code"]=code;return out;
}
Json disable(sqlite3 *db,const Json &v,bool live) {
  require(v.contains("id")&&stringField(v["id"],32));Query(db,"UPDATE merchant_vouchers SET active=0 WHERE id=? AND live=?",{v["id"],live?"1":"0"}).row();
  if(!sqlite3_changes(db)) throw RequestError(404,"missing");return true;
}
Json lines(sqlite3 *db,const std::string &owner,const std::string &iso) {
  Query q(db,"SELECT b.product,b.qty,r.data FROM basket b LEFT JOIN records r ON r.collection='products' AND r.id=b.product WHERE owner=? ORDER BY product",{owner});
  auto out=Json::array();while(q.row()){
    if(q.text(2).empty()) throw RequestError(409,"cartChanged");
    auto p=Json::parse(q.text(2));const auto price=currency::price(p,iso);
    if(!p.value("active",false)||!price) throw RequestError(409,"unavailable");
    Json line={{"id",q.text(0)},{"qty",sqlite3_column_int(q.s,1)},{"price",*price},{"kind",p.at("kind")},{"name",p.at("name")},{"image",p.at("image")},{"type",p.value("type","physical")}};
    if(p.contains("taxClass")) line["taxClass"]=p["taxClass"];
    out.push_back(std::move(line));
  }
  return out;
}
Quote quote(sqlite3 *db,const Vault &vault,const Json &s,const Json &v,const Json &rows,const std::string &iso,bool live,const std::string &account) {
  if(rows.empty()) throw RequestError(409,"emptyCart");
  int64_t subtotal=0;for(const auto &p:rows){subtotal+=int64_t(cents(p.at("price"),10000000))*cents(p.at("qty"),99);if(subtotal>99999999)throw RequestError(400,"paymentAmount");}
  const bool physical=std::any_of(rows.begin(),rows.end(),[](const Json &p){return p.value("type","physical")!="digital";});
  const int minimum=currency::minimum(iso);
  auto shipping=physical?cents(s.at("shippingCents").value(iso,Json(0))):0;const auto gross=subtotal+shipping;
  if(gross>99999999)throw RequestError(400,"paymentAmount");
  require(!v.contains("voucher")||stringField(v["voucher"],80),"voucherInvalid");
  auto code=v.value("voucher","");int64_t applied=0;std::string vid;
  if(!code.empty()){
    const auto digest=vault.index("riegelwerk.voucher.lookup.v1",canonicalCode(code));
    Query balance(db,"SELECT id,remaining,issuer FROM merchant_vouchers WHERE digest=? AND currency=? AND live=? AND active=1 AND remaining>0",{digest,iso,live?"1":"0"});
    if(!balance.row() || (balance.text(2).starts_with("demo:") && balance.text(2)!="demo:"+account+":"+iso)) throw RequestError(409,"voucherInvalid");
    vid=balance.text(0);applied=std::min<int64_t>(gross,sqlite3_column_int64(balance.s,1));
    if(gross>applied && gross-applied<minimum) applied=std::max<int64_t>(0,gross-minimum);
  }
  if(s.value("mode","demo")!="demo" && gross-applied>0 && gross-applied<minimum)throw RequestError(400,"paymentAmount");
  // Prices include VAT. Each line carries its product's tax class; shipping
  // uses the first (standard) class. Value vouchers are multi-purpose
  // vouchers, a means of payment: they do not reduce the taxable amount.
  const bool vat=s.at("taxMode")=="inclusive_vat";
  std::map<std::string,int64_t> bases;
  for(const auto &p:rows) bases[taxClassOf(s,p)]+=int64_t(p.at("price").get<int>())*p.at("qty").get<int>();
  if(shipping) bases[s.at("taxClasses")[0].at("id")]+=shipping;
  Json taxes=Json::array();int64_t tax=0;
  for(const auto &c:s.at("taxClasses")){
    const auto id=c.at("id").get<std::string>();
    if(!bases.contains(id)) continue;
    const int rate=vat?c.at("rateBps").get<int>():0;
    const int64_t amount=(bases[id]*rate+(10000+rate)/2)/(10000+rate);
    tax+=amount;
    taxes.push_back({{"class",id},{"rateBps",rate},{"gross",bases[id]},{"tax",amount}});
  }
  return {{{"currency",iso},{"subtotal",subtotal},{"shipping",shipping},{"gross",gross},{"discount",applied},{"total",gross-applied},{"tax",tax},{"taxes",taxes},{"taxMode",s.at("taxMode")},{"taxRateBps",s.at("taxClasses")[0].value("rateBps",0)}},vid};
}
void reserve(sqlite3 *db,const Quote &q,const std::string &id,bool settled) {
  auto amount=q.amounts["discount"].get<int>(); if(!amount)return;
  Query(db,"UPDATE merchant_vouchers SET remaining=remaining-CAST(? AS INTEGER) WHERE id=? AND active=1 AND remaining>=CAST(? AS INTEGER)",{std::to_string(amount),q.voucherId,std::to_string(amount)}).row();
  if(sqlite3_changes(db)!=1)throw RequestError(409,"voucherInvalid");
  Query(db,"INSERT INTO voucher_holds VALUES(?,?,?,?,unixepoch()+1800)",{id,q.voucherId,std::to_string(amount),settled?"captured":"reserved"}).row();
}
bool reserved(sqlite3 *db,const std::string &id){
  Query q(db,"SELECT 1 FROM voucher_holds WHERE purchase=? AND state='reserved'",{id});return q.row();
}
void release(sqlite3 *db,const std::string &id){
  inventory::release(db,id);
  if(!reserved(db,id))return;
  Query(db,"UPDATE merchant_vouchers SET remaining=remaining+(SELECT amount FROM voucher_holds WHERE purchase=?) WHERE id=(SELECT voucher FROM voucher_holds WHERE purchase=?)",{id,id}).row();
  Query(db,"UPDATE voucher_holds SET state='released' WHERE purchase=? AND state='reserved'",{id}).row();
  Query(db,"UPDATE stripe_payments SET state='canceled' WHERE purchase=? AND state!='paid'",{id}).row();
}
void capture(sqlite3 *db,const std::string &id){
  Query(db,"UPDATE voucher_holds SET state='captured' WHERE purchase=? AND state='reserved'",{id}).row();
}
void reap(sqlite3 *db){
  Query q(db,"SELECT v.purchase FROM voucher_holds v JOIN stripe_payments s ON s.purchase=v.purchase WHERE v.state='reserved' AND v.expires<=unixepoch() AND s.attempt IS NULL AND s.state='pending' LIMIT 100");
  std::vector<std::string> expired;while(q.row())expired.push_back(q.text(0));for(const auto &id:expired)release(db,id);
}
void reapExpired(Connection &c) {
  bool due=false;
  {
    Query probe(c.db,"SELECT 1 FROM voucher_holds v JOIN stripe_payments s ON s.purchase=v.purchase WHERE v.state='reserved' AND v.expires<=unixepoch() AND s.attempt IS NULL AND s.state='pending' LIMIT 1");
    due=probe.row();
  }
  if(due){Transaction tx(c);reap(c.db);tx.commit();}
}

}
