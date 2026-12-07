#pragma once
#include "language.hpp"
#include <deque>
#include <mutex>
#include <sqlite3.h>
#include <unordered_map>

namespace rgl {
class Vault;

// Only the authenticated reporting capabilities use this cache. Customer details
// and order values stay encrypted in SQLite. An envelope change invalidates its entry.
class AdminReports {
  struct Entry { std::string digest; Json summary; };
  std::mutex mutex;
  std::unordered_map<std::string, Entry> cache;
  std::deque<std::string> age;
  Json summary(const Vault &, const std::string &key, const std::string &encrypted, bool order);
public:
  Json read(sqlite3 *, const Vault &, const std::string &name, const Json &input,
            bool liveOnly = false);
};
} // namespace rgl
