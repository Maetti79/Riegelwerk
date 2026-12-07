#pragma once
#include "language.hpp"
#include <sqlite3.h>
namespace rgl {
void pageProducts(sqlite3 *db, const Json &route, const Json &query,
                  const Json &messages, const std::string &owner, Json &state);
}
