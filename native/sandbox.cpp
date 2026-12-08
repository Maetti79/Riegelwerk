#include "app.hpp"
#include <fcntl.h>
#include <linux/landlock.h>
#include <set>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <unistd.h>

namespace rgl {
void restrictFiles(const fs::path &project, const fs::path &data) {
  if (geteuid() == 0)
    throw std::runtime_error("Run the sandbox as an unprivileged user");
  auto root = fs::canonical(project);
  if (root == "/" || root.string().starts_with("/tmp/") || root == "/tmp" ||
      root.string().starts_with("/uploads/") || root == "/uploads")
    throw std::runtime_error(
        "Use a read-only project directory outside the writable roots");
  auto state = fs::weakly_canonical(data).string();
  if (!state.starts_with("/uploads/") && !state.starts_with("/tmp/"))
    throw std::runtime_error("Private data must be below /uploads or /tmp");
  int abi = syscall(SYS_landlock_create_ruleset, nullptr, 0,
                    LANDLOCK_CREATE_RULESET_VERSION);
  if (abi < 3)
    throw std::runtime_error(
        "File sandbox requires Linux Landlock ABI 3 or newer");
  const uint64_t ro =
                     LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_READ_DIR,
                 rx = ro | LANDLOCK_ACCESS_FS_EXECUTE;
  uint64_t rw = ro | LANDLOCK_ACCESS_FS_WRITE_FILE |
                LANDLOCK_ACCESS_FS_REMOVE_DIR | LANDLOCK_ACCESS_FS_REMOVE_FILE |
                LANDLOCK_ACCESS_FS_MAKE_DIR | LANDLOCK_ACCESS_FS_MAKE_REG |
                LANDLOCK_ACCESS_FS_TRUNCATE;
  landlock_ruleset_attr rules{};
  rules.handled_access_fs = (LANDLOCK_ACCESS_FS_TRUNCATE << 1) - 1;
  int fd = syscall(SYS_landlock_create_ruleset, &rules, sizeof(rules), 0);
  if (fd < 0)
    throw std::runtime_error("Cannot create file sandbox");
  auto allow = [&](const fs::path &p, uint64_t access, bool required = false) {
    int path = open(p.c_str(), O_PATH | O_CLOEXEC);
    if (path < 0) {
      if (required)
        throw std::runtime_error("Missing sandbox directory");
      return;
    }
    landlock_path_beneath_attr a{};
    a.parent_fd = path;
    a.allowed_access = access;
    int rc =
        syscall(SYS_landlock_add_rule, fd, LANDLOCK_RULE_PATH_BENEATH, &a, 0);
    close(path);
    if (rc)
      throw std::runtime_error("Cannot install file sandbox rule");
  };
  allow(root, ro, true);
  allow("/tmp", rw, true);
  allow("/uploads", rw);
  for (auto path : {"/usr/lib", "/usr/lib64", "/lib", "/lib64"})
    allow(path, rx);
  for (auto path :
       {"/etc/ssl/certs", "/etc/fonts", "/usr/share/fonts",
        "/var/cache/fontconfig", "/usr/share/zoneinfo",
        "/usr/share/ImageMagick-6", "/usr/share/ImageMagick-7", "/etc/ImageMagick-6", "/etc/ImageMagick-7"})
    allow(path, ro);
  for (auto path : {"/etc/resolv.conf", "/etc/hosts", "/etc/nsswitch.conf",
                    "/etc/localtime", "/etc/ssl/openssl.cnf", "/dev/urandom"})
    allow(path, LANDLOCK_ACCESS_FS_READ_FILE);
  allow("/dev/null",
        LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_WRITE_FILE);
  for (auto path : {"/usr/bin/curl", "/usr/bin/wget", "/usr/bin/ffmpeg",
                    "/usr/bin/convert", "/usr/bin/magick", "/usr/bin/prlimit"})
    allow(path, LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_EXECUTE);
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) ||
      syscall(SYS_landlock_restrict_self, fd, 0))
    throw std::runtime_error("Cannot enforce file sandbox");
  close(fd);
}
bool restrictNetwork(unsigned short listener,
                     const std::set<unsigned short> &connect, bool required) {
  int abi = syscall(SYS_landlock_create_ruleset, nullptr, 0,
                    LANDLOCK_CREATE_RULESET_VERSION);
  if (abi < 4) {
    if (required)
      throw std::runtime_error(
          "Network sandbox requires Linux Landlock ABI 4 or newer (Linux 6.7)");
    return false;
  }
  // A second Landlock layer: TCP bind and connect are denied except for the
  // listener and the ports the configuration needs. UDP (DNS) is unaffected.
  landlock_ruleset_attr rules{};
  rules.handled_access_net =
      LANDLOCK_ACCESS_NET_BIND_TCP | LANDLOCK_ACCESS_NET_CONNECT_TCP;
  int fd = syscall(SYS_landlock_create_ruleset, &rules, sizeof(rules), 0);
  if (fd < 0)
    throw std::runtime_error("Cannot create network sandbox");
  auto allow = [&](unsigned short port, uint64_t access) {
    landlock_net_port_attr a{};
    a.allowed_access = access;
    a.port = port;
    if (syscall(SYS_landlock_add_rule, fd, LANDLOCK_RULE_NET_PORT, &a, 0)) {
      close(fd);
      throw std::runtime_error("Cannot install network sandbox rule");
    }
  };
  allow(listener, LANDLOCK_ACCESS_NET_BIND_TCP);
  for (auto port : connect)
    allow(port, LANDLOCK_ACCESS_NET_CONNECT_TCP);
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) ||
      syscall(SYS_landlock_restrict_self, fd, 0)) {
    close(fd);
    throw std::runtime_error("Cannot enforce network sandbox");
  }
  close(fd);
  return true;
}
} // namespace rgl
