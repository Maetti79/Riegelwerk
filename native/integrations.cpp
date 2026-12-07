#include "app.hpp"
#include "input_json.hpp"
#include <algorithm>
#include <archive.h>
#include <archive_entry.h>
#include <array>
#include <cerrno>
#include <csignal>
#include <curl/curl.h>
#include "egress.hpp"
#include <fcntl.h>
#include <fstream>
#include <libxml/parser.h>
#include <poll.h>
#include <regex>
#include <set>
#include <semaphore>
#include <spawn.h>
#include <sys/wait.h>
#include <unistd.h>

namespace rgl {
namespace {
constexpr size_t limit = 8 * 1024 * 1024;
void writeFile(const fs::path &path, const std::string &data) {
  if (data.size() > limit + 65536)
    throw std::runtime_error("File too large");
  fs::create_directories(path.parent_path());
  std::string temp = (path.parent_path() / ".rgl-tmp-XXXXXX").string();
  int fd = mkstemp(temp.data());
  if (fd < 0)
    throw std::runtime_error("Cannot create file");
  size_t offset = 0;
  while (offset < data.size()) {
    ssize_t n = write(fd, data.data() + offset, data.size() - offset);
    if (n < 0 && errno == EINTR)
      continue;
    if (n <= 0)
      break;
    offset += n;
  }
  bool good = close(fd) == 0 && offset == data.size() &&
              rename(temp.c_str(), path.c_str()) == 0;
  if (!good) {
    unlink(temp.c_str());
    throw std::runtime_error("Cannot save file");
  }
}
std::vector<std::string> files(App &app, const std::string &folder) {
  std::vector<std::string> out;
  auto base = folder.empty() ? app.data / "files" : app.storagePath(folder);
  if (!fs::exists(base))
    return out;
  for (const auto &item : fs::recursive_directory_iterator(base)) {
    if (item.is_symlink() || !item.is_regular_file() ||
        item.path().filename().string().starts_with(".rgl-tmp-"))
      continue;
    out.push_back(
        item.path().lexically_relative(app.data / "files").generic_string());
    if (out.size() > 1000)
      throw std::runtime_error("Too many files");
  }
  std::sort(out.begin(), out.end());
  return out;
}
std::string process(const std::vector<std::string> &command,
                    const std::string &input, size_t maxOut) {
  if (command.empty() || command.front().empty() || command.front()[0] != '/')
    throw std::runtime_error("Expected absolute program path");
  std::unique_ptr<FILE, decltype(&fclose)> in(tmpfile(), fclose);
  if (!in || fwrite(input.data(), 1, input.size(), in.get()) != input.size())
    throw std::runtime_error("Cannot prepare process input");
  rewind(in.get());
  int port[2];
  if (pipe2(port, O_CLOEXEC) < 0)
    throw std::runtime_error("Cannot open process pipe");
  posix_spawn_file_actions_t actions;
  posix_spawn_file_actions_init(&actions);
  posix_spawn_file_actions_adddup2(&actions, fileno(in.get()), 0);
  posix_spawn_file_actions_adddup2(&actions, port[1], 1);
  posix_spawn_file_actions_addopen(&actions, 2, "/dev/null", O_WRONLY, 0);
  posix_spawn_file_actions_addclosefrom_np(&actions, 3);
  std::vector<char *> argv;
  for (const auto &s : command)
    argv.push_back(const_cast<char *>(s.c_str()));
  argv.push_back(nullptr);
  std::vector<std::string> variables{"LANG=C", "PATH=/usr/bin:/bin"};
  for (auto &v : egress::childEnvironment())
    variables.push_back(std::move(v));
  std::vector<char *> envp;
  for (auto &v : variables)
    envp.push_back(v.data());
  envp.push_back(nullptr);
  pid_t pid;
  posix_spawnattr_t attr;
  posix_spawnattr_init(&attr);
  posix_spawnattr_setflags(&attr, POSIX_SPAWN_SETPGROUP);
  posix_spawnattr_setpgroup(&attr, 0);
  int rc = posix_spawn(&pid, argv[0], &actions, &attr, argv.data(), envp.data());
  posix_spawn_file_actions_destroy(&actions);
  posix_spawnattr_destroy(&attr);
  close(port[1]);
  if (rc) {
    close(port[0]);
    throw std::runtime_error("Program could not start");
  }
  fcntl(port[0], F_SETFL, O_NONBLOCK);
  auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(15);
  std::string out;
  int status = 0;
  bool end = false, done = false;
  while (std::chrono::steady_clock::now() < deadline && !(end && done) &&
         out.size() <= maxOut) {
    pollfd p{port[0], POLLIN, 0};
    poll(&p, 1, 25);
    char buf[16384];
    ssize_t n = read(port[0], buf, sizeof(buf));
    if (n > 0)
      out.append(buf, n);
    else if (n == 0)
      end = true;
    if (!done)
      done = waitpid(pid, &status, WNOHANG) == pid;
    if (end && !done)
      std::this_thread::sleep_for(std::chrono::milliseconds(10));
  }
  close(port[0]);
  if (!(end && done) || out.size() > maxOut) {
    kill(-pid, SIGKILL);
    if (!done)
      waitpid(pid, &status, 0);
    throw std::runtime_error("Process limit exceeded");
  }
  if (!WIFEXITED(status) || WEXITSTATUS(status))
    throw std::runtime_error("Program failed");
  return out;
}
struct Response {
  long status;
  std::string body, type;
};
struct Endpoint {
  std::string url;
  Json headers;
};
Endpoint endpoint(App &app, const Json &a, const std::string &verb) {
  auto services = app.config.value("services", Json::object());
  auto cfg = services.at(a.at(0).get<std::string>());
  auto base = cfg.at("base").get<std::string>();
  auto path = a.at(1).get<std::string>();
  auto methods = cfg.value("methods", Json::array({"GET"}));
  if (std::find(methods.begin(), methods.end(), verb) == methods.end())
    throw std::runtime_error("HTTP method unavailable");
  if (!std::regex_match(
          base,
          std::regex(
              R"(https://[a-zA-Z0-9.-]+(:[0-9]+)?(/[a-zA-Z0-9_./-]*)?|http://127\.0\.0\.1(:[0-9]+)?(/[a-zA-Z0-9_./-]*)?)")))
    throw std::runtime_error("Invalid service base");
  if (path.size() > 4096 || path.starts_with("//") ||
      path.find_first_of("\\#\r\n") != path.npos ||
      path.find("://") != path.npos)
    throw std::runtime_error("Expected relative API path");
  auto raw = path.substr(0, path.find('?'));
  if (raw.find('%') != raw.npos)
    throw std::runtime_error("Encoded path segments unsupported");
  for (auto &segment : fs::path(raw))
    if (segment == ".." || segment == ".")
      throw std::runtime_error("Invalid API path");
  if (!base.ends_with("/"))
    base += "/";
  if (path.starts_with("/"))
    path.erase(0, 1);
  return {base + path, cfg.value("headers", Json::object())};
}
size_t capture(char *ptr, size_t size, size_t n, void *context) {
  auto &out = *static_cast<std::string *>(context);
  size_t count = size * n;
  if (out.size() + count > limit)
    return 0;
  out.append(ptr, count);
  return count;
}
Response http(Endpoint e, const std::string &method,
              const std::string &data = "", bool sendBody = false) {
  if (data.size() > 2 * 1024 * 1024)
    throw std::runtime_error("Request too large");
  std::unique_ptr<CURL, decltype(&curl_easy_cleanup)> c(curl_easy_init(),
                                                        curl_easy_cleanup);
  if (!c)
    throw std::runtime_error("Cannot initialize HTTP");
  auto h = c.get();
  Response r{};
  curl_easy_setopt(h, CURLOPT_URL, e.url.c_str());
  curl_easy_setopt(h, CURLOPT_CUSTOMREQUEST, method.c_str());
  curl_easy_setopt(h, CURLOPT_PROTOCOLS_STR, "http,https");
  curl_easy_setopt(h, CURLOPT_FOLLOWLOCATION, 0L);
  egress::configureClient(h);
  curl_easy_setopt(h, CURLOPT_TIMEOUT, 15L);
  curl_easy_setopt(h, CURLOPT_NOSIGNAL, 1L);
  curl_easy_setopt(h, CURLOPT_WRITEFUNCTION, capture);
  curl_easy_setopt(h, CURLOPT_WRITEDATA, &r.body);
  if (sendBody) {
    curl_easy_setopt(h, CURLOPT_POSTFIELDS, data.data());
    curl_easy_setopt(h, CURLOPT_POSTFIELDSIZE, static_cast<long>(data.size()));
  }
  curl_slist *list = nullptr;
  for (const auto &[key, v] : e.headers.items()) {
    auto value = v.get<std::string>();
    if (!std::regex_match(key, std::regex("[A-Za-z0-9-]+")) ||
        value.find_first_of("\r\n") != value.npos) {
      curl_slist_free_all(list);
      throw std::runtime_error("Invalid service header");
    }
    list = curl_slist_append(list, (key + ": " + value).c_str());
  }
  std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)> cleanup(
      list, curl_slist_free_all);
  curl_easy_setopt(h, CURLOPT_HTTPHEADER, list);
  if (curl_easy_perform(h) != CURLE_OK)
    throw std::runtime_error("API transport error");
  curl_easy_getinfo(h, CURLINFO_RESPONSE_CODE, &r.status);
  if (r.status >= 300 && r.status < 400)
    throw std::runtime_error("API redirect refused");
  char *type = nullptr;
  curl_easy_getinfo(h, CURLINFO_CONTENT_TYPE, &type);
  if (type)
    r.type = type;
  return r;
}
std::string escXML(const std::string &s) {
  std::string out;
  for (char c : s) {
    if (c == '<')
      out += "&lt;";
    else if (c == '>')
      out += "&gt;";
    else if (c == '&')
      out += "&amp;";
    else if (c == '"')
      out += "&quot;";
    else
      out += c;
  }
  return out;
}
std::string xmlName(const std::string &s) {
  if (!std::regex_match(s, std::regex("[A-Za-z_][A-Za-z_0-9.-]*")))
    throw std::runtime_error("Invalid XML name");
  return s;
}
std::string fields(const Json &j, int level = 0) {
  if (level > 32)
    throw std::runtime_error("SOAP document too deep");
  if (!j.is_object())
    return escXML(j.is_string() ? j.get<std::string>()
                  : j.is_null() ? ""
                                : j.dump());
  std::string out;
  for (auto &[key, v] : j.items()) {
    auto tag = "m:" + xmlName(key);
    auto add = [&](const Json &x) {
      out += "<" + tag + ">" + fields(x, level + 1) + "</" + tag + ">";
    };
    if (v.is_array())
      for (auto &item : v)
        add(item);
    else
      add(v);
  }
  return out;
}
bool tagged(xmlNode *node, const char *name, const std::string &ns) {
  return node && node->type == XML_ELEMENT_NODE &&
         xmlStrEqual(node->name, BAD_CAST name) && node->ns &&
         xmlStrEqual(node->ns->href, BAD_CAST ns.c_str());
}
Json soap(App &app, const Json &a) {
  auto e = endpoint(app, a, "POST");
  std::string ns = a.at(2), op = xmlName(a.at(3)),
              action = a.size() > 5 ? a[5].get<std::string>() : ns + "/" + op;
  auto version = a.size() > 6 ? a[6].get<std::string>() : "1.1";
  if ((version != "1.1" && version != "1.2") ||
      action.find_first_of("\"\r\n") != action.npos)
    throw std::runtime_error("Invalid SOAP options");
  std::string env = version == "1.1"
                        ? "http://schemas.xmlsoap.org/soap/envelope/"
                        : "http://www.w3.org/2003/05/soap-envelope";
  std::string body = "<s:Envelope xmlns:s=\"" + env + "\" xmlns:m=\"" +
                     escXML(ns) + "\"><s:Body><m:" + op + ">" +
                     fields(a.size() > 4 ? a[4] : Json::object()) +
                     "</m:" + op + "></s:Body></s:Envelope>";
  e.headers["Content-Type"] =
      version == "1.1"
          ? "text/xml; charset=utf-8"
          : "application/soap+xml; charset=utf-8; action=\"" + action + "\"";
  if (version == "1.1")
    e.headers["SOAPAction"] = "\"" + action + "\"";
  auto r = http(e, "POST", body, true);
  std::unique_ptr<xmlDoc, decltype(&xmlFreeDoc)> doc(
      xmlReadMemory(r.body.data(), r.body.size(), nullptr, nullptr,
                    XML_PARSE_NONET | XML_PARSE_NOERROR | XML_PARSE_NOWARNING),
      xmlFreeDoc);
  if (!doc || doc->intSubset || doc->extSubset ||
      !tagged(xmlDocGetRootElement(doc.get()), "Envelope", env))
    throw std::runtime_error("Invalid SOAP envelope");
  auto n = xmlDocGetRootElement(doc.get())->children;
  while (n && !tagged(n, "Body", env))
    n = n->next;
  if (!n)
    throw std::runtime_error("Missing SOAP body");
  for (auto c = n->children; c; c = c->next)
    if (tagged(c, "Fault", env))
      throw std::runtime_error("SOAP Fault");
  if (r.status < 200 || r.status >= 300)
    throw std::runtime_error("SOAP HTTP error");
  return r.body;
}
Json zipFiles(App &app, const Json &a) {
  std::string destination = a.at(0);
  auto output = app.storagePath(destination);
  if (!destination.ends_with(".zip") || !a.at(1).is_array() || a[1].empty())
    throw std::runtime_error("Expected ZIP destination and file list");
  std::set<std::string> names;
  for (auto &v : a[1]) {
    std::string n = v;
    app.storagePath(n);
    names.insert(n);
    if (n.ends_with("/"))
      for (auto &child : files(app, n))
        names.insert(child);
    if (names.size() > 256)
      throw std::runtime_error("Too many ZIP members");
  }
  names.erase(destination);
  std::vector<char> buffer(limit + 65536);
  size_t used = 0, total = 0;
  std::unique_ptr<archive, decltype(&archive_write_free)> ar(
      archive_write_new(), archive_write_free);
  archive_write_set_format_zip(ar.get());
  if (archive_write_open_memory(ar.get(), buffer.data(), buffer.size(),
                                &used) != ARCHIVE_OK)
    throw std::runtime_error("Cannot open ZIP");
  for (const auto &n : names) {
    bool dir = n.ends_with("/");
    auto bytes = dir ? "" : readText(app.storagePath(n), limit - total);
    total += bytes.size();
    std::unique_ptr<archive_entry, decltype(&archive_entry_free)> e(
        archive_entry_new(), archive_entry_free);
    archive_entry_set_pathname(e.get(), n.c_str());
    archive_entry_set_size(e.get(), bytes.size());
    archive_entry_set_filetype(e.get(), dir ? AE_IFDIR : AE_IFREG);
    archive_entry_set_perm(e.get(), dir ? 0755 : 0644);
    if (archive_write_header(ar.get(), e.get()) != ARCHIVE_OK ||
        archive_write_data(ar.get(), bytes.data(), bytes.size()) !=
            static_cast<ssize_t>(bytes.size()))
      throw std::runtime_error("Cannot write ZIP entry");
  }
  if (archive_write_close(ar.get()) != ARCHIVE_OK)
    throw std::runtime_error("Cannot finalize ZIP");
  writeFile(output, std::string(buffer.data(), used));
  return {{"path", destination}, {"entries", names.size()}, {"bytes", used}};
}
// Only fixed raster coders may read stdin. The child has hard limits independent
// of the ImageMagick policy installed by the operator.
std::string convertRaster(const std::string &src, int width, int height,
                          const std::string &format, int quality) {
  const auto source = imageFormat(src);
  if (source.empty()) throw RequestError(400, "image");
  static std::counting_semaphore<2> workers(2);
  if (!workers.try_acquire()) throw RequestError(429, "busy");
  struct Release {
    std::counting_semaphore<2> &slots;
    ~Release() { slots.release(); }
  } release{workers};
  std::vector<std::string> command = {
      "/usr/bin/prlimit", "--as=536870912:536870912", "--cpu=10:10",
      "--nofile=64:64", "--fsize=16777216:16777216", "--",
      fs::exists("/usr/bin/magick") ? "/usr/bin/magick" : "/usr/bin/convert",
      "-limit", "thread", "1", "-limit", "memory", "64MiB", "-limit", "map", "0",
      "-limit", "disk", "0", "-limit", "width", "8192", "-limit", "height", "8192",
      source + ":-[0]", "-auto-orient", "-colorspace", "sRGB", "-strip", "-thumbnail",
      std::to_string(width) + "x" + std::to_string(height) + ">"};
  if (format == "webp") {
    command.insert(command.end(), {"-quality", std::to_string(quality), "-define", "webp:method=4"});
  } else {
    command.insert(command.end(), {"-define", "png:exclude-chunks=date,time,tEXt,zTXt,iTXt,eXIf"});
  }
  command.push_back(format + ":-");
  try {
    auto output = process(command, src, limit);
    if (imageFormat(output) == format) return output;
  } catch (const std::runtime_error &) {
    // Decoder stderr and local OS details never enter a public response.
  }
  throw RequestError(422, "image");
}
} // namespace

