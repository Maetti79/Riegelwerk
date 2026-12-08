#pragma once
#include "language.hpp"
#include <optional>
#include <string>
#include <vector>

// Currencies the shop can sell in. EUR uses the product field "price", USD
// "usdPrice" (both predate this list); every other currency reads
// "prices.<ISO>". All amounts are integer minor units (cents).
namespace rgl::currency {
const std::vector<std::string> &supported();
bool known(const std::string &iso);
// Stripe's smallest chargeable amount in minor units.
int minimum(const std::string &iso);
// JSON path of a product's price, for SQLite json_extract.
std::string path(const std::string &iso);
std::optional<int64_t> price(const Json &product, const std::string &iso);
// Symbol for invoices and server-rendered prices; the code where no symbol is common.
std::string symbol(const std::string &iso, const std::string &language);
} // namespace rgl::currency
