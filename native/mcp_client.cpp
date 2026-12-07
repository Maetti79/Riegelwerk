#include "app.hpp"
#include "input_json.hpp"
#include <curl/curl.h>
#include "tls_policy.hpp"
#include <iostream>
#include <regex>

namespace rgl {
namespace {
size_t append(char *ptr, size_t size, size_t count, void *out) {
  auto &text = *static_cast<std::string *>(out);
  size_t n = count * size;
  if (n > 4 * 1024 * 1024 - text.size())
    return 0;
  text.append(ptr, n);
  return n;
}
} // namespace
void mcpClient(const std::string &origin) {
  if (!std::regex_match(
          origin,
          std::regex(
              R"(https://[a-zA-Z0-9.\[\]:-]+|http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?)")))
    throw std::runtime_error("Specify an HTTPS origin or loopback HTTP");
  auto endpoint = origin + "/mcp";
  std::unique_ptr<CURL, decltype(&curl_easy_cleanup)> c(curl_easy_init(),
                                                        curl_easy_cleanup);
  if (!c)
    throw std::runtime_error("HTTP unavailable");
  auto *http = c.get();
  curl_easy_setopt(http, CURLOPT_URL, endpoint.c_str());
  curl_easy_setopt(http, CURLOPT_COOKIEFILE, "");
  curl_easy_setopt(http, CURLOPT_NOPROXY, "*");
  curl_easy_setopt(http, CURLOPT_NOSIGNAL, 1L);
  curl_easy_setopt(http, CURLOPT_TIMEOUT, 20L);
  curl_easy_setopt(http, CURLOPT_SSLVERSION,
                   long(CURL_SSLVERSION_TLSv1_3 | CURL_SSLVERSION_MAX_TLSv1_3));
  tls::configureClient(http);
  if (auto *ca = settingEnvironment("RGL_MCP_CA_FILE"))
    curl_easy_setopt(http, CURLOPT_CAINFO, ca);
  curl_slist *hs = nullptr;
  for (auto h : {"Content-Type: application/json",
                 "Accept: application/json, text/event-stream",
                 "MCP-Protocol-Version: 2025-11-25"})
    hs = curl_slist_append(hs, h);
  std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)> headers(
      hs, curl_slist_free_all);
  curl_easy_setopt(http, CURLOPT_HTTPHEADER, hs);
  curl_easy_setopt(http, CURLOPT_WRITEFUNCTION, append);
  std::string line;
  while (std::getline(std::cin, line)) {
    if (line.size() > 2 * 1024 * 1024)
      throw std::runtime_error("MCP message too large");
    Json msg = inputJson(line);
    auto id = msg.is_object() ? msg.value("id", Json(nullptr)) : Json(nullptr);
    Json p =
        msg.is_object() ? msg.value("params", Json(nullptr)) : Json(nullptr);
    auto tool = p.is_object() ? p.value("name", Json(nullptr)) : Json(nullptr);
    bool login = msg.is_object() &&
                 msg.value("method", Json(nullptr)) == "tools/call" &&
                 (tool == "account.register" || tool == "account.login" ||
                  tool == "passkey.enroll");
    curl_easy_setopt(http, CURLOPT_HTTPAUTH, long(CURLAUTH_BASIC));
    curl_easy_setopt(http, CURLOPT_USERNAME,
                     login ? settingEnvironment("RGL_MCP_EMAIL") : nullptr);
    curl_easy_setopt(http, CURLOPT_PASSWORD,
                     login ? settingEnvironment("RGL_MCP_PASSWORD") : nullptr);
    curl_easy_setopt(http, CURLOPT_POSTFIELDS, line.c_str());
    curl_easy_setopt(http, CURLOPT_POSTFIELDSIZE, long(line.size()));
    std::string response;
    curl_easy_setopt(http, CURLOPT_WRITEDATA, &response);
    auto code = curl_easy_perform(http);
    long status = 0;
    curl_easy_getinfo(http, CURLINFO_RESPONSE_CODE, &status);
    if (msg.is_object() && !msg.contains("id"))
      continue;
    auto parsed = inputJson(response);
    if (code != CURLE_OK || !parsed.is_object() ||
        parsed.value("jsonrpc", Json(nullptr)) != "2.0")
      parsed = {
          {"jsonrpc", "2.0"},
          {"id", id},
          {"error", {{"code", -32603}, {"message", "Shop connection failed"}}}};
    std::cout << parsed.dump() << std::endl;
  }
}
} // namespace rgl
