#include "app.hpp"
#include "vault.hpp"
#include <fcntl.h>
#include <openssl/evp.h>
#include <regex>
#include <sys/stat.h>
#include <unistd.h>

namespace rgl {
// Operators can update their service environment independently of the executable.
const char *settingEnvironment(const char *name) {
  if (const char *current = std::getenv(name)) return current;
  const std::string key(name);
  if (!key.starts_with("RGL_")) return nullptr;
  return std::getenv(("WA_" + key.substr(4)).c_str());
}
Json privateSettings() {
  auto *path = settingEnvironment("RGL_CONFIG");
  if (!path || !*path)
    return Json::object();
  int fd = open(path, O_RDONLY | O_NOFOLLOW | O_CLOEXEC);
  struct stat st{};
  if (fd < 0 || fstat(fd, &st) || !S_ISREG(st.st_mode) ||
      st.st_uid != geteuid() || (st.st_mode & 0077) || st.st_size <= 0 ||
      st.st_size > 65536) {
    if (fd >= 0)
      close(fd);
    throw std::runtime_error(
        "Private configuration must be an owner-only regular file");
  }
  std::string bytes(st.st_size, 0);
  size_t n = 0;
  while (n < bytes.size()) {
    auto k = read(fd, bytes.data() + n, bytes.size() - n);
    if (k <= 0)
      break;
    n += k;
  }
  close(fd);
  auto s = Json::parse(bytes, nullptr, false);
  if (!s.is_object() ||
      !std::regex_match(s.value("appSecret", ""), std::regex("[0-9a-f]{64}")))
    throw std::runtime_error("Invalid private configuration");
  return s;
}
void initSettings(const fs::path &path) {
  auto dir = fs::absolute(path).parent_path();
  Json s = {
      {"appSecret", randomHex(32)},
      {"keyDirectory", (dir / "keys").string()},
      {"database", {{"driver", "sqlite"}, {"directory", "/uploads/private"}}},
      {"publicOrigin", ""},
      {"services", Json::object()},
      {"invoice",
       {{"issuer", "Riegelwerk Demo"},
        {"address", ""},
        {"taxId", ""},
        {"currency", "EUR"}}},
      {"stripe", nullptr},
      {"smtp", nullptr}};
  auto bytes = s.dump(2) + "\n";
  int fd = open(path.c_str(),
                O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0600);
  if (fd < 0)
    throw std::runtime_error("Cannot create new private configuration");
  auto n = write(fd, bytes.data(), bytes.size());
  bool good = n == ssize_t(bytes.size()) && !fsync(fd);
  close(fd);
  if (!good) {
    unlink(path.c_str());
    throw std::runtime_error("Cannot save configuration");
  }
}
std::string App::sessionIndex(const std::string &token) const {
  if (settings.empty())
    return tokenHash(token);
  auto secret = settings.at("appSecret").get<std::string>();
  unsigned char bytes[32];
  size_t len = 0;
  auto data = "session/v1/" + token;
  if (!EVP_Q_mac(nullptr, "HMAC", nullptr, "SHA256", nullptr, secret.data(),
                 secret.size(),
                 reinterpret_cast<const unsigned char *>(data.data()),
                 data.size(), bytes, 32, &len) ||
      len != 32)
    throw std::runtime_error("Session verification unavailable");
  return tokenHash(std::string(reinterpret_cast<char *>(bytes), len));
}
} // namespace rgl
