#pragma once
#include "language.hpp"
#include "byte_range.hpp"
#include "public_assets.hpp"
#include <atomic>
#include <condition_variable>
#include <deque>
#include <filesystem>
#include <set>
#include <memory>
#include <mutex>
#include <optional>
#include <sqlite3.h>
#include <thread>

namespace rgl {
namespace fs = std::filesystem;
struct Reply {
  int status = 200;
  std::map<std::string, std::string> headers;
  Json value;
  std::optional<std::string> bytes;
};

class Vault;
class Storefront;
class App {
  std::unique_ptr<sqlite3, decltype(&sqlite3_close)> db{nullptr, sqlite3_close};
  mutable std::mutex dbMutex, eventMutex, wakeMutex;
  std::mutex logMutex;
  int logFd = -1;
  std::condition_variable wake;
  std::jthread runner;
  std::deque<std::pair<uint64_t, Json>> events;
  uint64_t revision = 0;
  Json record(const std::string &, const Json &);
  Json jobs(const std::string &, const Json &);
  void jobLoop(std::stop_token);
  bool runNext();

public:
  fs::path root, data, databaseFile;
  std::map<std::string, fs::path> publicFiles;
  PublicAssets publicAssets;
  Json config, settings, imageNormalization;
  std::string assetPrefix;
  std::string sessionIndex(const std::string &) const;
  Program program;
  std::unique_ptr<Vault> vault;
  std::unique_ptr<Storefront> shop;
  Json fieldRecord(const std::string &, const std::string &, Json, bool) const;
  App(const fs::path &manifest, const fs::path &directory);
  ~App();
  App(const App &) = delete;
  Reply execute(const std::string &target, const Json &args, bool admin = false,
                const std::string *upload = nullptr, const Host &extra = {});
  void startJobs();
  void initLog();
  Json failure(const std::exception &, const char *channel);
  uint64_t cursor() const;
  std::vector<Json> updates(uint64_t &since) const;
  void publish(Json value);
  bool publishedMedia(const std::string &name);
  fs::path storagePath(const std::string &) const;
  std::string readAsset(const std::string &) const;
};
std::string readPublicFile(const fs::path &base, const fs::path &relative,
                           size_t limit = 8 * 1024 * 1024);
Reply readPublicResource(const fs::path &base, const fs::path &relative,
                        size_t limit, const MediaRequest &request);
using OperationCall = std::function<Reply(const std::string &, Json)>;
Reply mcpRequest(App &, const std::string &, const Json &,
                 const OperationCall &);
Json imagePolicy(const Json &privateSettings);
std::string imageFormat(const std::string &bytes);
std::string normalizeProductImage(const std::string &, const Json &policy);
std::string transcodeRecording(const std::string &, const std::string &);
Json documentCapability(App &, const std::string &, const Json &);
Json stripeSessionRequest(const std::string &api, const std::string &secret,
                          const std::string &session, const std::string &body,
                          const std::string &idempotency);
Json integration(App &, const std::string &, const Json &);
void serve(App &, const std::string &host, unsigned short port,
           const std::string &cert = "", const std::string &key = "",
           bool restricted = false, const std::string &keyExchange = "");
void restrictFiles(const fs::path &, const fs::path &);
// Limits TCP bind to the listener and TCP connect to the given ports.
// Returns false when the kernel lacks Landlock ABI 4 and required is false.
bool restrictNetwork(unsigned short listener,
                     const std::set<unsigned short> &connect, bool required);
const char *settingEnvironment(const char *name);
Json privateSettings();
void initSettings(const fs::path &);
void mcpClient(const std::string &);
void languageServer();
} // namespace rgl
