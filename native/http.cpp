#include "app.hpp"
#include "formwerk.hpp"
#include "input_json.hpp"
#include <boost/asio.hpp>
#include <boost/asio/ssl.hpp>
#include <boost/beast/core.hpp>
#include <boost/beast/http.hpp>
#include <boost/beast/websocket.hpp>
#include <boost/beast/websocket/ssl.hpp>
#include <curl/curl.h>
#include <iostream>
#include <poll.h>
#include <regex>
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
      {".mjs", "text/javascript; charset=utf-8"},
      {".css", "text/css; charset=utf-8"},
      {".webm", "video/webm"},
      {".ogg", "audio/ogg"},
      {".mp4", "video/mp4"},
      {".mp3", "audio/mpeg"},
      {".woff2", "font/woff2"},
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
void origin(const Req &req, bool tls) {
  auto o = value(req[http::field::origin]), h = value(req[http::field::host]);
  if (!o.empty() && o != (tls ? "https://" : "http://") + h)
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
  if (app.config.value("actionInfo", Json::object())
              .value(name, Json::object())
              .value("access", "handler") == "admin" &&
      !admin)
    throw RequestError(403, "adminOnly");
  auto r = app.execute(actions.at(name),
                       Json::array({msg.value("input", Json(nullptr))}), admin);
  return r.value;
}
Json appCatalog(const App &app) {
  Json out = Json::array();
  auto info = app.config.value("actionInfo", Json::object());
  auto actions = app.config.value("actions", Json::object());
  for (const auto &[name, target] : actions.items()) {
    auto op = info.value(name, Json::object());
    out.push_back({{"name", name},
                   {"description", op.value("description", name)},
                   {"kind", op.value("kind", "action")},
                   {"access", op.value("access", "handler")},
                   {"inputSchema", {{"type", "object"}}}});
  }
  return out;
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
void shopHost(App &app, const Req &req, bool tls) {
  if (!app.shop)
    return;
  const auto host = value(req[http::field::host]);
  auto configured = app.settings.value("publicOrigin", "");
  if (configured.empty() && getenv("WA_PUBLIC_ORIGIN"))
    configured = getenv("WA_PUBLIC_ORIGIN");
  if ((tls ? "https://" : "http://") + host != configured &&
      !std::regex_match(
          host,
          std::regex(R"((127\.0\.0\.1|localhost|\[::1\])(:[0-9]{1,5})?)")))
    throw RequestError(403, "origin");
}
Res dispatch(App &app, const Req &req, bool tls, const std::string &peer) {
  auto target = value(req.target());
  if (target.size() > 4096 || !target.starts_with("/") ||
      target.starts_with("//"))
    throw RequestError(400, "Invalid path");
  auto split = target.find('?');
  auto path = target.substr(0, split), method = value(req.method_string());
  if (method == "POST")
    origin(req, tls);
  if (path == "/mcp") {
    const auto host = value(req[http::field::host]);
    const auto expected = (tls ? "https://" : "http://") + host;
    auto conf = app.settings.value("publicOrigin", "");
    const char *configured =
        conf.empty() ? std::getenv("WA_PUBLIC_ORIGIN") : conf.c_str();

    if (!((configured && expected == configured) ||
          std::regex_match(
              host,
              std::regex(R"((127\.0\.0\.1|localhost|\[::1\])(:[0-9]{1,5})?)"))))
      throw RequestError(403, "origin");
    auto incoming = value(req[http::field::origin]);
    if (!incoming.empty() && incoming != expected)
      throw RequestError(403, "origin");
    if (method != "POST") {
      auto r = response(405, "text/plain", "");
      r.set("Allow", "POST");
      return r;
    }
    if (!value(req[http::field::content_type]).starts_with("application/json"))
      throw RequestError(415, "form");
    auto accept = value(req[http::field::accept]);
    if (accept.find("application/json") == accept.npos ||
        accept.find("text/event-stream") == accept.npos)
      throw RequestError(406, "accept");
    auto version = value(req["MCP-Protocol-Version"]);
    if (!version.empty() && !mcpVersion(version))
      throw RequestError(400, "version");
    auto auth = value(req[http::field::authorization]);
    auto token = Formwerk::tokenFromCookie(value(req[http::field::cookie]));
    if (app.shop && auth.starts_with("Bearer ")) {
      token = auth.substr(7);
      app.shop->session(token, false);
    }
    auto result =
        app.shop ? app.shop->mcp(req.body(), token, tls, peer, auth)
                 : mcpRequest(app, req.body(), appCatalog(app),
                              [&](const std::string &name, Json args) {
                                Reply r;
                                r.value = {{"value",
                                            action(app,
                                                   {{"name", name},
                                                    {"input", std::move(args)}},
                                                   authorized(req))}};
                                return r;
                              });
    auto res = response(result.status, "application/json",
                        result.bytes ? *result.bytes : result.value.dump());
    for (const auto &[key, v] : result.headers)
      res.set(key, v);
    return res;
  }
  bool versioned =
      !app.assetPrefix.empty() && path.starts_with(app.assetPrefix + "/");
  if (versioned) {
    path = path.substr(app.assetPrefix.size());
    if (!app.publicFiles.contains(path))
      throw RequestError(404, "missing");
  }
  MediaRequest media;
  media.head = req.method() == http::verb::head;
  // With no representation validator, If-Range always falls back to a full GET.
  if (req.method() == http::verb::get && req.count(http::field::range) == 1 &&
      !req.count(http::field::if_range))
    media.range = value(req[http::field::range]);
  if ((method == "GET" || media.head) && app.publicFiles.contains(path)) {
    const auto &file = app.publicFiles.at(path);
    auto asset = readPublicResource(file.parent_path(), file.filename(), 8 * 1024 * 1024, media);
    auto res = response(asset.status, mime(file), std::move(*asset.bytes));
    for (const auto &[name, value] : asset.headers)
      res.set(name, value);
    if (versioned)
      res.set("Cache-Control", "public, max-age=31536000, immutable");
    return res;
  }
  if (app.shop && !path.starts_with("/ui/") && !path.starts_with("/img/")) {
    const auto cookies = value(req[http::field::cookie]);
    auto token = Formwerk::tokenFromCookie(cookies);
    auto auth = value(req[http::field::authorization]);
    if (auth.starts_with("Bearer ")) {
      token = auth.substr(7);
      app.shop->session(token, false);
    }
    auto lang = cookies.find("wa_lang=de") != cookies.npos   ? "de"
                : cookies.find("wa_lang=en") != cookies.npos ? "en"
                : value(req[http::field::accept_language]).starts_with("en")
                    ? "en"
                    : "de";
    if (method == "POST" && path != "/api/upload" &&
        !value(req[http::field::content_type]).starts_with("application/json"))
      throw RequestError(415, "form");
    std::optional<std::string> upload;
    if (method == "POST" && path == "/api/upload")
      upload = uploaded(req);
    auto result = app.shop->request(
        method, path,
        split == target.npos ? Json::object() : query(target.substr(split + 1)),
        req.body(), token, tls, lang, peer, upload ? &*upload : nullptr, media);
    auto res =
        response(result.status, "application/json",
                 result.bytes ? std::move(*result.bytes) : result.value.dump());
    res.set(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; connect-src 'self'; img-src "
        "'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; "
        "base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if (tls)
      res.set("Strict-Transport-Security", "max-age=31536000");
    for (const auto &[key, v] : result.headers)
      res.set(key, v);
    return res;
  }
  if (!app.shop && method == "GET" && path == "/api/v1/actions")
    return response(200, "application/json",
                    Json{{"actions", appCatalog(app)}}.dump());
  if (!app.shop && method == "POST" && path.starts_with("/api/v1/actions/")) {
    if (!value(req[http::field::content_type]).starts_with("application/json"))
      throw RequestError(415, "form");
    auto args = inputJson(req.body());
    if (!args.is_object())
      throw RequestError(400, "form");
    return response(200, "application/json",
                    Json{{"value", action(app,
                                          {{"name", path.substr(16)},
                                           {"input", std::move(args)}},
                                          authorized(req))}}
                        .dump());
  }
  if (method == "POST" && path == "/api/action") {
    auto body = inputJson(req.body());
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
      body = inputJson(req.body());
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
  throw RequestError(404, "Not found");
}
// Charge the direct peer before TLS or HTTP work, through disconnect.
// A bounded queue absorbs browser asset bursts while previous sockets close.
class ClientLease {
  struct Usage { unsigned active = 0, waiting = 0; };
  static inline std::mutex mutex;
  static inline std::condition_variable changed;
  static inline std::map<std::string, Usage> clients;
  static constexpr unsigned limit = 5;
  std::string peer;
public:
  bool admitted = false;
  explicit ClientLease(std::string address) : peer(std::move(address)) {
    std::unique_lock lock(mutex);
    auto &usage = clients[peer];
    if (usage.active == limit) {
      if (usage.waiting >= limit) return;
      ++usage.waiting;
      auto ready = changed.wait_for(lock, std::chrono::seconds(2),
                                    [&] { return usage.active < limit; });
      --usage.waiting;
      if (!ready) return;
    }
    ++usage.active;
    admitted = true;
  }
  ClientLease(const ClientLease &) = delete;
  ~ClientLease() {
    if (!admitted) return;
    std::lock_guard lock(mutex);
    auto it = clients.find(peer);
    if (--it->second.active == 0 && !it->second.waiting)
      clients.erase(it);
    changed.notify_all();
  }
};

// Live sessions may use at most eight of the 32 request workers.
class LiveAdmission {
  static inline std::mutex mutex;
  static inline std::map<std::string, unsigned> perPeer;
  static inline unsigned total = 0;
  std::string peer;

public:
  explicit LiveAdmission(std::string source) : peer(std::move(source)) {
    std::lock_guard lock(mutex);
    auto it = perPeer.find(peer);
    if (total >= 8 || (it != perPeer.end() && it->second >= 4))
      throw RequestError(429, "busy");
    ++perPeer[peer];
    ++total;
  }
  ~LiveAdmission() {
    std::lock_guard lock(mutex);
    if (--perPeer.at(peer) == 0)
      perPeer.erase(peer);
    --total;
  }
  LiveAdmission(const LiveAdmission &) = delete;
};
template <class Stream>
void socketLoop(App &app, Stream &socket, asio::io_context &liveIO,
                const Req &request) {
  const auto peer =
      beast::get_lowest_layer(socket).remote_endpoint().address().to_string();
  LiveAdmission admission(peer);
  bool admin = authorized(request);
  const auto token =
      Formwerk::tokenFromCookie(value(request[http::field::cookie]));
  if (app.shop)
    app.shop->session(token, false);
  Json watched = nullptr;
  ws::stream<Stream &> stream(socket);
  auto timeouts = ws::stream_base::timeout::suggested(beast::role_type::server);
  timeouts.idle_timeout = std::chrono::seconds(120);
  timeouts.keep_alive_pings = false;
  stream.set_option(timeouts);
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
  try {
  for (;;) {
    for (auto &event : app.updates(cursor)) {
      if (app.shop) {
        send({{"type", "revision"}, {"revision", app.shop->generation()}});
        if (auto cmd = app.shop->watch(watched))
          send({{"type", "commands"}, {"commands", Json::array({*cmd})}});
      } else
        send(event);
    }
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
    auto msg = inputJson(beast::buffers_to_string(buffer.data()));
    Json seq = nullptr;
    try {
      if (!msg.is_object())
        throw RequestError(400, "Expected JSON");
      seq = msg.value("seq", Json(nullptr));
      auto type = msg.value("type", "");
      if (app.shop) {
        auto me = app.shop->session(token, false);
        if (type == "sync") {
          send({{"type", "revision"}, {"revision", app.shop->generation()}});
        } else if (type == "watch") {
          watched = msg.value("field", Json(nullptr));
          if (auto cmd = app.shop->watch(watched))
            send({{"type", "commands"}, {"commands", Json::array({*cmd})}});
        } else if (type == "action" && msg.contains("name") &&
                   msg["name"].is_string()) {
          auto name = app.shop->canonical(msg["name"]);
          if (name.starts_with("account."))
            throw RequestError(400, "useHttp");
          send({{"type", "result"},
                {"seq", seq},
                {"result",
                 app.shop
                     ->perform(me, name, msg.value("input", Json(nullptr)),
                               false, peer)
                     .value}});
        } else
          throw RequestError(400, "form");
      } else if (type == "sync")
        send({{"type", "sync"}, {"revision", app.cursor()}});
      else if (type == "action")
        send({{"type", "result"},
              {"seq", seq},
              {"result", action(app, msg, admin)}});
      else
        throw RequestError(400, "Unknown message");
    } catch (const std::exception &e) {
      auto body = app.failure(e, "websocket");
      body["type"] = "error";
      body["seq"] = seq;
      send(body);
    }
  }
  } catch (...) {
    // An event write may fail while an async read still references this stack.
    boost::system::error_code ignored;
    beast::get_lowest_layer(socket).close(ignored);
    if (pending && !complete) {
      liveIO.restart();
      liveIO.run();
    }
    throw;
  }
}
template <class Stream>
void session(App &app, Stream &socket, asio::io_context &local, bool tls) {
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
    shopHost(app, req, tls);
    if ((req.target() == "/live" || req.target() == "/socket") && ws::is_upgrade(req)) {
      origin(req, tls);
      socketLoop(app, socket, local, req);
      return;
    }
    res = dispatch(app, req, tls,
                   beast::get_lowest_layer(socket)
                       .remote_endpoint()
                       .address()
                       .to_string());
  } catch (const std::exception &e) {
    auto body = app.failure(e, "http");
    res = response(body.at("status"), "application/json", body.dump());
    res.set("X-Request-ID", body.at("reference").get<std::string>());
  }
  if (tls)
    res.set("Strict-Transport-Security", "max-age=31536000");
  if (!beast::get_lowest_layer(socket).is_open()) return;
  if (req.method() == http::verb::head) {
    http::response_serializer<http::string_body> serializer(res);
    http::write_header(socket, serializer, ec);
  } else {
    http::write(socket, res, ec);
  }
}
} // namespace
void serve(App &app, const std::string &host, unsigned short port,
           const std::string &cert, const std::string &key, bool restricted) {
  std::unique_ptr<asio::ssl::context> tls;
  if (!cert.empty()) {
    tls = std::make_unique<asio::ssl::context>(asio::ssl::context::tls_server);
    auto *ctx = tls->native_handle();
    if (SSL_CTX_set_min_proto_version(ctx, TLS1_3_VERSION) != 1 ||
        SSL_CTX_set_max_proto_version(ctx, TLS1_3_VERSION) != 1)
      throw std::runtime_error("TLS 1.3 unavailable");
    if (SSL_CTX_set1_groups_list(ctx, "X25519MLKEM768") != 1)
      throw std::runtime_error("X25519MLKEM768 requires OpenSSL 3.5 or newer");
    tls->set_password_callback([](auto, auto) { return std::string(); });
    tls->use_certificate_chain_file(cert);
    tls->use_private_key_file(key, asio::ssl::context::pem);
    if (SSL_CTX_check_private_key(ctx) != 1)
      throw std::runtime_error("Certificate and key do not match");
  }
  const auto bindAddress = asio::ip::make_address(host);
  if (!restricted && !bindAddress.is_loopback())
    throw std::runtime_error("Public listeners require --sandbox PROJECT");
  if (!tls && !bindAddress.is_loopback())
    throw std::runtime_error(
        "Public listeners require TLS certificates");
  asio::io_context io;
  tcp::acceptor acceptor(io);
  tcp::endpoint address(bindAddress, port);
  acceptor.open(address.protocol());
  acceptor.set_option(tcp::acceptor::reuse_address(true));
  acceptor.bind(address);
  acceptor.listen(64);
  asio::thread_pool pool(32);
  std::counting_semaphore<32> slots(32);
  app.initLog();
  app.startJobs();
  std::cout << "Listening on " << host << ":"
            << acceptor.local_endpoint().port() << std::endl;
  for (;;) {
    tcp::socket socket(io);
    acceptor.accept(socket);
    if (!slots.try_acquire()) {
      boost::system::error_code ec;
      if (tls)
        continue;
      auto r = response(503, "text/plain", "Server busy");
      http::write(socket, r, ec);
      continue;
    }
    asio::post(pool, [&app, &slots, &tls, s = std::move(socket)]() mutable {
      try {
        asio::io_context local;
        ClientLease lease(s.remote_endpoint().address().to_string());
        if (!lease.admitted) {
          if (!tls) {
            auto busy = response(429, "text/plain", "Too many connections");
            busy.set(http::field::retry_after, "1");
            boost::system::error_code error;
            http::write(s, busy, error);
          }
          slots.release();
          return;
        }
        auto protocol = s.local_endpoint().protocol();
        tcp::socket transport(local, protocol, s.release());
        transport.set_option(tcp::no_delay(true));
        timeval timeout{10, 0};
        for (int option : {SO_RCVTIMEO, SO_SNDTIMEO})
          setsockopt(transport.native_handle(), SOL_SOCKET, option, &timeout,
                     sizeof(timeout));
        if (tls) {
          asio::ssl::stream<tcp::socket> stream(std::move(transport), *tls);
          // Bound stalled handshakes independently of HTTP timeouts.
          asio::steady_timer timer(local, std::chrono::seconds(8));
          boost::system::error_code handshake;
          timer.async_wait([&](auto ec) {
            if (!ec)
              stream.lowest_layer().close();
          });
          stream.async_handshake(asio::ssl::stream_base::server, [&](auto ec) {
            handshake = ec;
            timer.cancel();
          });
          local.run();
          if (!handshake) {
            local.restart();
            session(app, stream, local, true);
            local.restart();
            timer.expires_after(std::chrono::milliseconds(500));
            timer.async_wait([&](auto ec) {
              if (!ec)
                stream.lowest_layer().close();
            });
            stream.async_shutdown([&](auto) { timer.cancel(); });
            local.run();
          }
        } else
          session(app, transport, local, false);
      } catch (const std::exception &) {
      }
      slots.release();
    });
  }
}
} // namespace wa
