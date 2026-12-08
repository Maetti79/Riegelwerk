#include "app.hpp"
#include "vault.hpp"
#include <chrono>
#include <fcntl.h>
#include <set>
#include <sys/stat.h>
#include <unistd.h>

namespace rgl {
namespace {
int openLog(const fs::path &p) {
  int fd =
      open(p.c_str(),
           O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK,
           0600);
  struct stat st{};
  if (fd < 0 || fstat(fd, &st) || !S_ISREG(st.st_mode) || st.st_nlink != 1 ||
      st.st_uid != geteuid() || fchmod(fd, 0600)) {
    if (fd >= 0)
      close(fd);
    throw std::runtime_error("Cannot open private server error log");
  }
  return fd;
}
} // namespace
void App::initLog() {
  std::lock_guard lock(logMutex);
  if (logFd < 0)
    logFd = openLog(data / "error.log");
}
Json App::failure(const std::exception &e, const char *channel) {
  const auto *request = dynamic_cast<const RequestError *>(&e);
  int status = request ? request->status : 500;
  std::string reason = request ? request->what() : "internal";
  static const std::set<std::string> known = {"paymentUnavailable", "paymentPending", "paymentAmount", "login",
                                              "adminOnly",
                                              "credentials",
                                              "accountExists",
                                              "busy",
                                              "credentialsRequired",
                                              "configureClientCredentials",
                                              "useClientCredentials",
                                              "keyConflict",
                                              "image",
                                              "form",
                                              "emptyCart",
                                              "cartChanged",
                                              "unavailable",
                                              "missing",
                                              "useHttp",
                                              "accept",
                                              "version",
                                              "origin",
                                              "mediaFormat",
                                              "chunkOrder",
                                              "recordingLimit",
                                              "mailUnavailable",
                                              "mailUnverified",
                                              "passkeyFailed",
                                              "passkeyPending",
                                              "passkeyUnavailable","merchantIncomplete","voucherInvalid","categoryInUse","taxClassInUse","outOfStock","incomplete","paymentUnavailable","paymentPending","paymentAmount","tokenInvalid","orderState","nothingToRefund","scope","stepUp","keyLimit"};
  static const std::set<std::string> fields = {
      "name",   "id",       "key",       "qty",     "email",    "password",
      "street", "city",     "postal",    "country", "terms",    "status",
      "after",  "price",    "rank",      "size",    "category", "image",
      "brand",  "logo",     "accent",    "ink",     "paper",    "surface",
      "font",   "fontSize", "titleSize", "radius",  "space",    "padding",
      "margin", "shadow",   "header",    "footer",  "side",     "description",
      "kind",   "material", "active","currency","address","usdPrice","billing","voucher","expectedTotal",
      "prices","stock","type","download","taxClass","taxClasses","currencies","downloads","taxRateBps","data",
      "content","message","subject","body","lang","amount","tracking","carrier","reason","title","intro","footer",
      "state","note","scopes","days","pages"};
  if (!known.contains(reason) &&
      !(reason.starts_with("field.") && fields.contains(reason.substr(6))))
    reason = status >= 500   ? "internal"
             : status == 404 ? "missing"
             : status == 403 ? "adminOnly"
             : status == 401 ? "login"
                             : "form";
  auto ref = randomHex(12);
  Json safe = {{"error", reason}, {"reference", ref}, {"status", status}};
  if (reason == "login")
    safe["next"] = {"account.login", "account.register"};
  auto record =
      Json{{"time", std::chrono::duration_cast<std::chrono::milliseconds>(
                        std::chrono::system_clock::now().time_since_epoch())
                        .count()},
           {"reference", ref},
           {"channel", channel},
           {"status", status},
           {"code", reason}}
          .dump() +
      "\n";
  std::lock_guard lock(logMutex);
  if (logFd >= 0) {
    struct stat st{};
    if (fstat(logFd, &st) == 0 && st.st_size >= 4 * 1024 * 1024) {
      if (rename((data / "error.log").c_str(),
                 (data / "error.log.1").c_str()) == 0) {
        try {
          int fresh = openLog(data / "error.log");
          close(logFd);
          logFd = fresh;
        } catch (const std::exception &) {
        }
      }
    }
    size_t offset = 0;
    while (offset < record.size()) {
      auto n = write(logFd, record.data() + offset, record.size() - offset);
      if (n < 0 && errno == EINTR)
        continue;
      if (n <= 0)
        break;
      offset += n;
    }
  }
  return safe;
}
} // namespace rgl
