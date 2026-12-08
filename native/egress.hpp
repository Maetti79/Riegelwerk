#pragma once
#include "language.hpp"
#include <curl/curl.h>
#include <optional>
#include <set>
#include <string>
#include <vector>

// Outgoing connections: which TCP ports the sandbox allows, and the optional
// egress proxy that limits them to an allowlist of host names.
namespace rgl::egress {
struct Proxy {
  std::string url; // http://HOST:PORT
  unsigned short port = 0;
};
// RGL_EGRESS_PROXY, validated. Empty when outgoing connections go direct.
std::optional<Proxy> proxy();
// TCP ports the server and its child processes may connect to. Derived from
// configured services, SMTP and Stripe. With a proxy, remote traffic goes
// only to the proxy port; loopback services keep their own ports.
std::set<unsigned short> connectPorts(const Json &config, const Json &settings);
// Applies the post-quantum TLS policy and the egress proxy to a libcurl handle.
void configureClient(CURL *handle);
// Proxy variables for curl and wget child processes.
std::vector<std::string> childEnvironment();
} // namespace rgl::egress
