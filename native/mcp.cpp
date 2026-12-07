#include "storefront.hpp"
#include "input_json.hpp"
#include <algorithm>

namespace rgl {
std::string decode64(const std::string &);
namespace {
Reply rpc(const Json &id, const char *key, const Json &value,
          int status = 200) {
  Reply r;
  r.status = status;
  r.value = {{"jsonrpc", "2.0"}, {"id", id}, {key, value}};
  return r;
}
Reply error(const Json &id, int code, const char *msg, int status = 200) {
  return rpc(id, "error", {{"code", code}, {"message", msg}}, status);
}
const std::string current = "2025-11-25";
} // namespace
bool mcpVersion(const std::string &v) {
  return v == "2025-03-26" || v == "2025-06-18" || v == current;
}
Reply mcpRequest(App &app, const std::string &body, const Json &catalog,
                 const OperationCall &call) {
  const auto msg = inputJson(body);
  if (msg.is_discarded())
    return error(nullptr, -32700, "Parse error", 400);
  if (!msg.is_object() || msg.value("jsonrpc", Json(nullptr)) != "2.0" ||
      !msg.contains("method") || !msg["method"].is_string())
    return error(nullptr, -32600, "Invalid request", 400);
  bool notify = !msg.contains("id");
  auto id = msg.value("id", Json(nullptr));
  if (!notify && !id.is_string() && !id.is_number_integer())
    return error(nullptr, -32600, "Invalid request ID", 400);
  std::string method = msg["method"];
  auto p = msg.value("params", Json::object());
  if (notify) {
    Reply r;
    r.status = 202;
    r.bytes = "";
    return r;
  }
  if (!p.is_object())
    return error(id, -32602, "Invalid params");
  if (method == "initialize") {
    if (!p.contains("protocolVersion") || !p["protocolVersion"].is_string() ||
        !p.contains("capabilities") || !p["capabilities"].is_object() ||
        !p.contains("clientInfo") || !p["clientInfo"].is_object())
      return error(id, -32602, "Invalid initialize params");
    std::string v = p["protocolVersion"];
    return rpc(
        id, "result",
        {{"protocolVersion", mcpVersion(v) ? v : current},
         {"capabilities", {{"tools", Json::object()}}},
         {"serverInfo", {{"name", "riegelwerk"}, {"version", "0.4.0"}}}});
  }
  if (method == "ping")
    return rpc(id, "result", Json::object());
  if (method == "tools/list") {
    Json tools = Json::array();
    for (auto x : catalog) {
      tools.push_back({{"name", x["name"]},
                       {"description", x["description"]},
                       {"inputSchema", x["inputSchema"]},
                       {"annotations",
                        {{"readOnlyHint", x["kind"] == "query"},
                         {"openWorldHint", false}}}});
    }
    return rpc(id, "result", {{"tools", tools}});
  }
  if (method != "tools/call")
    return error(id, -32601, "Method not found");
  if (!p.contains("name") || !p["name"].is_string() ||
      std::none_of(catalog.begin(), catalog.end(),
                   [&](const Json &op) { return op.at("name") == p["name"]; }))
    return error(id, -32602, "Unknown tool");
  auto name = p.at("name").get<std::string>();
  auto args = p.value("arguments", Json::object());
  if (!args.is_object())
    return error(id, -32602, "Expected object arguments");
  try {
    auto called = call(name, std::move(args));
    Json value = {{"value", called.value.at("value")}};
    auto r = rpc(
        id, "result",
        {{"structuredContent", value},
         {"content", Json::array({{{"type", "text"}, {"text", value.dump()}}})},
         {"isError", false}});
    r.headers = std::move(called.headers);
    return r;
  } catch (const RequestError &err) {
    Json detail = app.failure(err, "mcp");
    if (err.status == 401 && name == "order.place")
      detail["next"] = {"account.login", "account.register"};
    return rpc(id, "result",
               {{"isError", true},
                {"structuredContent", detail},
                {"content",
                 Json::array({{{"type", "text"}, {"text", detail.dump()}}})}});
  } catch (const std::exception &e) {
    auto detail = app.failure(e, "mcp");
    return rpc(
        id, "error",
        {{"code", -32603}, {"message", "Internal error"}, {"data", detail}});
  }
}
Reply Storefront::mcp(const std::string &body, const std::string &token,
                    bool secure, const std::string &peer,
                    const std::string &authorization) {
  return mcpRequest(app, body, catalog(true),
                    [&](const std::string &name, Json args) {
                      if (name == "account.register" ||
                          name == "account.login" || name == "passkey.enroll") {
                        if (args.contains("email") || args.contains("password"))
                          throw RequestError(400, "useClientCredentials");
                        if (!authorization.starts_with("Basic ") ||
                            authorization.size() > 2048)
                          throw RequestError(401, "configureClientCredentials");
                        auto basic = decode64(authorization.substr(6));
                        auto pos = basic.find(':');
                        if (pos == basic.npos)
                          throw RequestError(400, "credentialsRequired");
                        args["email"] = basic.substr(0, pos);
                        args["password"] = basic.substr(pos + 1);
                      }
                      if (name == "element.list" || name == "element.inspect")
                        return perform(viewer(token), name, args, secure, peer);
                      auto me = session(token, true);
                      auto called = perform(me, name, args, secure, peer);
                      if (me.fresh && !called.headers.contains("Set-Cookie"))
                        called.headers["Set-Cookie"] = cookie(me.token, secure);
                      return called;
                    });
}
} // namespace rgl
