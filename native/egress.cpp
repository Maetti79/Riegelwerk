#include "egress.hpp"
#include "app.hpp"
#include "tls_policy.hpp"
#include <charconv>
#include <regex>
#include <stdexcept>

namespace rgl::egress {
namespace {
struct Target {
  std::string scheme, host;
  unsigned short port = 0;
};
std::optional<Target> parse(const std::string &url) {
  static const std::regex form(
      R"(^(https?|smtps?)://(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(?::([0-9]{1,5}))?(?:/.*)?$)");
  std::smatch m;
  if (!std::regex_match(url, m, form))
    return std::nullopt;
  Target t{m[1].str(), m[2].str()};
  if (m[3].matched) {
    unsigned value = 0;
    auto s = m[3].str();
    std::from_chars(s.data(), s.data() + s.size(), value);
    if (!value || value > 65535)
      return std::nullopt;
    t.port = static_cast<unsigned short>(value);
  } else
    t.port = t.scheme == "https" ? 443 : t.scheme == "http" ? 80
             : t.scheme == "smtps"  ? 465
                                    : 25;
  return t;
}
bool loopback(const std::string &host) {
  return host == "127.0.0.1" || host == "localhost" || host == "[::1]";
}
} // namespace

std::optional<Proxy> proxy() {
  const char *configured = settingEnvironment("RGL_EGRESS_PROXY");
  if (!configured || !*configured)
    return std::nullopt;
  auto target = parse(configured);
  if (!target || target->scheme != "http" ||
      std::string(configured).find('@') != std::string::npos ||
      !std::regex_search(configured, std::regex(R"(:[0-9]{1,5}/?$)")))
    throw std::runtime_error(
        "RGL_EGRESS_PROXY must look like http://127.0.0.1:3128");
  return Proxy{configured, target->port};
}

std::set<unsigned short> connectPorts(const Json &config, const Json &settings) {
  // DNS falls back to TCP for large answers.
  std::set<unsigned short> ports{53};
  const auto via = proxy();
  if (via)
    ports.insert(via->port);
  auto add = [&](const std::string &url) {
    auto t = parse(url);
    if (!t)
      return;
    if (!via || loopback(t->host))
      ports.insert(t->port);
  };
  for (const auto *source : {&config, &settings})
    if (source->contains("services") && (*source)["services"].is_object())
      for (const auto &[name, service] : (*source)["services"].items())
        if (service.is_object() && service.contains("base") &&
            service["base"].is_string())
          add(service["base"].get<std::string>());
  if (settings.contains("smtp") && settings["smtp"].is_object() &&
      settings["smtp"].contains("url") && settings["smtp"]["url"].is_string())
    add(settings["smtp"]["url"].get<std::string>());
  if (settings.contains("stripe") && settings["stripe"].is_object())
    add("https://api.stripe.com");
  return ports;
}

void configureClient(CURL *handle) {
  tls::configureClient(handle);
  if (auto via = proxy()) {
    // CONNECT keeps TLS end to end, so the post-quantum key exchange happens
    // between this server and the remote service, not at the proxy.
    if (curl_easy_setopt(handle, CURLOPT_PROXY, via->url.c_str()) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_HTTPPROXYTUNNEL, 1L) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_NOPROXY, "127.0.0.1,localhost,::1") !=
            CURLE_OK)
      throw std::runtime_error("Egress proxy unavailable");
  }
}

std::vector<std::string> childEnvironment() {
  std::vector<std::string> env;
  if (auto via = proxy()) {
    for (const char *name : {"https_proxy", "http_proxy", "HTTPS_PROXY"})
      env.push_back(std::string(name) + "=" + via->url);
    env.push_back("no_proxy=127.0.0.1,localhost,::1");
  }
  return env;
}
} // namespace rgl::egress
