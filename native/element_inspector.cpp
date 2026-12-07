#include "storefront.hpp"
#include "shop_locale.hpp"
#include <sstream>

namespace rgl {
void Storefront::loadElements(const Json &definitions) {
  std::map<std::string, std::vector<std::string>> sources;
  for (const auto &[id, entry] : definitions.items()) {
    std::string name = entry.at("method"), key = entry.at("key");
    auto dot = name.find('.');
    if (dot == name.npos || !messages.at(key).at("de").is_string() ||
        !messages.at(key).at("en").is_string())
      throw std::runtime_error("Invalid element definition: " + id);
    const auto &method = app.program.at(name.substr(0, dot)).methods.at(name.substr(dot + 1));
    auto [file, fresh] = sources.try_emplace(method.at.file);
    if (fresh) {
      std::istringstream input(readText(method.at.file));
      for (std::string line; std::getline(input, line);) {
        if (!line.empty() && line.back() == '\r')
          line.pop_back();
        file->second.push_back(line);
      }
    }
    std::string source;
    for (int line = method.at.line; line <= method.endLine; ++line) {
      if (!source.empty())
        source += '\n';
      source += file->second.at(line - 1);
    }
    auto path = fs::path(method.at.file).lexically_relative(app.root.parent_path());
    elements[id] = {{"page", entry.at("page")}, {"key", key},
                    {"logic", {{"method", name}, {"path", path.generic_string()},
                               {"startLine", method.at.line}, {"endLine", method.endLine},
                               {"source", source}}}};
  }
}

Json Storefront::inspectElement(const std::string &name, const Json &args, bool admin) const {
  auto lang = args.value("lang", Json(nullptr));
  if (!lang.is_string() || !shopLocale::supported(lang.get_ref<const std::string &>()))
    throw RequestError(400, "form");
  if (name == "element.list") {
    if (args.size() != 1)
      throw RequestError(400, "form");
    Json list = Json::array();
    for (const auto &[id, entry] : elements.items())
      list.push_back({{"id", id}, {"page", entry.at("page")},
                      {"label", messages.at(entry.at("key").get<std::string>()).at(lang.get<std::string>())}});
    return list;
  }
  auto part = args.value("part", Json(nullptr));
  if (args.size() != 3 || !args.contains("id") || !args.at("id").is_string() ||
      args.at("id").get_ref<const std::string &>().size() > 80 || (part != "text" && part != "logic"))
    throw RequestError(400, "form");
  const auto &id = args.at("id").get_ref<const std::string &>();
  if (!elements.contains(id))
    throw RequestError(404, "missing");
  const auto &entry = elements.at(id);
  if (part == "logic") {
    // Server source can contain private business rules. Operators opt in to
    // showing it to everyone with "inspector": {"publicSource": true}.
    if (!admin && !app.settings.value("inspector", Json::object())
                       .value("publicSource", false))
      throw RequestError(403, "adminOnly");
    Json result = entry.at("logic");
    result["id"] = id;
    return result;
  }
  auto key = entry.at("key").get<std::string>();
  return {{"id", id}, {"path", (app.root.filename() / settings.at("messages").get<std::string>()).generic_string()},
          {"key", key}, {"lang", lang}, {"value", messages.at(key).at(lang.get<std::string>())}};
}
} // namespace rgl
