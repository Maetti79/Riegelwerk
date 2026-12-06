#include "app.hpp"
#include <boost/asio.hpp>
#include <boost/beast/core.hpp>
#include <boost/beast/http.hpp>
#include <boost/beast/websocket.hpp>
#include <curl/curl.h>
#include <iostream>
#include <poll.h>
#include <semaphore>
#include <sys/socket.h>
#include <utility>

namespace wa {
namespace asio = boost::asio;
namespace beast = boost::beast;
namespace http = beast::http;
namespace ws = beast::websocket;
using tcp = asio::ip::tcp;
using Req = http::request<http::string_body>;
using Res = http::response<http::string_body>;
namespace {
std::string value(beast::string_view s) { return {s.data(), s.size()}; }
std::string decode(const std::string &s) {
  std::string out;
  for (size_t i = 0; i < s.size(); ++i) {
    if (s[i] == '+')
      out += ' ';
    else if (s[i] == '%') {
      if (i + 2 >= s.size() ||
          !std::isxdigit(static_cast<unsigned char>(s[i + 1])) ||
          !std::isxdigit(static_cast<unsigned char>(s[i + 2])))
        throw RequestError(400, "Invalid URL");
      out += static_cast<char>(std::stoi(s.substr(i + 1, 2), nullptr, 16));
      i += 2;
    } else
      out += s[i];
  }
  return out;
}
Json query(const std::string &s) {
  Json v = Json::object();
  size_t i = 0;
  while (i < s.size()) {
    auto end = s.find('&', i);
    auto part = s.substr(i, end - i);
    auto eq = part.find('=');
    v[decode(part.substr(0, eq))] =
        eq == part.npos ? "" : decode(part.substr(eq + 1));
    if (end == s.npos)
      break;
    i = end + 1;
  }
  return v;
}
std::string mime(const fs::path &path) {
  static const std::map<std::string, std::string> types{
      {".css", "text/css; charset=utf-8"},
      {".js", "text/javascript; charset=utf-8"},
      {".svg", "image/svg+xml"},
      {".webp", "image/webp"},
      {".png", "image/png"},
      {".jpg", "image/jpeg"},
      {".ico", "image/x-icon"}};
  auto i = types.find(path.extension().string());
  return i == types.end() ? "application/octet-stream" : i->second;
}
Res response(int status, std::string type, std::string body) {
  Res r{static_cast<http::status>(status), 11};
  r.set(http::field::content_type, type);
  r.set("X-Content-Type-Options", "nosniff");
  r.set("Cache-Control", "no-store");
  r.set("Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self'; connect-src "
        "'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; "
        "form-action 'self'");
  r.body() = std::move(body);
  r.keep_alive(false);
  r.prepare_payload();
  return r;
}
void origin(const Req &req) {
  auto o = value(req[http::field::origin]), h = value(req[http::field::host]);
  if (!o.empty() && o != "http://" + h && o != "https://" + h)
    throw RequestError(403, "Origin refused");
}
bool authorized(const Req &req) {
  const char *configured = std::getenv("WA_ADMIN_TOKEN");
  if (!configured || std::char_traits<char>::length(configured) < 32)
    return false;
  auto supplied = value(req[http::field::authorization]),
       expected = "Bearer " + std::string(configured);
  if (supplied.size() != expected.size())
    return false;
  unsigned diff = 0;
  for (size_t i = 0; i < supplied.size(); ++i)
    diff |= static_cast<unsigned char>(supplied[i] ^ expected[i]);
  return !diff;
}
Json action(App &app, const Json &msg, bool admin) {
  if (!msg.is_object() || !msg.contains("name") || !msg["name"].is_string())
    throw RequestError(400, "Expected named action");
  auto name = msg.at("name").get<std::string>();
  auto actions = app.config.value("actions", Json::object());
  if (!actions.contains(name))
    throw RequestError(404, "Unknown action");
  auto r = app.execute(actions.at(name),
                       Json::array({msg.value("input", Json(nullptr))}), admin);
  return r.value;
}
std::string uploaded(const Req &req) {
  auto type = value(req[http::field::content_type]);
  const auto &data = req.body();
  if (type.starts_with("image/"))
    return data;
  auto at = type.find("boundary=");
  if (at == type.npos)
    throw RequestError(400, "Missing form boundary");
  auto boundary = type.substr(at + 9);
  if (boundary.size() > 1 && boundary.front() == '"' && boundary.back() == '"')
    boundary = boundary.substr(1, boundary.size() - 2);
  if (boundary.empty() || boundary.size() > 70)
    throw RequestError(400, "Invalid form boundary");
  auto start = "--" + boundary + "\r\n", end = "\r\n--" + boundary + "--";
  if (!data.starts_with(start))
    throw RequestError(400, "Invalid upload form");
  auto split = data.find("\r\n\r\n", start.size()),
       tail =
           data.find("\r\n--" + boundary, split == data.npos ? 0 : split + 4);
  if (split == data.npos || split > 8192 || tail == data.npos ||
      !data.substr(tail).starts_with(end) ||
      data.substr(start.size(), split - start.size()).find("name=\"file\"") ==
          data.npos)
    throw RequestError(400, "Expected one file field");
  return data.substr(split + 4, tail - split - 4);
}
Res dispatch(App &app, const Req &req) {
  auto target = value(req.target());
  if (target.size() > 4096 || !target.starts_with("/") ||
      target.starts_with("//"))
    throw RequestError(400, "Invalid path");
  auto split = target.find('?');
  auto path = target.substr(0, split), method = value(req.method_string());
  if (method == "POST")
    origin(req);
  if (method == "POST" && path == "/api/action") {
    auto body = Json::parse(req.body(), nullptr, false);
    return response(
        200, "application/json",
        Json{{"result", action(app, body, authorized(req))}}.dump());
  }
  auto routes = app.config.at("routes");
  std::string key = method + " " + path;
  Json params = Json::object();
  if (!routes.contains(key)) {
    for (auto &[candidate, handler] : routes.items()) {
      auto slot = candidate.rfind("/:");
      if (slot == candidate.npos ||
          !key.starts_with(candidate.substr(0, slot + 1)))
        continue;
      auto rest = key.substr(slot + 1);
      if (rest.empty() || rest.find('/') != rest.npos)
        continue;
      params[candidate.substr(slot + 2)] = decode(rest);
      key = candidate;
      break;
    }
  }
  if (routes.contains(key)) {
    Json body = nullptr;
    std::optional<std::string> upload;
    auto typeName = value(req[http::field::content_type]);
    if (method == "POST" && (typeName.starts_with("multipart/form-data") ||
                             typeName.starts_with("image/")))
      upload = uploaded(req);
    else if (!req.body().empty()) {
      body = Json::parse(req.body(), nullptr, false);
      if (body.is_discarded())
        throw RequestError(400, "Invalid JSON");
    }
    Json context = {{"method", method},
                    {"params", params},
                    {"path", path},
                    {"query", split == target.npos
                                  ? Json::object()
                                  : query(target.substr(split + 1))},
                    {"body", body}};
    auto result = app.execute(routes.at(key), Json::array({context}),
                              authorized(req), upload ? &*upload : nullptr);
    auto res = response(result.status, "application/json", result.value.dump());
    auto type = result.headers.find("Content-Type");
    if (type != result.headers.end() && result.value.is_string() &&
        !type->second.starts_with("application/json"))
      res.body() = result.value.get<std::string>();
    if (result.bytes)
      res.body() = std::move(*result.bytes);
    for (auto &[k, v] : result.headers)
      res.set(k, v);
    res.prepare_payload();
    return res;
  }
  if (method == "GET") {
    auto mounts = app.config.value("assets", Json::object());
    for (const auto &[prefix, dir] : mounts.items())
      if (path.starts_with(prefix)) {
        auto name = decode(path.substr(prefix.size()));
        if (name.empty() || name.find('\0') != name.npos)
          throw RequestError(404, "Missing asset");
        auto root = fs::canonical(app.root / dir.get<std::string>());
        auto file = fs::weakly_canonical(root / name);
        auto rel = file.lexically_relative(root);
        if (rel.empty() || rel.is_absolute() || *rel.begin() == ".." ||
            !fs::is_regular_file(file))
          throw RequestError(404, "Missing asset");
        return response(200, mime(file), readText(file, 8 * 1024 * 1024));
      }
  }
  throw RequestError(404, "Not found");
}
void logError(const std::exception &e) {
  if (auto p = dynamic_cast<const Error *>(&e))
    std::cerr << p->where.file << ":" << p->where.line << ":" << p->where.column
              << ": ";
  std::cerr << e.what() << "\n";
}
void socketLoop(App &app, tcp::socket socket, const Req &request) {
  bool admin = authorized(request);
  asio::io_context liveIO;
  auto protocol = socket.local_endpoint().protocol();
  ws::stream<tcp::socket> stream(
      tcp::socket(liveIO, protocol, socket.release()));
  stream.read_message_max(65536);
  stream.accept(request);
  auto send = [&](const Json &j) {
    auto s = j.dump();
    stream.text(true);
    stream.write(asio::buffer(s));
  };
  uint64_t cursor = app.cursor();
  send({{"type", "ready"}, {"revision", cursor}});
  beast::flat_buffer buffer;
  bool pending = false, complete = false;
  boost::system::error_code readError;
  for (;;) {
    for (auto &event : app.updates(cursor))
      send(event);
    if (!pending) {
      buffer.consume(buffer.size());
      complete = false;
      pending = true;
      stream.async_read(buffer, [&](auto ec, size_t) {
        readError = ec;
        complete = true;
      });
    }
    liveIO.restart();
    liveIO.run_for(std::chrono::milliseconds(100));
    if (!complete)
      continue;
    if (readError)
      return;
    pending = false;
    if (!stream.got_text())
      return;
    auto msg =
        Json::parse(beast::buffers_to_string(buffer.data()), nullptr, false);
    Json seq = nullptr;
    try {
      if (!msg.is_object())
        throw RequestError(400, "Expected JSON");
      seq = msg.value("seq", Json(nullptr));
      auto type = msg.value("type", "");
      if (type == "sync")
        send({{"type", "sync"}, {"revision", app.cursor()}});
      else if (type == "action")
        send({{"type", "result"},
              {"seq", seq},
              {"result", action(app, msg, admin)}});
      else
        throw RequestError(400, "Unknown message");
    } catch (const RequestError &e) {
      send({{"type", "error"},
            {"seq", seq},
            {"status", e.status},
            {"error", e.what()}});
    } catch (const std::exception &e) {
      logError(e);
      send({{"type", "error"}, {"seq", seq}, {"error", "Action failed"}});
    }
  }
}
void session(App &app, tcp::socket socket) {
  timeval timeout{10, 0};
  setsockopt(socket.native_handle(), SOL_SOCKET, SO_RCVTIMEO, &timeout,
             sizeof(timeout));
  setsockopt(socket.native_handle(), SOL_SOCKET, SO_SNDTIMEO, &timeout,
             sizeof(timeout));
  beast::flat_buffer buf;
  http::request_parser<http::string_body> parser;
  parser.header_limit(16384);
  parser.body_limit(2 * 1024 * 1024);
  boost::system::error_code ec;
  http::read(socket, buf, parser, ec);
  if (ec) {
    if (ec == http::error::body_limit) {
      auto r = response(413, "text/plain", "Body too large");
      http::write(socket, r, ec);
    }
    return;
  }
  auto req = parser.release();
  Res res;
  try {
    if (req.target() == "/live" && ws::is_upgrade(req)) {
      origin(req);
      socketLoop(app, std::move(socket), req);
      return;
    }
    res = dispatch(app, req);
  } catch (const RequestError &e) {
    res = response(e.status, "application/json",
                   Json{{"error", e.what()}}.dump());
  } catch (const std::exception &e) {
    logError(e);
    res = response(500, "application/json", R"({"error":"Request failed"})");
  }
  if (socket.is_open())
    http::write(socket, res, ec);
}
} // namespace
void serve(App &app, const std::string &host, unsigned short port) {
  asio::io_context io;
  tcp::acceptor acceptor(io);
  tcp::endpoint address(asio::ip::make_address(host), port);
  acceptor.open(address.protocol());
  acceptor.set_option(tcp::acceptor::reuse_address(true));
  acceptor.bind(address);
  acceptor.listen(64);
  asio::thread_pool pool(32);
  std::counting_semaphore<32> slots(32);
  app.startJobs();
  std::cout << "Listening on " << host << ":"
            << acceptor.local_endpoint().port() << std::endl;
  for (;;) {
    tcp::socket socket(io);
    acceptor.accept(socket);
    if (!slots.try_acquire()) {
      boost::system::error_code ec;
      auto r = response(503, "text/plain", "Server busy");
      http::write(socket, r, ec);
      continue;
    }
    asio::post(pool, [&app, &slots, s = std::move(socket)]() mutable {
      try {
        session(app, std::move(s));
      } catch (const std::exception &) {
      }
      slots.release();
    });
  }
}
} // namespace wa
