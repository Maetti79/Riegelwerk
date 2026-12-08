#pragma once
#include "language.hpp"
#include <filesystem>
#include <memory>
#include <openssl/evp.h>

namespace rgl {
class Vault {
  std::filesystem::path dir;
  std::string active;
  std::vector<unsigned char> searchKey;
  std::map<std::string, std::shared_ptr<EVP_PKEY>> keys;

public:
  explicit Vault(const std::filesystem::path &);
  ~Vault();
  static void initialize(const std::filesystem::path &, bool rotate);
  std::string index(const std::string &purpose, const std::string &value) const;
  Json seal(const std::string &context, const Json &value) const;
  Json open(const std::string &context, const Json &envelope) const;
};
std::string randomHex(size_t bytes);
std::string tokenHash(const std::string &);
std::string hashPassword(const std::string &);
bool verifyPassword(const std::string &, const std::string &);
// Vault context of an account's encrypted contact details.
inline std::string contactKey(const std::string &account) {
  return "formwerk/account/" + account + "/contact/v1";
}
} // namespace rgl
