#include "egress.hpp"
#include "app.hpp"
#include "storefront.hpp"
#include "input_json.hpp"
#include "vault.hpp"
#include <charconv>
#include <csignal>
#include <curl/curl.h>
#include <iostream>
#include <sys/stat.h>

namespace {
std::string defaultDataDirectory() {
  if (std::filesystem::exists(".wa-data")) {
    if (std::filesystem::exists(".rgl-data"))
      throw std::runtime_error("Two default data directories; specify --data");
    return ".wa-data";
  }
  return ".rgl-data";
}
} // namespace

int main(int argc, char **argv) {
  using namespace rgl;
  try {
    umask(0077);
    std::signal(SIGPIPE, SIG_IGN);
    if (argc == 2 && std::string(argv[1]) == "lsp") {
      languageServer();
      return 0;
    }
    if (argc == 4 && std::string(argv[1]) == "config" &&
        std::string(argv[2]) == "init") {
      initSettings(argv[3]);
      return 0;
    }
    if (argc == 4 && std::string(argv[1]) == "keys") {
      std::string op = argv[2];
      if (op != "init" && op != "rotate")
        throw std::runtime_error("Use rgl keys init|rotate DIRECTORY");
      rgl::Vault::initialize(argv[3], op == "rotate");
      std::cout << "Key store ready\n";
      return 0;
    }
    if (argc == 6 &&
        (std::string(argv[1]) == "grant-admin" ||
         std::string(argv[1]) == "confirm-mailbox") &&
        std::string(argv[3]) == "--data") {
      App shop(argv[2], argv[4]);
      if (!shop.shop)
        throw std::runtime_error("Storefront required");
      if (std::string(argv[1]) == "confirm-mailbox")
        shop.shop->confirmMailbox(argv[5]);
      else
        shop.shop->grant(argv[5]);
      return 0;
    }
    if (argc < 3)
      throw std::runtime_error(
          "Usage: rgl check FILE | rgl run FILE Class.method '[args]' | rgl serve "
          "APP.json [--host IP] [--port PORT] [--data DIR] [--tls-cert "
          "chain.pem --tls-key key.pem] | rgl lsp");
    std::string cmd = argv[1], file = argv[2];
    if (cmd == "check") {
      auto p = compile(readText(file), file);
      std::cout << p.size() << " type(s) checked\n";
      return 0;
    }
    if (curl_global_init(CURL_GLOBAL_DEFAULT) != CURLE_OK)
      throw std::runtime_error("HTTP initialization failed");
    if (cmd == "mcp" && argc == 3) {
      mcpClient(file);
      return 0;
    }
    if (cmd == "run" && (argc == 4 || argc == 5)) {
      auto args = inputJson(argc == 5 ? argv[4] : "[]", true);
      if (file.ends_with(".json")) {
        App a(file, defaultDataDirectory());
        std::cout << a.execute(argv[3], args).value.dump() << "\n";
      } else
        std::cout << invoke(compile(readText(file), file), argv[3], args).dump()
                  << "\n";
      return 0;
    }
    if (cmd != "serve")
      throw std::runtime_error("Unknown command or invalid arguments");
    std::string host = "127.0.0.1", data = "", cert, key, sandbox, keyExchange, network;
    unsigned port = 8080;
    for (int i = 3; i < argc; i += 2) {
      if (i + 1 == argc)
        throw std::runtime_error("Missing option value");
      std::string k = argv[i], v = argv[i + 1];
      if (k == "--host")
        host = v;
      else if (k == "--data")
        data = v;
      else if (k == "--config")
        setenv("RGL_CONFIG", v.c_str(), 1);
      else if (k == "--sandbox")
        sandbox = v;
      else if (k == "--tls-cert" && !v.empty())
        cert = v;
      else if (k == "--tls-key" && !v.empty())
        key = v;
      else if (k == "--tls-key-exchange")
        keyExchange = v;
      else if (k == "--sandbox-network")
        network = v;
      else if (k == "--port") {
        auto [end, ec] = std::from_chars(v.data(), v.data() + v.size(), port);
        if (ec != std::errc{} || end != v.data() + v.size() || port > 65535)
          throw std::runtime_error("Invalid port");
      } else
        throw std::runtime_error("Unknown option " + k);
    }
    if (cert.empty() != key.empty())
      throw std::runtime_error("Specify both --tls-cert and --tls-key");
    if (data.empty())
      data = privateSettings().value("database", Json::object()).value("directory", "");
    if (data.empty())
      data = defaultDataDirectory();
    if (!sandbox.empty())
      restrictFiles(sandbox, data);
    egress::proxy(); // Rejects an invalid RGL_EGRESS_PROXY before startup.
    App application(file, data);
    if (!sandbox.empty()) {
      // Applied before any thread starts, so every worker and child inherits it.
      if (network.empty())
        if (const char *configured = settingEnvironment("RGL_SANDBOX_NETWORK"))
          network = configured;
      if (!network.empty() && network != "required" && network != "preferred")
        throw std::runtime_error("Use 'required' or 'preferred' for --sandbox-network");
      auto ports = egress::connectPorts(application.config, application.settings);
      std::string list;
      for (auto p : ports)
        list += (list.empty() ? "" : ", ") + std::to_string(p);
      if (restrictNetwork(static_cast<unsigned short>(port), ports, network == "required"))
        std::cerr << "Network sandbox: TCP bind " << port << ", connect " << list
                  << (egress::proxy() ? " (via egress proxy)" : "") << std::endl;
      else
        std::cerr << "Warning: network sandbox unavailable, Linux 6.7 or newer "
                     "(Landlock ABI 4) restricts outgoing TCP ports" << std::endl;
    }
    serve(application, host, static_cast<unsigned short>(port), cert, key,
          !sandbox.empty(), keyExchange);
  } catch (const Error &e) {
    std::cerr << e.where.file << ":" << e.where.line << ":" << e.where.column
              << ": " << e.what() << "\n";
    return 1;
  } catch (const std::exception &e) {
    std::cerr << e.what() << "\n";
    return 1;
  }
}