Json stripeSessionRequest(const std::string &api, const std::string &secret,
                          const std::string &session, const std::string &body,
                          const std::string &idempotency) {
  Json headers = {{"Authorization", "Bearer " + secret},
                  {"Stripe-Version", "2026-11-18.endive"}};
  if (session.empty()) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    headers["Idempotency-Key"] = idempotency;
  }
  try {
    auto response = http({api + (session.empty() ? "" : "/" + session), headers},
                         session.empty() ? "POST" : "GET", body, session.empty());
    if (response.status == 200) {
      auto value = inputJson(response.body);
      if (value.is_object()) return value;
    }
  } catch (const std::exception &) {
    // Stripe responses, authorization headers and checkout URLs stay private.
  }
  throw RequestError(502, "paymentUnavailable");
}

std::string imageFormat(const std::string &bytes) {
  if (bytes.size() < 12) return {};
  if (bytes.starts_with("\x89PNG\r\n\x1a\n")) return "png";
  if (bytes.starts_with("\xff\xd8\xff")) return "jpeg";
  if (bytes.starts_with("RIFF") && bytes.compare(8, 4, "WEBP") == 0) return "webp";
  return {};
}
Json imagePolicy(const Json &settings) {
  const auto policy = settings.value("imageNormalization", Json::object());
  if (!policy.is_object()) throw std::runtime_error("Invalid image normalization settings");
  auto format = policy.value("format", Json("webp"));
  auto edge = policy.value("maxEdge", Json(1600));
  auto quality = policy.value("quality", Json(82));
  if ((format != "webp" && format != "png") || !edge.is_number_integer() ||
      edge < 1 || edge > 2048 || !quality.is_number_integer() || quality < 1 || quality > 100)
    throw std::runtime_error("Invalid image normalization settings");
  return {{"format",format},{"maxEdge",edge},{"quality",quality}};
}
std::string normalizeProductImage(const std::string &bytes, const Json &policy) {
  return convertRaster(bytes,policy.at("maxEdge"),policy.at("maxEdge"),
                       policy.at("format"),policy.at("quality"));
}

