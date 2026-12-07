#include "input_json.hpp"
#include "language.hpp"
#include <iostream>

namespace rgl {
namespace {
void send(const Json &message) {
  auto data = message.dump();
  std::cout << "Content-Length: " << data.size() << "\r\n\r\n"
            << data << std::flush;
}
void diagnostics(const std::string &uri, const std::string &text) {
  Json items = Json::array();
  try {
    compile(text, uri);
  } catch (const Error &e) {
    int line = e.where.line - 1;
    size_t start = 0;
    for (int i = 0; i < line; ++i) {
      auto n = text.find('\n', start);
      start = n == text.npos ? text.size() : n + 1;
    }
    // The parser counts UTF-8 bytes; LSP 3.17 clients default to UTF-16 code
    // units.
    size_t units = 0;
    for (size_t i = start;
         i < text.size() && i < start + static_cast<size_t>(e.where.column - 1);
         ++i) {
      unsigned c = static_cast<unsigned char>(text[i]);
      if ((c & 0xc0) != 0x80)
        units += c >= 0xf0 ? 2 : 1;
    }
    Json pos = {{"line", line}, {"character", units}};
    items.push_back({{"severity", 1},
                     {"source", "rgl"},
                     {"message", e.what()},
                     {"range", {{"start", pos}, {"end", pos}}}});
  }
  send({{"jsonrpc", "2.0"},
        {"method", "textDocument/publishDiagnostics"},
        {"params", {{"uri", uri}, {"diagnostics", items}}}});
}
} // namespace
void languageServer() {
  for (std::string line; std::getline(std::cin, line);) {
    size_t length = 0;
    do {
      if (!line.empty() && line.back() == '\r')
        line.pop_back();
      if (line.empty())
        break;
      if (line.starts_with("Content-Length:"))
        length = std::stoul(line.substr(15));
    } while (std::getline(std::cin, line));
    if (!length || length > 8 * 1024 * 1024)
      throw std::runtime_error("Invalid LSP frame");
    std::string data(length, '\0');
    if (!std::cin.read(data.data(), length))
      return;
    auto msg = inputJson(data, true);
    auto method = msg.value("method", "");
    auto args = msg.value("params", Json::object());
    Json result = nullptr;
    if (method == "initialize")
      result = {{"capabilities", {{"textDocumentSync", 1}}},
                {"serverInfo", {{"name", "Riegelwerk native"}}}};
    else if (method == "exit")
      return;
    else if (method == "textDocument/didOpen") {
      auto doc = args.at("textDocument");
      diagnostics(doc.at("uri"), doc.at("text"));
    } else if (method == "textDocument/didChange") {
      auto changes = args.at("contentChanges");
      if (!changes.empty())
        diagnostics(args.at("textDocument").at("uri"),
                    changes.back().at("text"));
    } else if (method == "textDocument/didClose")
      diagnostics(args.at("textDocument").at("uri"), "");
    else if (method != "shutdown" && msg.contains("id")) {
      send(
          {{"jsonrpc", "2.0"},
           {"id", msg["id"]},
           {"error", {{"code", -32601}, {"message", "Method not supported"}}}});
      continue;
    }
    if (msg.contains("id"))
      send({{"jsonrpc", "2.0"}, {"id", msg["id"]}, {"result", result}});
  }
}
} // namespace rgl
