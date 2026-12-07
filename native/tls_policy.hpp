#pragma once
#include <curl/curl.h>
#include <string>

namespace rgl::tls {
// How a TLS 1.3 endpoint agrees on a key.
//   required:  only the hybrid group X25519MLKEM768 (post-quantum and classical).
//   preferred: X25519MLKEM768 whenever the peer supports it; X25519 or P-256
//              only for peers without post-quantum support.
enum class KeyExchange { Required, Preferred };

KeyExchange parse(const std::string &value);
// The listener policy: --tls-key-exchange, then RGL_TLS_KEY_EXCHANGE, then required.
KeyExchange listener(const std::string &option);
// The policy for outgoing HTTPS and SMTP: RGL_TLS_OUTBOUND, then preferred.
KeyExchange outbound();
const char *name(KeyExchange);
// OpenSSL 3.5 group list. In the preferred list, the slash makes the server
// ask a capable client for an ML-KEM key share instead of accepting X25519.
const char *serverGroups(KeyExchange);
const char *clientGroups(KeyExchange);
// Applies the outbound policy to a libcurl handle.
void configureClient(CURL *handle);
} // namespace rgl::tls
