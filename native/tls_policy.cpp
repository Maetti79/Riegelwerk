#include "tls_policy.hpp"
#include "app.hpp"
#include <stdexcept>

namespace rgl::tls {
KeyExchange parse(const std::string &value) {
  if (value == "required" || value == "pq-only")
    return KeyExchange::Required;
  if (value == "preferred" || value == "pq-preferred")
    return KeyExchange::Preferred;
  throw std::runtime_error(
      "Use 'required' or 'preferred' for the TLS key exchange policy");
}
KeyExchange listener(const std::string &option) {
  if (!option.empty())
    return parse(option);
  if (const char *configured = settingEnvironment("RGL_TLS_KEY_EXCHANGE"))
    return parse(configured);
  return KeyExchange::Required;
}
KeyExchange outbound() {
  if (const char *configured = settingEnvironment("RGL_TLS_OUTBOUND"))
    return parse(configured);
  return KeyExchange::Preferred;
}
const char *name(KeyExchange policy) {
  return policy == KeyExchange::Required ? "required" : "preferred";
}
const char *serverGroups(KeyExchange policy) {
  return policy == KeyExchange::Required ? "X25519MLKEM768"
                                         : "X25519MLKEM768/X25519:secp256r1";
}
const char *clientGroups(KeyExchange policy) {
  // '*' sends a key share in the first flight. '?' tolerates an OpenSSL
  // build without the group, so classical peers stay reachable.
  return policy == KeyExchange::Required
             ? "X25519MLKEM768"
             : "?*X25519MLKEM768:?*X25519:?secp256r1";
}
void configureClient(CURL *handle) {
  auto policy = outbound();
  if (curl_easy_setopt(handle, CURLOPT_SSL_EC_CURVES, clientGroups(policy)) !=
      CURLE_OK)
    throw std::runtime_error("TLS key exchange policy unavailable");
  if (policy == KeyExchange::Required)
    curl_easy_setopt(handle, CURLOPT_SSLVERSION,
                     long(CURL_SSLVERSION_TLSv1_3) | long(CURL_SSLVERSION_MAX_DEFAULT));
}
} // namespace rgl::tls