std::string transcodeRecording(const std::string &raw,
                               const std::string &kind) {
  const bool webm = raw.starts_with("\x1a\x45\xdf\xa3");
  const bool mp4 = raw.size() > 8 && raw.substr(4, 4) == "ftyp";
  if (!webm && !mp4)
    throw RequestError(400, "mediaFormat");
  std::vector<std::string> cmd = {"/usr/bin/ffmpeg",
                                  "-nostdin",
                                  "-v",
                                  "error",
                                  "-max_alloc",
                                  "67108864",
                                  "-protocol_whitelist",
                                  "pipe",
                                  "-threads",
                                  "1",
                                  "-max_pixels",
                                  "2073600",
                                  "-f",
                                  webm ? "matroska" : "mov",
                                  "-i",
                                  "pipe:0",
                                  "-map_metadata",
                                  "-1",
                                  "-t",
                                  "60",
                                  "-threads",
                                  "1",
                                  "-filter_threads",
                                  "1"};
  if (kind == "audio")
    cmd.insert(cmd.end(), {"-map", "0:a:0", "-vn", "-ac", "1", "-c:a",
                           "libmp3lame", "-b:a", "96k", "-f", "mp3"});
  else
    cmd.insert(cmd.end(), {"-map",
                           "0:v:0",
                           "-map",
                           "0:a:0?",
                           "-vf",
                           "scale=640:360:force_original_aspect_ratio=decrease,"
                           "pad=640:360:(ow-iw)/2:(oh-ih)/2",
                           "-r",
                           "20",
                           "-pix_fmt",
                           "yuv420p",
                           "-c:v",
                           "libx264",
                           "-preset",
                           "ultrafast",
                           "-b:v",
                           "650k",
                           "-c:a",
                           "aac",
                           "-movflags",
                           "frag_keyframe+empty_moov",
                           "-f",
                           "mp4"});
  cmd.push_back("pipe:1");
  try {
    return process(cmd, raw, 12 * 1024 * 1024);
  } catch (const std::exception &) {
    throw RequestError(422, "mediaFormat");
  }
}
Json integration(App &app, const std::string &op, const Json &a) {
  if (op == "file.list")
    return files(app, a.empty() ? "" : a[0].get<std::string>());
  if (op.starts_with("file.")) {
    auto p = app.storagePath(a.at(0));
    if (op == "file.read")
      return readText(p, limit);
    if (op == "file.size")
      return fs::is_regular_file(p) ? Json(fs::file_size(p)) : Json(nullptr);
    if (op == "file.write") {
      writeFile(p, a.at(1).get<std::string>());
      return a[0];
    }
    if (op == "file.remove")
      return fs::is_regular_file(p) && fs::remove(p);
  }
  if (op == "zip.create")
    return zipFiles(app, a);
  if (op == "image.resize") {
    int w = a.at(2), h = a.at(3);
    if (w < 1 || h < 1 || int64_t(w) * h > 4000000 ||
        !a.at(1).get<std::string>().ends_with(".png"))
      throw std::runtime_error("Invalid thumbnail dimensions or format");
    auto src = readText(app.storagePath(a.at(0)), limit);
    auto output = convertRaster(src, w, h, "png", 82);
    if (output.size() < 24 || !output.starts_with("\x89PNG"))
      throw std::runtime_error("Invalid thumbnail");
    auto dim = [&](int i) {
      uint32_t x = 0;
      for (int j = 0; j < 4; ++j)
        x = x * 256 + static_cast<unsigned char>(output[i + j]);
      return x;
    };
    writeFile(app.storagePath(a.at(1)), output);
    return {{"path", a[1]}, {"width", dim(16)}, {"height", dim(20)}};
  }
  if (op == "shell.run") {
    auto profiles = app.config.value("shellProfiles", Json::object());
    auto p = profiles.at(a.at(0).get<std::string>());
    std::vector<std::string> args = p.at("args");
    args.insert(args.begin(), p.at("program").get<std::string>());
    auto input = a.size() > 1 ? a[1].get<std::string>() : "";
    if (input.size() > 65536)
      throw std::runtime_error("Process input too large");
    return process(args, input, 1024 * 1024);
  }
  if (op == "shell.curl" || op == "shell.wget") {
    auto e = endpoint(app, a, "GET");
    if (!e.headers.empty())
      throw std::runtime_error("Use api.request for configured headers");
    if (op == "shell.curl") {
      auto text = process({"/usr/bin/curl", "-q", "--globoff", "--silent",
                           "--fail", "--max-time", "14", "--write-out",
                           "\n%{http_code}", "--", e.url},
                          "", limit);
      auto i = text.rfind('\n');
      if (i == text.npos || text.substr(i + 1, 1) != "2")
        throw std::runtime_error("HTTP error");
      return text.substr(0, i);
    }
    auto out = process({"/usr/bin/wget", "--no-config", "--no-hsts", "--quiet",
                        "--tries=1", "--timeout=14", "--max-redirect=0", "-O",
                        "-", "--", e.url},
                       "", limit);
    writeFile(app.storagePath(a.at(2)), out);
    return a[2];
  }
  if (op == "soap.call")
    return soap(app, a);
  if (op == "api.request" || op == "api.download" || op == "api.get" ||
      op == "api.post") {
    std::string m = op == "api.post" ? "POST"
                    : op == "api.request" && a.size() > 2
                        ? a.at(2).get<std::string>()
                        : "GET";
    auto e = endpoint(app, a, m);
    bool send = op == "api.post" ||
                (op == "api.request" && a.size() > 3 && !a[3].is_null());
    if (send)
      e.headers["Content-Type"] = "application/json";
    auto r = http(
        e, m, send ? (op == "api.post" ? a.at(2) : a.at(3)).dump() : "", send);
    bool ok = r.status >= 200 && r.status < 300;
    if (op == "api.request")
      return {
          {"status", r.status}, {"ok", ok}, {"type", r.type}, {"text", r.body}};
    if (!ok)
      throw std::runtime_error("HTTP error " + std::to_string(r.status));
    if (op == "api.download") {
      writeFile(app.storagePath(a.at(2)), r.body);
      return a[2];
    }
    return r.body.empty() ? Json(nullptr) : inputJson(r.body, true);
  }
  throw std::runtime_error("Unknown operation " + op);
}
} // namespace rgl
