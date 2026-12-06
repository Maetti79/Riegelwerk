#include "formwerk.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <cairo/cairo-pdf.h>
#include <curl/curl.h>
#include <iomanip>
#include <regex>
#include <sstream>

namespace wa {
namespace {
Json loadInvoice(App &app, const std::string &id, const std::string &owner,
                 bool admin) {
  Connection db(app.data / "wa.sqlite");
  Query q(db.db,
          "SELECT p.detail,p.created,p.owner,n.seq FROM purchases p JOIN "
          "invoice_numbers n ON n.purchase=p.id WHERE p.id=? AND (p.owner=? OR "
          "?='yes')",
          {id, owner, admin ? "yes" : "no"});
  if (!q.row())
    throw RequestError(404, "missing");
  auto out = app.vault->open("formwerk/order/" + id + "/detail/v1",
                             Json::parse(q.text(0)));
  out["date"] = q.text(1).substr(0, 10);
  out["number"] = "FW-" + std::to_string(sqlite3_column_int64(q.s, 3));
  out["order"] = id;
  return out;
}
std::string money(int64_t n) {
  std::ostringstream s;
  s << n / 100 << "," << std::setw(2) << std::setfill('0') << n % 100 << " EUR";
  return s.str();
}
cairo_status_t appendPdf(void *closure, const unsigned char *data,
                         unsigned int size) {
  auto *s = static_cast<std::string *>(closure);
  if (s->size() + size > 2 * 1024 * 1024)
    return CAIRO_STATUS_WRITE_ERROR;
  s->append(reinterpret_cast<const char *>(data), size);
  return CAIRO_STATUS_SUCCESS;
}
std::string pdf(const Json &d) {
  std::string out;
  auto surface = cairo_pdf_surface_create_for_stream(appendPdf, &out, 595, 842);
  auto c = cairo_create(surface);
  double y = 58;
  auto line = [&](std::string label, double size = 12) {
    cairo_select_font_face(c, "DejaVu Sans", CAIRO_FONT_SLANT_NORMAL,
                           CAIRO_FONT_WEIGHT_NORMAL);
    cairo_set_font_size(c, size);
    for (char &ch : label)
      if (static_cast<unsigned char>(ch) < 32)
        ch = ' ';
    std::string part;
    auto draw = [&]() {
      if (y > 785) {
        cairo_show_page(c);
        y = 58;
      }
      cairo_move_to(c, 48, y);
      cairo_show_text(c, part.c_str());
      y += size + 8;
      part.clear();
    };
    for (size_t i = 0; i < label.size();) {
      auto begin = i++;
      while (i < label.size() &&
             (static_cast<unsigned char>(label[i]) & 192) == 128)
        ++i;
      auto letter = label.substr(begin, i - begin);
      cairo_text_extents_t ex{};
      auto next = part + letter;
      cairo_text_extents(c, next.c_str(), &ex);
      if (ex.x_advance > 497 && !part.empty())
        draw();
      part += letter;
    }
    draw();
  };
  auto issuer = d.value("issuer", Json::object());
  line(issuer.value("issuer", "Formwerk Demo"), 22);
  line(issuer.value("address", ""));
  if (!issuer.value("taxId", "").empty())
    line(issuer.at("taxId"));
  y += 10;
  line("Rechnung / Invoice " + d.at("number").get<std::string>(), 18);
  line(d.at("date").get<std::string>() + "   |   " +
       d.at("order").get<std::string>());
  y += 12;
  for (auto key : {"name", "street"})
    line(d.at(key));
  line(d.at("postal").get<std::string>() + " " +
       d.at("city").get<std::string>() + "  " +
       d.at("country").get<std::string>());
  y += 22;
  for (auto &row : d.at("items"))
    line(row.at("name").get<std::string>() + "    " +
         std::to_string(row.at("qty").get<int>()) + " × " +
         money(row.at("price")) + "    " +
         money(row.at("qty").get<int64_t>() * row.at("price").get<int64_t>()));
  y += 15;
  line("Gesamt / Total   " + money(d.at("total")), 16);
  line("Demobestellung / Demo order", 10);
  cairo_show_page(c);
  auto rc = cairo_status(c);
  cairo_destroy(c);
  cairo_surface_finish(surface);
  auto ok = cairo_surface_status(surface);
  cairo_surface_destroy(surface);
  if (rc || ok)
    throw std::runtime_error("PDF generation failed");
  return out;
}
bool mailbox(const std::string &s) {
  return s.size() <= 254 &&
         std::regex_match(
             s,
             std::regex(R"([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63})"));
}
} // namespace
Reply Formwerk::invoiceFile(const CustomerSession &me, const std::string &id) {
  if (me.user.empty())
    throw RequestError(401, "login");
  auto d = loadInvoice(app, id, me.owner, me.admin);
  Reply r;
  r.bytes = pdf(d);
  r.headers["Content-Type"] = "application/pdf";
  r.headers["Content-Disposition"] =
      "attachment; filename=" + d.at("number").get<std::string>() + ".pdf";
  return r;
}
Json Formwerk::invoiceAction(const CustomerSession &me, const std::string &op,
                             const Json &args) {
  if (!args.contains("id") || !args.at("id").is_string())
    throw RequestError(400, "form");
  auto id = args.at("id").get<std::string>();
  Connection c(app.data / "wa.sqlite");
  if (op == "task.get") {
    Query q(c.db, "SELECT 1 FROM invoice_tasks WHERE task=? AND owner=?",
            {id, me.owner});
    if (!q.row())
      throw RequestError(403, "adminOnly");
    return app.execute("InvoiceDelivery.status", Json::array({id})).value;
  }
  auto d = loadInvoice(app, id, me.owner, me.admin);
  if (op == "invoice.get")
    return {{"number", d.at("number")},
            {"url", "/api/invoices/" + id + ".pdf"}};
  if (!app.settings.value("smtp", Json(nullptr)).is_object())
    throw RequestError(503, "mailUnavailable");
  auto task = app.execute("InvoiceDelivery.queue", Json::array({id}))
                  .value.get<std::string>();
  Query(c.db,
        "INSERT OR IGNORE INTO invoice_tasks(task,owner) SELECT ?,owner FROM "
        "purchases WHERE id=?",
        {task, id})
      .row();
  return task;
}
Json Formwerk::deliverInvoice(const std::string &id) {
  auto d = loadInvoice(app, id, "", true);
  const auto &smtp = app.settings.at("smtp");
  std::string url = smtp.at("url"), sender = smtp.at("from"), recipient;
  {
    Connection c(app.data / "wa.sqlite");
    Query q(c.db,
            "SELECT u.id,u.contact FROM purchases p JOIN customer_accounts u "
            "ON p.owner='u:'||u.id WHERE p.id=?",
            {id});
    if (!q.row())
      throw std::runtime_error("Recipient missing");
    recipient = app.vault
                    ->open("formwerk/account/" + q.text(0) + "/contact/v1",
                           Json::parse(q.text(1)))
                    .at("email");
  }
  if (!mailbox(sender) || !mailbox(recipient) ||
      !std::regex_match(url, std::regex(R"(smtps?://[a-zA-Z0-9.:-]+/?)")))
    throw std::runtime_error("Invalid SMTP settings");
  std::unique_ptr<CURL, decltype(&curl_easy_cleanup)> c(curl_easy_init(),
                                                        curl_easy_cleanup);
  if (!c)
    throw std::runtime_error("SMTP unavailable");
  auto h = c.get();
  curl_easy_setopt(h, CURLOPT_URL, url.c_str());
  curl_easy_setopt(h, CURLOPT_USE_SSL, long(CURLUSESSL_ALL));
  curl_easy_setopt(h, CURLOPT_SSLVERSION, long(CURL_SSLVERSION_TLSv1_3));
  curl_easy_setopt(h, CURLOPT_NOSIGNAL, 1L);
  curl_easy_setopt(h, CURLOPT_TIMEOUT, 15L);
  std::string user = smtp.value("username", ""),
              pass = smtp.value("password", ""), ca = smtp.value("caFile", "");
  if (!ca.empty())
    curl_easy_setopt(h, CURLOPT_CAINFO, ca.c_str());
  if (!user.empty()) {
    curl_easy_setopt(h, CURLOPT_USERNAME, user.c_str());
    curl_easy_setopt(h, CURLOPT_PASSWORD, pass.c_str());
  }
  auto mailFrom = "<" + sender + ">", mailTo = "<" + recipient + ">";
  curl_easy_setopt(h, CURLOPT_MAIL_FROM, mailFrom.c_str());
  using List = std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)>;
  List to(curl_slist_append(nullptr, mailTo.c_str()), curl_slist_free_all);
  curl_easy_setopt(h, CURLOPT_MAIL_RCPT, to.get());
  std::string number = d.at("number");
  curl_slist *hs = nullptr;
  for (const auto &v : {"From: " + mailFrom, "To: " + mailTo,
                        "Subject: Rechnung / Invoice " + number,
                        "Message-ID: <invoice-" + id + "@" +
                            sender.substr(sender.find('@') + 1) + ">"})
    hs = curl_slist_append(hs, v.c_str());
  List headers(hs, curl_slist_free_all);
  curl_easy_setopt(h, CURLOPT_HTTPHEADER, hs);
  std::unique_ptr<curl_mime, decltype(&curl_mime_free)> mime(curl_mime_init(h),
                                                             curl_mime_free);
  auto text = curl_mime_addpart(mime.get());
  curl_mime_data(text,
                 "Ihre Rechnung ist beigefuegt. Your invoice is attached.",
                 CURL_ZERO_TERMINATED);
  curl_mime_type(text, "text/plain; charset=UTF-8");
  auto part = curl_mime_addpart(mime.get());
  auto doc = pdf(d);
  curl_mime_data(part, doc.data(), doc.size());
  curl_mime_type(part, "application/pdf");
  curl_mime_filename(part, (number + ".pdf").c_str());
  curl_mime_encoder(part, "base64");
  curl_easy_setopt(h, CURLOPT_MIMEPOST, mime.get());
  if (curl_easy_perform(h) != CURLE_OK)
    throw std::runtime_error("SMTP delivery failed");
  return {{"delivered", true}};
}
} // namespace wa
