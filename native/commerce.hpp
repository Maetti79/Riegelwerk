#pragma once
#include "sql.hpp"
#include "stripe.hpp"
namespace rgl {
class App;
class Vault;
namespace commerce {
void initialize(Connection &, const Json &defaults);
Json settings(sqlite3 *, const stripe::Configuration &);
Json saveSettings(sqlite3 *, const Json &, const stripe::Configuration &);
Json storefrontSettings(sqlite3 *, const stripe::Configuration &, const std::string &page, const std::string &lang,const std::string &param={});
Json runtime(const App &, const stripe::Configuration &);
Json address(const Json &);
std::string currency(const Json &);
// A supported currency that the merchant has enabled.
std::string enabledCurrency(const Json &settings, const Json &);
std::string preferred(sqlite3 *, const std::string &owner, const Json &settings);
void setPreferred(sqlite3 *, const std::string &owner, const std::string &iso);
Json issue(sqlite3 *, const Vault &, const std::string &owner, const Json &, bool live);
Json listVouchers(sqlite3 *, bool live);
Json disable(sqlite3 *, const Json &, bool live);
Json lines(sqlite3 *, const std::string &owner, const std::string &iso);
struct Quote { Json amounts; std::string voucherId; };
Quote quote(sqlite3 *, const Vault &, const Json &settings, const Json &input, const Json &lines, const std::string &iso, bool live, const std::string &account);
void reserve(sqlite3 *, const Quote &, const std::string &id, bool settled);
void release(sqlite3 *, const std::string &id);
void capture(sqlite3 *, const std::string &id);
bool reserved(sqlite3 *, const std::string &id);
void reap(sqlite3 *);
void reapExpired(Connection &);
}
}
