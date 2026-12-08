#pragma once
#include "language.hpp"
#include <functional>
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
// Verifies and applies a Stripe event. paid runs in the same transaction when
// an order becomes paid.
void webhook(Connection &, const Configuration &, const Vault &, const std::string &raw,
             const std::string &signature, const std::function<void(sqlite3 *, const std::string &)> &paid);
// Ends an open Checkout Session so it can no longer be paid. False when it
// was already completed.
bool expire(const Configuration &, const std::string &session);
// Refunds part or all of a settled payment. Looks up the payment intent from
// the session when it is not known yet. Returns Stripe's refund status.
std::string refund(const Configuration &, const std::string &session, std::string &intent,
                   const std::string &refundId, const std::string &order, int64_t amount);
} // namespace stripe
} // namespace rgl
