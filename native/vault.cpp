#include "vault.hpp"
#include <argon2.h>
#include <array>
#include <cerrno>
#include <fcntl.h>
#include <fstream>
#include <openssl/kdf.h>
#include <openssl/pem.h>
#include <openssl/rand.h>
#include <regex>
#include <semaphore>
#include <sys/file.h>
#include <sys/stat.h>
#include <unistd.h>

namespace rgl {
namespace fs = std::filesystem;
namespace {
using Bytes = std::vector<unsigned char>;
template <class T, void (*F)(T *)> using Ptr = std::unique_ptr<T, decltype(F)>;
void require(bool ok) {
  if (!ok)
    throw std::runtime_error("Cryptographic operation failed");
}
Bytes random(size_t n) {
  Bytes b(n);
  require(RAND_priv_bytes(b.data(), n) == 1);
  return b;
}
std::string hex(const unsigned char *b, size_t n) {
  const char *h = "0123456789abcdef";
  std::string out;
  out.reserve(n * 2);
  for (size_t i = 0; i < n; ++i) {
    out += h[b[i] >> 4];
    out += h[b[i] & 15];
  }
  return out;
}
std::string encode(const Bytes &b) { return hex(b.data(), b.size()); }
Bytes decode(const std::string &s, size_t maximum) {
  if (s.size() % 2 || s.size() / 2 > maximum)
    throw std::runtime_error("Invalid encrypted field");
  Bytes b;
  b.reserve(s.size() / 2);
  auto digit = [](char c) {
    if (c >= '0' && c <= '9')
      return c - '0';
    if (c >= 'a' && c <= 'f')
      return c - 'a' + 10;
    throw std::runtime_error("Invalid encrypted field");
  };
  for (size_t i = 0; i < s.size(); i += 2)
    b.push_back((digit(s[i]) << 4) | digit(s[i + 1]));
  return b;
}
struct Secret {
  std::array<unsigned char, 32> bytes{};
  ~Secret() { OPENSSL_cleanse(bytes.data(), bytes.size()); }
};
void derive(const Secret &shared, Secret &key, const std::string &aad) {
  Ptr<EVP_PKEY_CTX, EVP_PKEY_CTX_free> ctx(
      EVP_PKEY_CTX_new_id(EVP_PKEY_HKDF, nullptr), EVP_PKEY_CTX_free);
  require(ctx && EVP_PKEY_derive_init(ctx.get()) == 1 &&
          EVP_PKEY_CTX_set_hkdf_md(ctx.get(), EVP_sha384()) == 1 &&
          EVP_PKEY_CTX_set1_hkdf_key(ctx.get(), shared.bytes.data(), 32) == 1 &&
          EVP_PKEY_CTX_add1_hkdf_info(
              ctx.get(), reinterpret_cast<const unsigned char *>(aad.data()),
              aad.size()) == 1);
  size_t n = 32;
  require(EVP_PKEY_derive(ctx.get(), key.bytes.data(), &n) == 1 && n == 32);
}
void writePrivate(const fs::path &path, const std::string &data) {
  int fd = ::open(path.c_str(),
                  O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
  if (fd < 0)
    throw std::runtime_error("Cannot create private key file");
  size_t n = 0;
  while (n < data.size()) {
    auto wrote = write(fd, data.data() + n, data.size() - n);
    if (wrote < 0 && errno == EINTR)
      continue;
    if (wrote <= 0)
      break;
    n += wrote;
  }
  bool ok = n == data.size() && fsync(fd) == 0;
  int closed = close(fd);
  if (!ok || closed) {
    unlink(path.c_str());
    throw std::runtime_error("Cannot persist key");
  }
}
void privatePath(const fs::path &p, bool directory = false) {
  struct stat s{};
  if (lstat(p.c_str(), &s) != 0 || s.st_uid != geteuid() ||
      (s.st_mode & 0077) ||
      !(directory ? S_ISDIR(s.st_mode) : S_ISREG(s.st_mode)))
    throw std::runtime_error(
        "Key path must be owner-only and owned by the service account");
}
struct HashSlot {
  static inline std::counting_semaphore<2> slots{2};
  HashSlot() {
    if (!slots.try_acquire())
      throw RequestError(429, "busy");
  }
  ~HashSlot() { slots.release(); }
};
} // namespace
std::string randomHex(size_t bytes) { return encode(random(bytes)); }
std::string tokenHash(const std::string &token) {
  unsigned char digest[32];
  size_t n = 0;
  require(EVP_Q_digest(nullptr, "SHA256", nullptr, token.data(), token.size(),
                       digest, &n) == 1 &&
          n == 32);
  return hex(digest, n);
}
std::string hashPassword(const std::string &pwd) {
  HashSlot slot;
  auto salt = random(16);
  std::array<char, 256> encoded{};
  require(argon2id_hash_encoded(3, 65536, 4, pwd.data(), pwd.size(),
                                salt.data(), salt.size(), 32, encoded.data(),
                                encoded.size()) == ARGON2_OK);
  return encoded.data();
}
bool verifyPassword(const std::string &pwd, const std::string &encoded) {
  HashSlot slot;
  return argon2id_verify(encoded.c_str(), pwd.data(), pwd.size()) == ARGON2_OK;
}
void Vault::initialize(const fs::path &dir, bool rotate) {
  if (!rotate && mkdir(dir.c_str(), 0700) != 0)
    throw std::runtime_error("Use a new directory for the key store");
  privatePath(dir, true);
  int lockfd = ::open(dir.c_str(), O_DIRECTORY | O_RDONLY | O_CLOEXEC);
  if (lockfd < 0)
    throw std::runtime_error("Cannot open key store");
  struct File {
    int fd;
    ~File() { close(fd); }
  } lock{lockfd};
  if (flock(lockfd, LOCK_EX) != 0)
    throw std::runtime_error("Cannot lock key store");
  if (rotate) {
    privatePath(dir / "active");
    privatePath(dir / "index.key");
  } else
    writePrivate(dir / "index.key", randomHex(32));
  Ptr<EVP_PKEY_CTX, EVP_PKEY_CTX_free> gen(
      EVP_PKEY_CTX_new_from_name(nullptr, "ML-KEM-768", nullptr),
      EVP_PKEY_CTX_free);
  EVP_PKEY *generated = nullptr;
  require(gen && EVP_PKEY_keygen_init(gen.get()) == 1 &&
          EVP_PKEY_generate(gen.get(), &generated) == 1);
  Ptr<EVP_PKEY, EVP_PKEY_free> key(generated, EVP_PKEY_free);
  require(bool(key));
  std::unique_ptr<BIO, decltype(&BIO_free)> bio(BIO_new(BIO_s_mem()), BIO_free);
  require(bio && PEM_write_bio_PrivateKey(bio.get(), key.get(), nullptr,
                                          nullptr, 0, nullptr, nullptr) == 1);
  char *data;
  long length = BIO_get_mem_data(bio.get(), &data);
  require(length > 0);
  std::string kid = randomHex(12);
  writePrivate(dir / (kid + ".pem"), std::string(data, length));
  auto tmp = dir / ("active-" + kid);
  writePrivate(tmp, kid);
  fs::rename(tmp, dir / "active");
  require(fsync(lockfd) == 0);
}
Vault::Vault(const fs::path &directory) : dir(directory) {
  privatePath(dir, true);
  privatePath(dir / "active");
  privatePath(dir / "index.key");
  active = readText(dir / "active", 128);
  searchKey = decode(readText(dir / "index.key", 64), 32);
  require(searchKey.size() == 32);
  const std::regex keyFile("[a-f0-9]{24}\\.pem");
  for (auto &file : fs::directory_iterator(dir)) {
    if (!std::regex_match(file.path().filename().string(), keyFile))
      continue;
    privatePath(file);
    std::unique_ptr<BIO, decltype(&BIO_free)> bio(
        BIO_new_file(file.path().c_str(), "r"), BIO_free);
    EVP_PKEY *k =
        bio ? PEM_read_bio_PrivateKey(bio.get(), nullptr, nullptr, nullptr)
            : nullptr;
    std::shared_ptr<EVP_PKEY> key(k, EVP_PKEY_free);
    require(key && EVP_PKEY_is_a(k, "ML-KEM-768"));
    keys.emplace(file.path().stem().string(), std::move(key));
  }
  require(keys.contains(active));
}
Vault::~Vault() { OPENSSL_cleanse(searchKey.data(), searchKey.size()); }
std::string Vault::index(const std::string &purpose,
                         const std::string &value) const {
  auto input = Json::array({purpose, value}).dump();
  unsigned char result[32];
  size_t size = 0;
  require(EVP_Q_mac(nullptr, "HMAC", nullptr, "SHA256", nullptr,
                    searchKey.data(), searchKey.size(),
                    reinterpret_cast<const unsigned char *>(input.data()),
                    input.size(), result, sizeof(result), &size) &&
          size == 32);
  return hex(result, size);
}
Json Vault::seal(const std::string &context, const Json &value) const {
  auto aad = Json::array({"wa-field-v1", active, context}).dump();
  auto plain = value.dump();
  Secret shared, key;
  Bytes kem(1088), iv = random(12), tag(16), ct(plain.size() + 16);
  size_t nk = kem.size(), ns = 32;
  Ptr<EVP_PKEY_CTX, EVP_PKEY_CTX_free> k(
      EVP_PKEY_CTX_new_from_pkey(nullptr, keys.at(active).get(), nullptr),
      EVP_PKEY_CTX_free);
  require(k && EVP_PKEY_encapsulate_init(k.get(), nullptr) == 1 &&
          EVP_PKEY_encapsulate(k.get(), kem.data(), &nk, shared.bytes.data(),
                               &ns) == 1 &&
          nk == kem.size() && ns == 32);
  derive(shared, key, aad);
  Ptr<EVP_CIPHER_CTX, EVP_CIPHER_CTX_free> c(EVP_CIPHER_CTX_new(),
                                             EVP_CIPHER_CTX_free);
  int n = 0, n2 = 0;
  require(
      c &&
      EVP_EncryptInit_ex2(c.get(), EVP_aes_256_gcm(), key.bytes.data(),
                          iv.data(), nullptr) == 1 &&
      EVP_EncryptUpdate(c.get(), nullptr, &n,
                        reinterpret_cast<const unsigned char *>(aad.data()),
                        aad.size()) == 1 &&
      EVP_EncryptUpdate(c.get(), ct.data(), &n,
                        reinterpret_cast<const unsigned char *>(plain.data()),
                        plain.size()) == 1 &&
      EVP_EncryptFinal_ex(c.get(), ct.data() + n, &n2) == 1 &&
      EVP_CIPHER_CTX_ctrl(c.get(), EVP_CTRL_GCM_GET_TAG, 16, tag.data()) == 1);
  ct.resize(n + n2);
  return {{"v", 1},           {"kid", active},    {"kem", encode(kem)},
          {"iv", encode(iv)}, {"ct", encode(ct)}, {"tag", encode(tag)}};
}
Json Vault::open(const std::string &context, const Json &obj) const {
  try {
    if (obj.at("v") != 1)
      throw std::runtime_error("Unsupported ciphertext");
    std::string kid = obj.at("kid");
    auto aad = Json::array({"wa-field-v1", kid, context}).dump();
    auto kem = decode(obj.at("kem"), 1088), iv = decode(obj.at("iv"), 12),
         ct = decode(obj.at("ct"), 2 * 1024 * 1024),
         tag = decode(obj.at("tag"), 16);
    require(kem.size() == 1088 && iv.size() == 12 && tag.size() == 16);
    Secret shared, key;
    size_t ns = 32;
    Ptr<EVP_PKEY_CTX, EVP_PKEY_CTX_free> k(
        EVP_PKEY_CTX_new_from_pkey(nullptr, keys.at(kid).get(), nullptr),
        EVP_PKEY_CTX_free);
    require(k && EVP_PKEY_decapsulate_init(k.get(), nullptr) == 1 &&
            EVP_PKEY_decapsulate(k.get(), shared.bytes.data(), &ns, kem.data(),
                                 kem.size()) == 1 &&
            ns == 32);
    derive(shared, key, aad);
    Ptr<EVP_CIPHER_CTX, EVP_CIPHER_CTX_free> c(EVP_CIPHER_CTX_new(),
                                               EVP_CIPHER_CTX_free);
    Bytes plain(ct.size() + 16);
    int n = 0, last = 0;
    require(
        c &&
        EVP_DecryptInit_ex2(c.get(), EVP_aes_256_gcm(), key.bytes.data(),
                            iv.data(), nullptr) == 1 &&
        EVP_DecryptUpdate(c.get(), nullptr, &n,
                          reinterpret_cast<const unsigned char *>(aad.data()),
                          aad.size()) == 1 &&
        EVP_DecryptUpdate(c.get(), plain.data(), &n, ct.data(), ct.size()) ==
            1 &&
        EVP_CIPHER_CTX_ctrl(c.get(), EVP_CTRL_GCM_SET_TAG, 16, tag.data()) ==
            1 &&
        EVP_DecryptFinal_ex(c.get(), plain.data() + n, &last) == 1);
    return Json::parse(plain.begin(), plain.begin() + n + last);
  } catch (const std::exception &) {
    throw std::runtime_error("Encrypted field could not be authenticated");
  }
}
} // namespace rgl
