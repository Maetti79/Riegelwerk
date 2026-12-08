#pragma once
#include "language.hpp"
#include <sqlite3.h>

namespace rgl {
class Connection;
class Vault;
namespace stripe {
struct Configuration {
  bool enabled = false, live = false;
  std::string secret, signingSecret, origin;
};
Configuration configuration(const Json &settings);
void initialize(Connection &);
void record(sqlite3 *, const Configuration &, const std::string &order,
            const Json &total, bool voucherPaid=false,
            const std::string &currency="EUR");
Json status(sqlite3 *, const std::string &owner, const std::string &order);
Json checkout(Connection &, const Configuration &, const Vault &,
              const std::string &owner, const std::string &order);
void requireSettled(sqlite3 *, const std::string &order);
} // namespace stripe
} // namespace rgl
