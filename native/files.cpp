#include "app.hpp"
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

namespace wa {
namespace {
struct Fd {
  int fd;
  ~Fd() {
    if (fd >= 0)
      close(fd);
  }
};
} // namespace
std::string readPublicFile(const fs::path &base, const fs::path &relative,
                           size_t limit) {
  if (relative.empty() || relative.is_absolute() || !base.is_absolute())
    throw RequestError(404, "missing");
  for (const auto &part : relative)
    if (part.empty() || part.string().starts_with("."))
      throw RequestError(404, "missing");
  auto path = base.relative_path() / relative;
  Fd dir{open("/", O_PATH | O_DIRECTORY | O_CLOEXEC)};
  for (auto it = path.begin(); it != path.end(); ++it) {
    if (it->empty() || *it == "." || *it == "..")
      throw RequestError(404, "missing");
    bool last = std::next(it) == path.end();
    int next =
        openat(dir.fd, it->c_str(),
               O_NOFOLLOW | O_CLOEXEC |
                   (last ? (O_RDONLY | O_NONBLOCK) : (O_DIRECTORY | O_PATH)));
    if (next < 0)
      throw RequestError(404, "missing");
    close(dir.fd);
    dir.fd = next;
  }
  struct stat st{};
  if (fstat(dir.fd, &st) || !S_ISREG(st.st_mode) || st.st_nlink != 1 ||
      st.st_size < 0 || static_cast<size_t>(st.st_size) > limit)
    throw RequestError(404, "missing");
  std::string out(st.st_size, '\0');
  size_t off = 0;
  while (off < out.size()) {
    auto n = read(dir.fd, out.data() + off, out.size() - off);
    if (n < 0 && errno == EINTR)
      continue;
    if (n <= 0)
      throw RequestError(404, "missing");
    off += n;
  }
  return out;
}
} // namespace wa
