#pragma once
#include "sql.hpp"
#include "language.hpp"

// Stock levels and digital deliveries for orders.
//
// A product with an integer "stock" is limited; without one it is unlimited.
// Placing an order reserves stock in the same transaction. A payment that
// expires or is canceled returns it; a settled order keeps it.
//
// Digital products ("type": "digital") reference an uploaded file. Each
// digital line of an order gets a download grant. The grant becomes usable
// when the order is settled and allows a limited number of downloads for a
// limited number of days, both set in the merchant settings.
namespace rgl::inventory {
void initialize(Connection &);
// Returns true when any stock level changed, so the caller can publish a
// new catalog revision.
bool reserve(sqlite3 *, const std::string &purchase, const Json &lines);
void release(sqlite3 *, const std::string &purchase);
// Marks reserved stock as sold and activates the download grants.
void settle(sqlite3 *, const std::string &purchase, const Json &downloadPolicy);
// Puts sold stock back after a cancellation or return. True when a stock
// level changed.
bool restock(sqlite3 *, const std::string &purchase);
// Ends the download grants of an order.
void revoke(sqlite3 *, const std::string &purchase);
// Active grants of one customer, newest first.
Json downloads(sqlite3 *, const std::string &owner);
} // namespace rgl::inventory
