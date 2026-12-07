#include "app.hpp"
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

namespace rgl {
namespace {
struct Fd {
  int fd;
  ~Fd() {
    if (fd >= 0)
      close(fd);
  }
};
} // namespace
Reply readPublicResource(const fs::path &base, const fs::path &relative,
                         size_t limit, const MediaRequest &request) {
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
  auto range = ByteRange::select(st.st_size, request.range);
  Reply reply;
  reply.status = range.status;
  range.headers(reply.headers);
  auto &out = reply.bytes.emplace(request.head ? 0 : range.length, '\0');
  size_t off = 0;
  while (off < out.size()) {
    auto n = pread(dir.fd, out.data() + off, out.size() - off, range.offset + off);
    if (n < 0 && errno == EINTR)
      continue;
    if (n <= 0)
      throw RequestError(404, "missing");
    off += n;
  }
  return reply;
}
std::string readPublicFile(const fs::path &base, const fs::path &relative, size_t limit) {
  auto reply = readPublicResource(base, relative, limit, {});
  return std::move(*reply.bytes);
}
} // namespace rgl
