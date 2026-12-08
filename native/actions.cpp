#include "storefront.hpp"
#include <openssl/evp.h>
#include <regex>

namespace rgl {
namespace {
Json fieldSchema(const Json &rule) {
  const auto tag = rule.at(0).get<std::string>();
  if(tag=="optional")return fieldSchema(rule[1]);
  if(tag=="stringLimit")return {{"type","string"},{"maxLength",rule[1]}};
  if(tag=="address")return {{"type","object"},{"required",{"name","street","city","postal","country"}}};
  if(tag=="prices")return {{"type","object"},{"description","Prices in further currencies (GBP, CHF, SEK, DKK, NOK, PLN, CZK), in minor units"},{"additionalProperties",{{"type",{"integer","null"}},{"minimum",1}}}};
  if(tag=="fileRef")return {{"type",{"string","null"}},{"pattern","^[a-f0-9]{32}$"}};
  if(tag=="nullableInt")return {{"type",{"integer","null"}},{"minimum",rule[1]},{"maximum",rule[2]}};
  if (tag == "int" || tag == "optionalInt")
    return {{"type", "integer"}, {"minimum", rule[1]}, {"maximum", rule[2]}};
  if (tag == "bool" || tag == "true") {
    Json s = {{"type", "boolean"}};
    if (tag == "true")
      s["const"] = true;
    return s;
  }
  if (tag == "locale")
    return {{"type", "object"},
            {"properties",
             {{"de", {{"type", "string"}}}, {"en", {{"type", "string"}}}}},
            {"required", {"de", "en"}}};
  Json s = {{"type", "string"}};
  if (tag == "text" || tag == "password") {
    s["minLength"] = rule[1];
    s["maxLength"] = rule[2];
  } else if (tag == "oneOf") {
    s["enum"] = Json::array();
    for (size_t i = 1; i < rule.size(); ++i)
      s["enum"].push_back(rule[i]);
  } else if (tag == "email")
    s["format"] = "email";
  else if (tag == "uuid")
    s["format"] = "uuid";
  else if (tag == "slug")
    s["pattern"] = "^[a-z0-9][a-z0-9-]{0,59}$";
  else if (tag == "color")
    s["pattern"] = "^#[a-fA-F0-9]{6}$";
  else if (tag == "base64")
    s["contentEncoding"] = "base64";
  return s;
}
} // namespace
std::string decode64(const std::string &data) {
  if (data.empty() || data.size() > 2 * 1024 * 1024 || data.size() % 4)
    throw RequestError(400, "encoding");
  auto first = data.find('=');
  if (first != data.npos && (data.size() - first > 2 ||
                             data.find_first_not_of('=', first) != data.npos))
    throw RequestError(400, "encoding");
  auto len = data.find_first_not_of(
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=");
  if (len != data.npos)
    throw RequestError(400, "encoding");
  std::string raw(data.size() / 4 * 3, '\0');
  auto n = EVP_DecodeBlock(reinterpret_cast<unsigned char *>(raw.data()),
                           reinterpret_cast<const unsigned char *>(data.data()),
                           data.size());
  if (n < 0)
    throw RequestError(400, "encoding");
  raw.resize(n - (first == data.npos ? 0 : data.size() - first));
  return raw;
}
Json Storefront::catalog(bool machine) const {
  Json list = Json::array();
  for (const auto &[name, op] : operations.items()) {
    Json props = Json::object(), required = Json::array();
    auto form = op.value("form", "");
    if (!form.empty())
      for (const auto &[key, rule] : schemas.at(form).items()) {
        if (machine &&
            (form == "login" || form == "signup" || form == "passkey.enroll") &&
            (key == "email" || key == "password"))
          continue;
        props[key] = fieldSchema(rule);
        if (rule[0] != "optionalInt" && rule[0] != "optional")
          required.push_back(key);
      }
    if (form == "passkey.enroll")
      props["proof"] = {{"type", "string"}};
    Json schema = {
        {"type", "object"}, {"properties", props}, {"required", required}};
    auto description = op.at("description").get<std::string>();
    if (machine &&
        (form == "login" || form == "signup" || form == "passkey.enroll"))
      description += " Uses credentials configured in the MCP client.";
    Json entry = {{"name", name},
                    {"kind", op.at("kind")},
                    {"access", op.at("access")},
                    {"description", description},
                    {"inputSchema", op.value("inputSchema", schema)}};
    if (op.contains("scope")) entry["scope"] = op.at("scope");
    if (op.value("stepUp", false)) entry["stepUp"] = true;
    list.push_back(std::move(entry));
  }
  return list;
}
Reply Storefront::perform(const CustomerSession &me, const std::string &name,
                        const Json &value, bool secure, const std::string &peer,
                        const std::string *upload) {
  if (me.apiKey.empty()) return performAction(me, name, value, secure, peer, upload);
  // Every call made with an API key is recorded with its result.
  try {
    auto reply = performAction(me, name, value, secure, peer, upload);
    auditKey(me, name, reply.status);
    return reply;
  } catch (const RequestError &e) {
    auditKey(me, name, e.status);
    throw;
  } catch (...) {
    auditKey(me, name, 500);
    throw;
  }
}
Reply Storefront::performAction(const CustomerSession &me, const std::string &name,
                                const Json &value, bool secure, const std::string &peer,
                                const std::string *upload) {
  if (!operations.contains(name))
    throw RequestError(404, "missing");
  const auto &op = operations.at(name);
  auto handler = op.at("handler").get<std::string>();
  if (op.at("access") == "customer" && me.user.empty())
    throw RequestError(401, "login");
  if (op.at("access") == "admin" && !me.admin)
    throw RequestError(403, "adminOnly");
  if (!me.apiKey.empty()) {
    // A key acts as the operator within its scopes. It never signs in, manages
    // keys or accounts, or acts as a customer.
    const auto access = op.at("access").get<std::string>();
    const auto scope = op.value("scope", "");
    const bool personal = name.starts_with("account.") || name.starts_with("passkey.") ||
                          name.starts_with("password.") || name.starts_with("apikey.");
    const bool allowed = !personal && (access == "guest" ||
                                       (access == "admin" && !scope.empty() && me.scopes.contains(scope)) ||
                                       (access == "owner-or-admin" && me.scopes.contains("shop:read")));
    if (!allowed) throw RequestError(403, "scope");
  } else if (op.value("stepUp", false) && !me.confirmed) {
    // Sensitive back-office actions need a password or passkey proof from the
    // last ten minutes.
    throw RequestError(403, "stepUp");
  }
  if (name == "account.confirm") {
    Reply r;
    r.value = {{"value", confirmPassword(me, value.is_null() ? Json::object() : value, peer)}, {"commands", Json::array()}};
    return r;
  }
  if (name.starts_with("apikey.")) {
    Reply r;
    r.value = {{"value", apiKeyAction(me, name, value.is_null() ? Json::object() : value)}, {"commands", Json::array()}};
    return r;
  }
  auto args = value.is_null() ? Json::object() : value;
  if (!args.is_object())
    throw RequestError(400, "form");
  if (me.user.empty() &&
      (handler == "cart" || handler == "add" || handler == "signup" ||
       handler == "login" || handler == "complete" || handler=="setCurrency"))
    preserveGuest(me, peer);
  if (name == "element.list" || name == "element.inspect") {
    Reply r;
    r.value = {{"value", inspectElement(name, args, me.admin)}, {"commands", Json::array()}};
    return r;
  }
  if (name.starts_with("passkey.")) {
    Reply r;
    r.value = {{"value", passkeyAction(me, name, args, peer)},
               {"commands", Json::array()}};
    return r;
  }
  if (name == "account.verify" || name == "account.verify.resend" || name.starts_with("password.reset.")) {
    Reply r;
    r.value = {{"value", accountMailAction(me, name, args, peer)}, {"commands", Json::array()}};
    return r;
  }
  if (name.starts_with("mail.") || name == "invoice.template.save" || name == "invoice.preview") {
    Reply r;
    r.value = {{"value", mailAction(me, name, args)}, {"commands", Json::array()}};
    return r;
  }
  if (name == "order.cancel" || name == "order.ship" || name == "order.return" || name == "order.refund") {
    Reply r;
    r.value = {{"value", orderAction(me, name, args)}, {"commands", Json::array()}};
    return r;
  }
  if (name.starts_with("contact.")) {
    Reply r;
    r.value = {{"value", contactAction(me, name, args, peer)}, {"commands", Json::array()}};
    return r;
  }
  if (name.starts_with("file.") || name == "downloads.list") {
    Reply r;
    r.value = {{"value", digitalAction(me, name, args)}, {"commands", Json::array()}};
    return r;
  }
  if (name.starts_with("recording.")) {
    Reply r;
    r.value = {{"value", recordingAction(me, name, args)},
               {"commands", Json::array()}};
    return r;
  }
  if (name.starts_with("invoice.") || (name == "task.get" && !me.admin)) {
    Reply r;
    r.value = {{"value", invoiceAction(me, name, args, peer)},
               {"commands", Json::array()}};
    return r;
  }
  if (handler == "signup" || handler == "login" || handler == "complete" ||
      handler == "logout") {
    if ((handler == "login" || handler == "signup") &&
        (!args.contains("email") || !args["email"].is_string() ||
         !args.contains("password") || !args["password"].is_string()))
      throw RequestError(400, "credentialsRequired");
    if (handler == "signup" &&
        (!args.contains("name") || !args["name"].is_string()))
      throw RequestError(400, "field.name");
    auto r = auth(me, handler, args, secure, peer);
    r.value = {{"value", r.value.is_object()
                             ? r.value
                             : Json{{"signed", handler != "logout"}}},
               {"commands", Json::array()}};
    return r;
  }
  if (handler == "events" && args.contains("after") &&
      (!args.at("after").is_number_integer() || args.at("after") < 0 ||
       args.at("after") > 2147483647))
    throw RequestError(400, "field.after");
  if (handler == "exportCatalog" || handler == "jobStatus" ||
      handler == "orderStatus") {
    auto key = handler == "exportCatalog" ? "key" : "id";
    if (!args.contains(key) || !args.at(key).is_string() ||
        args.at(key).get_ref<const std::string &>().empty() ||
        args.at(key).get_ref<const std::string &>().size() > 160)
      throw RequestError(400, "form");
  }
  if (handler == "orderStatus" &&
      (!args.contains("status") || !args.at("status").is_string()))
    throw RequestError(400, "field.status");
  std::optional<std::string> binary;
  if (handler == "upload" && !upload) {
    if (!args.contains("data") || !args.at("data").is_string())
      throw RequestError(400, "image");
    binary = decode64(args.at("data"));
    upload = &*binary;
  }
  Reply r;
  r.value = action(me, handler, args, upload);
  if (handler == "upload")
    r.value["value"] =
        "/media/" +
        fs::path(r.value.at("value").get<std::string>()).filename().string();
  return r;
}
std::string Storefront::canonical(const std::string &alias) const {
  if (operations.contains(alias))
    return alias;
  for (const auto &[name, op] : operations.items())
    if (op.at("handler") == alias)
      return name;
  throw RequestError(404, "missing");
}
} // namespace rgl
