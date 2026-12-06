#include "app.hpp"
#include <charconv>
#include <csignal>
#include <curl/curl.h>
#include <iostream>

int main(int argc, char **argv) {
  using namespace wa;
  try {
    std::signal(SIGPIPE, SIG_IGN);
    if (argc == 2 && std::string(argv[1]) == "lsp") {
      languageServer();
      return 0;
    }
    if (argc < 3)
      throw std::runtime_error(
          "Usage: wa check FILE | wa run FILE Class.method '[args]' | wa serve "
          "APP.json [--host IP] [--port PORT] [--data DIR] | wa lsp");
    std::string cmd = argv[1], file = argv[2];
    if (cmd == "check") {
      auto p = compile(readText(file), file);
      std::cout << p.size() << " type(s) checked\n";
      return 0;
    }
    if (curl_global_init(CURL_GLOBAL_DEFAULT) != CURLE_OK)
      throw std::runtime_error("HTTP initialization failed");
    if (cmd == "run" && (argc == 4 || argc == 5)) {
      auto args = Json::parse(argc == 5 ? argv[4] : "[]");
      if (file.ends_with(".json")) {
        App a(file, ".wa-data");
        std::cout << a.execute(argv[3], args).value.dump() << "\n";
      } else
        std::cout << invoke(compile(readText(file), file), argv[3], args).dump()
                  << "\n";
      return 0;
    }
    if (cmd != "serve")
      throw std::runtime_error("Unknown command or invalid arguments");
    std::string host = "127.0.0.1", data = ".wa-data";
    unsigned port = 8080;
    for (int i = 3; i < argc; i += 2) {
      if (i + 1 == argc)
        throw std::runtime_error("Missing option value");
      std::string k = argv[i], v = argv[i + 1];
      if (k == "--host")
        host = v;
      else if (k == "--data")
        data = v;
      else if (k == "--port") {
        auto [end, ec] = std::from_chars(v.data(), v.data() + v.size(), port);
        if (ec != std::errc{} || end != v.data() + v.size() || port > 65535)
          throw std::runtime_error("Invalid port");
      } else
        throw std::runtime_error("Unknown option " + k);
    }
    App application(file, data);
    serve(application, host, static_cast<unsigned short>(port));
  } catch (const Error &e) {
    std::cerr << e.where.file << ":" << e.where.line << ":" << e.where.column
              << ": " << e.what() << "\n";
    return 1;
  } catch (const std::exception &e) {
    std::cerr << e.what() << "\n";
    return 1;
  }
}
