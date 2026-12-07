#include "app.hpp"
#include "storefront.hpp"
#include "shop_locale.hpp"
#include "input_json.hpp"
#include <boost/asio.hpp>
#include <boost/asio/ssl.hpp>
#include "http_admission.hpp"
#include "tls_policy.hpp"
#include <boost/beast/core.hpp>
#include <boost/beast/http.hpp>
#include <boost/beast/websocket.hpp>
#include <boost/beast/websocket/ssl.hpp>
#include <curl/curl.h>
#include <iostream>
#include <fcntl.h>
#include <unistd.h>
#include <regex>
#include <sys/socket.h>
#include <utility>

namespace rgl {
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
      {".json", "application/json"},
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
  r.set("Cache-Control", "private, no-store");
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
  const char *configured = settingEnvironment("RGL_ADMIN_TOKEN");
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
bool localHost(const std::string &host) {
  static const std::regex loopback(R"((127\.0\.0\.1|localhost|\[::1\])(:[0-9]{1,5})?)");
  return std::regex_match(host, loopback);
}
std::string fieldList(const Req &req, http::field field) {
  std::string result;
  auto [first, last] = req.equal_range(field);
  for (; first != last; ++first) {
    if (!result.empty()) result += ',';
    result += value(first->value());
  }
  return result;
}
void shopHost(App &app, const Req &req, bool tls) {
  if (!app.shop)
    return;
  const auto host = value(req[http::field::host]);
  auto configured = app.settings.value("publicOrigin", "");
  if (configured.empty() && settingEnvironment("RGL_PUBLIC_ORIGIN"))
    configured = settingEnvironment("RGL_PUBLIC_ORIGIN");
  if ((tls ? "https://" : "http://") + host != configured &&
      !localHost(host))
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
  if (app.shop && path == "/api/webhooks/stripe") {
    if (method != "POST") {
      auto result = response(405, "text/plain", "");
      result.set("Allow", "POST");
      return result;
    }
    if (!value(req[http::field::content_type]).starts_with("application/json"))
      throw RequestError(415, "form");
    app.shop->stripeWebhook(req.body(), value(req["Stripe-Signature"]));
    return response(200, "application/json", "{}");
  }
  if (path == "/mcp") {
    const auto host = value(req[http::field::host]);
    const auto expected = (tls ? "https://" : "http://") + host;
    auto conf = app.settings.value("publicOrigin", "");
    const char *configured =
        conf.empty() ? settingEnvironment("RGL_PUBLIC_ORIGIN") : conf.c_str();

    if (!((configured && expected == configured) ||
          localHost(host)))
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
    auto token = Storefront::tokenFromCookie(value(req[http::field::cookie]));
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
    if (!app.publicFiles.contains(path) && !app.publicAssets.contains(path))
      throw RequestError(404, "missing");
  }
  MediaRequest media;
  media.head = req.method() == http::verb::head;
  if (req.method() == http::verb::get && req.count(http::field::range) == 1)
    media.range = value(req[http::field::range]);
  const bool cached = app.publicAssets.contains(path);
  if ((method == "GET" || media.head) && (cached || app.publicFiles.contains(path))) {
    Reply asset;
    if (cached) {
      auto ifRange = req.count(http::field::if_range) > 1 ? "invalid" : value(req[http::field::if_range]);
      asset = app.publicAssets.serve(path, media, fieldList(req, http::field::accept_encoding),
                                    fieldList(req, http::field::if_none_match), ifRange);
    } else {
      const auto &file = app.publicFiles.at(path);
      if (req.count(http::field::if_range)) media.range.clear();
      asset = readPublicResource(file.parent_path(), file.filename(), 8 * 1024 * 1024, media);
    }
    auto res = response(asset.status, mime(path), std::move(*asset.bytes));
    for (const auto &[name, value] : asset.headers) res.set(name, value);
    if (asset.status == 304) res.erase(http::field::content_length);
    if (asset.status == 200 || asset.status == 206 || asset.status == 304)
      res.set("Cache-Control", versioned || (cached && !app.publicFiles.contains(path))
              ? "public, max-age=31536000, immutable" : "public, no-cache");
    return res;
  }
  // Protected and on-disk media have no representation validator.
  if (req.count(http::field::if_range)) media.range.clear();
  if (app.shop && !path.starts_with("/ui/") && !path.starts_with("/img/")) {
    const auto cookies = value(req[http::field::cookie]);
    auto token = Storefront::tokenFromCookie(cookies);
    auto auth = value(req[http::field::authorization]);
    if (auth.starts_with("Bearer ")) {
      token = auth.substr(7);
      app.shop->session(token, false);
    }
    const auto lang = shopLocale::preferred(cookies,value(req[http::field::accept_language]));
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
    res.set(http::field::cache_control, "private, no-store");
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
      Storefront::tokenFromCookie(value(request[http::field::cookie]));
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
// Each active socket has a local I/O context, also used by the WebSocket reader.
// The shared listener watches idle descriptors so idle keep-alives cost no worker.
class HttpConnection : public std::enable_shared_from_this<HttpConnection> {
  using Secure = asio::ssl::stream<tcp::socket &>;
  struct Watch {
    asio::posix::stream_descriptor descriptor;
    asio::steady_timer timer;
    explicit Watch(asio::io_context &io) : descriptor(io), timer(io) {}
  };
  App &app;
  asio::io_context &reactor;
  asio::thread_pool &workers;
  std::shared_ptr<HttpAdmission::Lease> lease;
  asio::io_context local;
  tcp::socket socket;
  std::unique_ptr<Secure> secure;
  beast::flat_buffer buffer;
  unsigned requests = 0;
  static constexpr unsigned requestLimit = 64;

  template <class Start>
  boost::system::error_code timed(std::chrono::milliseconds timeout, Start start) {
    local.restart();
    asio::steady_timer deadline(local, timeout);
    boost::system::error_code result = asio::error::operation_aborted;
    deadline.async_wait([this](auto ec) {
      if (!ec) { boost::system::error_code ignored; socket.close(ignored); }
    });
    start([&](boost::system::error_code ec, auto...) {
      result = ec;
      deadline.cancel();
    });
    local.run();
    return result;
  }

  template <class Stream> bool exchange(Stream &stream) {
    http::request_parser<http::string_body> parser;
    parser.header_limit(16384);
    parser.body_limit(2 * 1024 * 1024);
    auto ec = timed(std::chrono::seconds(10), [&](auto done) {
      http::async_read(stream, buffer, parser, done);
    });
    if (ec) {
      if (ec == http::error::body_limit) {
        auto r = response(413, "text/plain", "Body too large");
        timed(std::chrono::seconds(2), [&](auto done) { http::async_write(stream, r, done); });
      }
      return false;
    }
    auto req = parser.release();
    Res res;
    try {
      shopHost(app, req, bool(secure));
      if ((req.target() == "/live" || req.target() == "/socket") && ws::is_upgrade(req)) {
        origin(req, bool(secure));
        socketLoop(app, stream, local, req);
        return false;
      }
      res = dispatch(app, req, bool(secure), lease->peer);
    } catch (const std::exception &e) {
      auto problem = app.failure(e, "http");
      res = response(problem.at("status"), "application/json", problem.dump());
      res.set("X-Request-ID", problem.at("reference").get<std::string>());
    }
    if (!socket.is_open()) return false;
    if (secure) res.set("Strict-Transport-Security", "max-age=31536000");
    res.version(req.version());
    const bool reuse = req.keep_alive() && ++requests < requestLimit &&
                       !lease->waiting->load() && res.result_int() < 400;
    res.keep_alive(reuse);
    if (reuse) res.set(http::field::keep_alive, "timeout=1, max=" + std::to_string(requestLimit - requests));
    http::response_serializer<http::string_body> serializer(res);
    ec = timed(std::chrono::seconds(10), [&](auto done) {
      if (req.method() == http::verb::head) http::async_write_header(stream, serializer, done);
      else http::async_write(stream, serializer, done);
    });
    return !ec && reuse;
  }

  void run() {
    try {
      if (secure && !requests) {
        auto ec = timed(std::chrono::seconds(8), [&](auto done) {
          secure->async_handshake(asio::ssl::stream_base::server, done);
        });
        if (ec) return;
      }
      do {
        if (!(secure ? exchange(*secure) : exchange(socket))) {
          if (secure && socket.is_open())
            timed(std::chrono::milliseconds(500), [&](auto done) { secure->async_shutdown(done); });
          return;
        }
      } while (buffer.size() || (secure && SSL_has_pending(secure->native_handle())));
      asio::post(reactor, [self = shared_from_this()] { self->park(std::chrono::seconds(1)); });
    } catch (const std::exception &) {
      // A transport failure ends only this connection. The lease releases its slot.
    }
  }

public:
  HttpConnection(App &application, asio::io_context &reactor, asio::thread_pool &workers,
                 std::shared_ptr<HttpAdmission::Lease> lease, tcp::socket accepted,
                 asio::ssl::context *tls)
    : app(application), reactor(reactor), workers(workers), lease(std::move(lease)), socket(local) {
    auto protocol = accepted.local_endpoint().protocol();
    socket.assign(protocol, accepted.release());
    socket.set_option(tcp::no_delay(true));
    if (tls) secure = std::make_unique<Secure>(socket, *tls);
  }

  // Runs only on the reactor. The observer has its own descriptor and never
  // consumes TLS bytes. Transfer exclusive access back to one worker on readiness.
  void park(std::chrono::seconds timeout) {
    auto watch = std::make_shared<Watch>(reactor);
    int fd = fcntl(socket.native_handle(), F_DUPFD_CLOEXEC, 0);
    if (fd < 0) return;
    boost::system::error_code ec;
    watch->descriptor.assign(fd, ec);
    if (ec) { ::close(fd); return; }
    watch->timer.expires_after(timeout);
    watch->timer.async_wait([watch](auto ec) {
      if (!ec) { boost::system::error_code ignored; watch->descriptor.close(ignored); }
    });
    watch->descriptor.async_wait(asio::posix::stream_descriptor::wait_read,
      [self = shared_from_this(), watch](auto ec) {
        watch->timer.cancel();
        boost::system::error_code ignored;
        watch->descriptor.close(ignored);
        if (!ec) asio::post(self->workers, [self] { self->run(); });
      });
  }
};
} // namespace
void serve(App &app, const std::string &host, unsigned short port,
           const std::string &cert, const std::string &key, bool restricted,
           const std::string &keyExchange) {
  std::unique_ptr<asio::ssl::context> tls;
  const auto policy = rgl::tls::listener(keyExchange);
  if (!cert.empty()) {
    tls = std::make_unique<asio::ssl::context>(asio::ssl::context::tls_server);
    auto *ctx = tls->native_handle();
    if (SSL_CTX_set_min_proto_version(ctx, TLS1_3_VERSION) != 1 ||
        SSL_CTX_set_max_proto_version(ctx, TLS1_3_VERSION) != 1)
      throw std::runtime_error("TLS 1.3 unavailable");
    if (SSL_CTX_set1_groups_list(ctx, rgl::tls::serverGroups(policy)) != 1)
      throw std::runtime_error("X25519MLKEM768 requires OpenSSL 3.5 or newer");
    // Resumed sessions repeat the hybrid key exchange (psk_dhe_ke), and the
    // server accepts no replayable 0-RTT data.
    SSL_CTX_clear_options(ctx, SSL_OP_ALLOW_NO_DHE_KEX);
    SSL_CTX_set_max_early_data(ctx, 0);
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
  acceptor.listen(128);
  asio::thread_pool pool(32);
  app.publicAssets.warm(app.publicFiles);
  app.initLog();
  app.startJobs();
  HttpAdmission admission(io, bool(tls), [&](tcp::socket s, auto lease) {
    try {
      auto session = std::make_shared<HttpConnection>(app, io, pool, std::move(lease), std::move(s), tls.get());
      session->park(std::chrono::seconds(8));
    } catch (const boost::system::system_error &) {
      // Peer may disconnect between accept and admission.
    }
  });
  asio::steady_timer retry(io);
  std::function<void()> listen = [&] {
    acceptor.async_accept([&](auto ec, tcp::socket s) {
      if (!ec) {
        admission.accept(std::move(s));
        listen();
      } else {
        retry.expires_after(std::chrono::milliseconds(100));
        retry.async_wait([&](auto) { listen(); });
      }
    });
  };
  std::cout << "Listening on " << host << ":" << acceptor.local_endpoint().port() << std::endl;
  if (tls)
    std::cerr << "TLS 1.3 key exchange: X25519MLKEM768 "
              << (policy == rgl::tls::KeyExchange::Required
                      ? "required"
                      : "preferred, classical fallback enabled")
              << std::endl;
  listen();
  io.run();
  pool.join();
}
} // namespace rgl
