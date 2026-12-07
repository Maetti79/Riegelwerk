#include "formwerk.hpp"
#include "input_json.hpp"
#include <algorithm>
#include <regex>

namespace wa {
namespace {
std::string esc(const std::string &value) {
  std::string s;
  for (char c : value)
    s += c == '<'    ? "&lt;"
         : c == '>'  ? "&gt;"
         : c == '&'  ? "&amp;"
         : c == '"'  ? "&quot;"
         : c == '\'' ? "&#39;"
                     : std::string(1, c);
  return s;
}
std::string scriptJson(const Json &value) {
  std::string s;
  for (char c : value.dump())
    s += c == '<' ? "\\u003c" : std::string(1, c);
  return s;
}
Json input(const std::string &s) {
  if (s.size() > 65536)
    throw RequestError(413, "form");
  auto v = inputJson(s);
  if (!v.is_object())
    throw RequestError(400, "form");
  return v;
}
} // namespace
Json Formwerk::renderContent() const {
  Json out = Json::object();
  std::string heroImage;
  if (settings.contains("heroImage")) {
    heroImage = readText(app.root / settings.at("heroImage").get<std::string>());
    constexpr std::string_view token = "@assets@";
    size_t pos = 0;
    while ((pos = heroImage.find(token, pos)) != std::string::npos) {
      heroImage.replace(pos, token.size(), app.assetPrefix);
      pos += app.assetPrefix.size();
    }
  }
  for (std::string lang : {"de", "en"}) {
    if (!heroImage.empty()) {
      auto image = heroImage;
      if (auto alt = image.find("@alt@"); alt != image.npos)
        image.replace(alt, 5, esc(messages.at("heroPhotoAlt").at(lang)));
      out[lang]["heroImage"] = std::move(image);
    }
    auto host = [&](const std::string &op, const Json &a) -> Json {
      auto t = [&](size_t i) { return esc(a.at(i)); };
      if (op == "i18n.text")
        return messages.at(a.at(0).get<std::string>()).at(lang);
      if (op == "ui.stack") {
        std::string html = "<div class=\"" + t(0) + "\">";
        for (const std::string child : a.at(1))
          html += child;
        return html + "</div>";
      }
      if (op == "ui.label")
        return "<div class=\"eyebrow\"><span class=\"accent-rule\"></span>" +
               t(0) + "</div>";
      if (op == "ui.headline")
        return "<h1>" + t(0) + "<br><em>" + t(1) + "</em></h1>";
      if (op == "ui.code")
        return "<code>" + t(0) + "</code>";
      if (op == "ui.paragraph")
        return "<p>" + t(0) + "</p>";
      if (op == "ui.link") {
        auto href = a.at(1).get<std::string>();
        if (!href.starts_with("#") &&
            (!href.starts_with("/") || href.starts_with("//")))
          href = "#";
        std::string marker;
        if (a.size() > 3 && a[3].is_string() && std::regex_match(a[3].get<std::string>(), std::regex("[a-z][a-z0-9.]{0,79}")))
          marker = " data-wa-element=\"" + t(3) + "\"";
        return "<a" + marker + " href=\"" + esc(href) + "\" class=\"button btn " + t(2) +
               "\">" + t(0) + "</a>";
      }
      if (op == "ui.title")
        return "<h2>" + t(0) + "</h2>";
      if (op == "ui.disclosure")
        return "<details class=\"faq\"><summary>" + t(0) + "</summary><p>" +
               t(1) + "</p></details>";
      throw std::runtime_error("Unknown view component");
    };
    auto show = [&](const std::string &method, Json args = Json::array()) {
      auto value = invoke(app.program, method, args, host);
      if (value.is_string())
        return value.get<std::string>();
      std::string html;
      for (const std::string child : value)
        html += child;
      return html;
    };
    out[lang]["hero"] = show("HeroCopy.show");
    out[lang]["frameworkStory"] = show("FrameworkStory.show", Json::array({true}));
    out[lang]["developers"] = show("DeveloperPage.show", Json::array({true}));
    out[lang]["faq"] = show("ServicePage.show");
    for (std::string key : {"imprint", "terms", "privacy"})
      out[lang][key] = show("InfoPage.show", Json::array({key}));
  }
  return out;
}
std::string Formwerk::executePage(const Json &ctx,
                                  const std::string &intro) const {
  auto lang = ctx.at("route").at("lang").get<std::string>(),
       name = ctx.at("route").at("name").get<std::string>();
  auto title = esc(messages.at(name == "home" ? "heroSmall" : name).at(lang)) +
               " · " + esc(ctx.at("state").at("design").at("brand"));
  const std::string preload = uiContextUrl.empty() ? "" :
      "<link rel=\"preload\" as=\"fetch\" crossorigin href=\"" + uiContextUrl + "\">";
  return "<!doctype html><html lang=\"" + lang +
         "\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" "
         "content=\"width=device-width,initial-scale=1\"><title>" +
         title +
         "</title>" + preload + "<link rel=\"icon\" href=\"" + app.assetPrefix + "/ui/weba-mark.svg\"><link "
         "rel=\"stylesheet\" href=\"" +
         app.assetPrefix + "/ui/framework.css?v=" + app.assetPrefix.substr(3) +
         "\"><link rel=\"stylesheet\" href=\"" + app.assetPrefix +
         "/ui/shop.css?v=" + app.assetPrefix.substr(3) +
         "\"><link rel=\"stylesheet\" href=\"" + app.assetPrefix +
         "/ui/webassembler.css\"><script src=\"" + app.assetPrefix + "/ui/theme.js\"></script>"
         "</head><body><a class=\"skip\" href=\"#main\">" +
         esc(messages.at("skip").at(lang)) +
         "</a><div id=\"shop\"><main id=\"main\" tabindex=\"-1\" class=\"wrap "
         "page\">" +
         intro +
         "</main></div><dialog class=\"window\" id=\"window\"><header><h2 "
         "data-window-title></h2><button class=\"icon-button\" "
         "data-window-close aria-label=\"" +
         esc(messages.at("close").at(lang)) +
         "\">×</button></header><div class=\"window-body\" "
         "data-window-body></div></dialog><div class=\"notice\" "
         "role=\"status\" id=\"notice\" hidden></div><div "
         "class=\"loading-overlay\" id=\"loading\" role=\"status\" "
         "hidden><span class=\"spinner\"></span></div><script "
         "type=\"application/json\" id=\"initial-state\">" +
         scriptJson(ctx) + "</script><script type=\"module\" src=\"" +
         app.assetPrefix + "/ui/app.js?v=" + app.assetPrefix.substr(3) +
         "\"></script></body></html>";
}
Reply Formwerk::page(const CustomerSession &me, const std::string &path,
                     const Json &query) {
  std::string lang = path == "/en" || path.starts_with("/en/") ? "en" : "de",
              id;
  Json route = {
      {"name", "missing"}, {"lang", lang}, {"params", Json::object()}};
  static const std::regex routeId("[A-Za-z0-9_-]+");
  for (const auto &r : routes) {
    std::string partial = r.at("paths").at(lang),
                p = "/" + lang + (partial.empty() ? "" : "/" + partial);
    auto slot = p.find("/:id");
    if (slot != p.npos && path.starts_with(p.substr(0, slot + 1))) {
      auto value = path.substr(slot + 1);
      if (value.size() > 90 ||
          !std::regex_match(value, routeId))
        continue;
      id = value;
      p = p.substr(0, slot + 1) + id;
    }
    if (path == p) {
      route = r;
      route["lang"] = lang;
      route["params"] = id.empty() ? Json::object() : Json{{"id", id}};
      break;
    }
  }
  auto state = action(me, "state", nullptr).at("value");
  auto name = route.at("name").get<std::string>();
  Reply result;
  auto has = [&](const char *collection) {
    return std::any_of(state.at(collection).begin(), state.at(collection).end(),
                       [&](const Json &item) { return item.at("id") == id; });
  };
  if (name == "missing" || (name == "product" && !has("products")) ||
      (name == "receipt" && !has("orders")) ||
      (name == "category" &&
       !(id == "desk" || id == "light" || id == "living" || id == "table")))
    result.status = 404;
  if ((name == "admin" || name == "editor") && !me.admin)
    result.status = 403;
  Json management = name == "admin" && me.admin
                        ? action(me, "admin", nullptr).at("value")
                        : Json(nullptr);
  std::string intro =
      "<h1>" + esc(messages.at(name == "home" ? "heroSmall" : name).at(lang)) +
      "</h1>";
  if (name == "home") {
    intro = "<section class=\"hero wrap\">" + content.at(lang).at("hero").get<std::string>() +
            "<div class=\"hero-photo\">" + content.at(lang).value("heroImage", "") + "</div></section>";
  }
  if (content.at(lang).contains(name))
    intro += content.at(lang).at(name).get<std::string>();
  if (name == "home" || name == "catalog")
    for (auto &product : state.at("products"))
      intro += "<a href=\"/" + lang + "/" +
               (lang == "de" ? "objekt/" : "object/") + esc(product.at("id")) +
               "\">" + esc(product.at("name")) + "</a> ";
  if (name == "home")
    intro += "<section id=\"webassembler\">" + content.at(lang).at("frameworkStory").get<std::string>() + "</section>";
  if (name == "product")
    for (auto &p : state.at("products"))
      if (p.at("id") == id)
        intro = "<h1>" + esc(p.at("name")) + "</h1><p>" +
                esc(p.at("description").at(lang)) + "</p>";
  Json ctx = {{"native", true}, {"route", route}, {"state", std::move(state)},
              {"query", query}, {"management", std::move(management)},
              {"assetBase", app.assetPrefix}, {"uiContext", uiContextUrl}};
  if (!inlineUi.is_null()) ctx.update(inlineUi);
  result.bytes = executePage(ctx, intro);
  result.headers["Content-Type"] = "text/html; charset=utf-8";
  auto pageHeaders =
      app.execute("PageHeaders.apply", Json::array({name, lang}));
  result.headers.insert(pageHeaders.headers.begin(), pageHeaders.headers.end());
  return result;
}
Reply Formwerk::request(const std::string &method, const std::string &path,
                        const Json &query, const std::string &body,
                        const std::string &token, bool secure,
                        const std::string &langHint, const std::string &peer,
                        const std::string *upload, const MediaRequest &media) {
  Reply r;
  if (method == "GET" && path == "/") {
    r.status = 302;
    r.headers["Location"] = langHint == "en" ? "/en" : "/de";
    return r;
  }
  if (method == "POST" && path == "/api/client-error") {
    static std::mutex reportMutex;
    static std::chrono::steady_clock::time_point last;
    static std::string ref;
    std::lock_guard lock(reportMutex);
    auto now = std::chrono::steady_clock::now();
    if (ref.empty() || now - last > std::chrono::seconds(1)) {
      ref =
          app.failure(std::runtime_error("client"), "browser").at("reference");
      last = now;
    }
    r.value = {{"reference", ref}};
    return r;
  }
  if (method == "GET" && path == "/api/revision") {
    r.value = {{"revision", generation()}};
    return r;
  }
  if ((method == "GET" || media.head) && path.starts_with("/media/")) {
    auto id = path.substr(7);
    if (!std::regex_match(id, std::regex("[a-f0-9]{32}\\.(png|jpeg|webp)")))
      throw RequestError(404, "missing");
    if (!app.publishedMedia(id))
      throw RequestError(404, "missing");
    r = readPublicResource(app.data / "files", "uploads/" + id, 2 * 1024 * 1024, media);
    r.headers["Content-Type"] = "image/" + id.substr(id.find('.') + 1);
    return r;
  }
  if (method == "GET" && path == "/api/v1/actions") {
    r.value = {{"actions", catalog(false)}};
    return r;
  }
  if (method == "GET" && !path.starts_with("/api/") && path != "/de" &&
      path != "/en" && !path.starts_with("/de/") && !path.starts_with("/en/"))
    throw RequestError(404, "missing");
  if (method == "POST" && (path == "/api/v1/actions/element.list" ||
                           path == "/api/v1/actions/element.inspect"))
    return perform({}, path.substr(16), input(body), secure, peer);
  auto me = session(token, true);
  if ((method == "GET" || media.head) && path.starts_with("/api/recordings/"))
    return recordingFile(me, path.substr(16), media);
  if (method == "GET" && path.starts_with("/api/invoices/") &&
      path.ends_with(".pdf"))
    return invoiceFile(me, path.substr(14, path.size() - 18));
  if (method == "POST" && path.starts_with("/api/v1/actions/")) {
    r = perform(me, path.substr(16), input(body), secure, peer);
    if (me.fresh && !r.headers.contains("Set-Cookie"))
      r.headers["Set-Cookie"] = cookie(me.token, secure);
    return r;
  }
  if (method == "POST" && path.starts_with("/api/auth/")) {
    r = perform(me, canonical(path.substr(10)), input(body), secure, peer);
    if (me.fresh && !r.headers.contains("Set-Cookie"))
      r.headers["Set-Cookie"] = cookie(me.token, secure);
    return r;
  }
  if (method == "POST" && path == "/api/action") {
    auto m = input(body);
    if (!m.contains("name") || !m.at("name").is_string() ||
        m.at("name") == "upload")
      throw RequestError(400, "form");
    r = perform(me, canonical(m.at("name")), m.value("input", Json(nullptr)),
                secure, peer);
    r.value = {{"result", r.value}};
  } else if (method == "POST" && path == "/api/upload") {
    r = perform(me, "media.upload", nullptr, secure, peer, upload);
    r.value = {{"path", r.value.at("value")}};
  } else if (method == "GET" && path.starts_with("/api/exports/")) {
    auto id = path.substr(13);
    auto job = action(me, "jobStatus", {{"id", id}}).at("value");
    if (!job.is_object() || job.at("state") != "done" ||
        job.at("name") != "catalog.export")
      throw RequestError(404, "missing");
    auto file = "exports/" + id + ".zip";
    if (!std::regex_match(id, std::regex("[a-f0-9]{32}")) ||
        job.at("result").at("path") != file)
      throw RequestError(404, "missing");
    r.bytes = readPublicFile(app.data / "files", file, 9 * 1024 * 1024);
    r.headers["Content-Type"] = "application/zip";
    r.headers["Content-Disposition"] =
        "attachment; filename=webassembler-catalog.zip";
  } else if (method == "GET" && !path.starts_with("/api/"))
    r = page(me, path, query);
  else
    throw RequestError(404, "missing");
  if (me.fresh && !r.headers.contains("Set-Cookie"))
    r.headers["Set-Cookie"] = cookie(me.token, secure);
  return r;
}
} // namespace wa
