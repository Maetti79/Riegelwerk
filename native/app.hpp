#pragma once
#include "language.hpp"
#include <atomic>
#include <condition_variable>
#include <deque>
#include <filesystem>
#include <memory>
#include <mutex>
#include <optional>
#include <sqlite3.h>
#include <thread>

namespace wa {
namespace fs = std::filesystem;
struct Reply {
  int status = 200;
  std::map<std::string, std::string> headers;
  Json value;
  std::optional<std::string> bytes;
};

class App {
  std::unique_ptr<sqlite3, decltype(&sqlite3_close)> db{nullptr, sqlite3_close};
  mutable std::mutex dbMutex, eventMutex, wakeMutex;
  std::condition_variable wake;
  std::jthread runner;
  std::deque<std::pair<uint64_t, Json>> events;
  uint64_t revision = 0;
  Json record(const std::string &, const Json &);
  Json jobs(const std::string &, const Json &);
  void jobLoop(std::stop_token);
  bool runNext();

public:
  fs::path root, data;
  Json config;
  Program program;
  App(const fs::path &manifest, const fs::path &directory);
  ~App();
  App(const App &) = delete;
  Reply execute(const std::string &target, const Json &args, bool admin = false,
                const std::string *upload = nullptr);
  void startJobs();
  uint64_t cursor() const;
  std::vector<Json> updates(uint64_t &since) const;
  void publish(Json value);
  fs::path storagePath(const std::string &) const;
  std::string readAsset(const std::string &) const;
};
Json integration(App &, const std::string &, const Json &);
void serve(App &, const std::string &host, unsigned short port);
void languageServer();
} // namespace wa
