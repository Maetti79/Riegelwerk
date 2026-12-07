#include "storefront.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <cairo/cairo-pdf.h>
#include <curl/curl.h>
#include <iomanip>
#include <regex>
#include <sstream>

namespace rgl {
namespace {
Json loadInvoice(App &app, const std::string &id, const std::string &owner,
                 bool admin) {
  Connection db(app.databaseFile);
  Query q(db.db,
          "SELECT p.detail,p.created,p.owner,n.seq FROM purchases p JOIN "
          "invoice_numbers n ON n.purchase=p.id WHERE p.id=? AND (p.owner=? OR "
          "?='yes')",
          {id, owner, admin ? "yes" : "no"});
  if (!q.row())
    throw RequestError(404, "missing");
  stripe::requireSettled(db.db, id);
  auto out = app.vault->open("formwerk/order/" + id + "/detail/v1",
                             Json::parse(q.text(0)));
  out["date"] = q.text(1).substr(0, 10);
  out["number"] = std::string(id.starts_with("RGL-") ? "RGL-" : "FW-") + std::to_string(sqlite3_column_int64(q.s, 3));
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
  line(issuer.value("issuer", "Riegelwerk Demo"), 22);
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
  if (d.value("mode", "") == "demo")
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
Reply Storefront::invoiceFile(const CustomerSession &me, const std::string &id) {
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
Json Storefront::invoiceAction(const CustomerSession &me, const std::string &op,
                             const Json &args, const std::string &peer) {
  if (!args.contains("id") || !args.at("id").is_string())
    throw RequestError(400, "form");
  auto id = args.at("id").get<std::string>();
  Connection c(app.databaseFile);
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
  {
    Transaction tx(c);
    Query recipient(
        c.db,
        "SELECT u.id,u.email_index FROM purchases p JOIN customer_accounts u "
        "ON p.owner='u:'||u.id JOIN confirmed_mailboxes v ON v.account=u.id "
        "AND v.email_index=u.email_index WHERE p.id=?",
        {id});
    if (!recipient.row())
      throw RequestError(403, "mailUnverified");
    // Reserve capacity once per invoice. The RGL job's permanent dedupe key
    // also covers a retry after the reservation transaction commits.
    Query reserve(
        c.db, "INSERT OR IGNORE INTO invoice_admissions VALUES(?,unixepoch())",
        {id});
    reserve.row();
    if (sqlite3_changes(c.db)) {
      throttle(c.db, "mail.global", 40);
      throttle(c.db, app.vault->index("mail.peer", peer), 15);
      throttle(c.db, "mail.account." + recipient.text(0), 5);
      throttle(c.db, "mail.recipient." + recipient.text(1), 5);
    }
    tx.commit();
  }
  auto task = app.execute("InvoiceDelivery.queue", Json::array({id}))
                  .value.get<std::string>();
  Query(c.db,
        "INSERT OR IGNORE INTO invoice_tasks(task,owner) SELECT ?,owner FROM "
        "purchases WHERE id=?",
        {task, id})
      .row();
  return task;
}
namespace {
Json sendMail(const Json &smtp, const std::string &recipient,
              const std::string &subject, const std::string &body,
              const std::string &msgId, const std::string &attachment = {},
              const std::string &filename = {}) {
  std::string url = smtp.at("url"), sender = smtp.at("from");
  if (subject.empty() || subject.size() > 160 || body.size() > 65536 ||
      subject.find_first_of("\r\n") != subject.npos ||
      subject.find('\0') != subject.npos)
    throw RequestError(400, "form");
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
  curl_slist *hs = nullptr;
  for (const auto &v :
       {"From: " + mailFrom, "To: " + mailTo, "Subject: " + subject,
        "Message-ID: <" + msgId + "@" + sender.substr(sender.find('@') + 1) +
            ">"})
    hs = curl_slist_append(hs, v.c_str());
  List headers(hs, curl_slist_free_all);
  curl_easy_setopt(h, CURLOPT_HTTPHEADER, hs);
  std::unique_ptr<curl_mime, decltype(&curl_mime_free)> mime(curl_mime_init(h),
                                                             curl_mime_free);
  auto text = curl_mime_addpart(mime.get());
  curl_mime_data(text, body.data(), body.size());
  curl_mime_type(text, "text/plain; charset=UTF-8");
  if (!attachment.empty()) {
    auto part = curl_mime_addpart(mime.get());
    curl_mime_data(part, attachment.data(), attachment.size());
    curl_mime_type(part, "application/pdf");
    curl_mime_filename(part, filename.c_str());
    curl_mime_encoder(part, "base64");
  }
  curl_easy_setopt(h, CURLOPT_MIMEPOST, mime.get());
  if (curl_easy_perform(h) != CURLE_OK)
    throw std::runtime_error("SMTP delivery failed");
  return {{"delivered", true}};
}
} // namespace
Json documentCapability(App &app, const std::string &op, const Json &args) {
  if (op == "pdf.invoice") {
    if (args.size() != 2 || !args[0].is_string() || !args[1].is_object() ||
        args[1].dump().size() > 65536)
      throw RequestError(400, "form");
    auto invoice = args[1];
    invoice["issuer"] = app.settings.value("invoice", Json::object());
    if (!invoice.contains("items") || !invoice.at("items").is_array() ||
        invoice.at("items").size() > 500)
      throw RequestError(400, "form");
    int64_t total = 0;
    for (auto &item : invoice.at("items")) {
      if (!item.is_object() || !item.contains("name") ||
          !item["name"].is_string() || !item.contains("qty") ||
          !item["qty"].is_number_integer() || item["qty"] < 1 ||
          item["qty"] > 1000000 || !item.contains("price") ||
          !item["price"].is_number_integer() || item["price"] < 0 ||
          item["price"] > 1000000000)
        throw RequestError(400, "form");
      total += item["qty"].get<int64_t>() * item["price"].get<int64_t>();
    }
    if (invoice.contains("total") && invoice["total"] != total)
      throw RequestError(400, "form");
    invoice["total"] = total;
    for (auto k : {"number", "date", "order", "name", "street", "postal",
                   "city", "country"})
      if (!invoice.contains(k) || !invoice[k].is_string())
        throw RequestError(400, "form");
    return integration(app, "file.write", Json::array({args[0], pdf(invoice)}));
  }
  auto cfg = app.settings.value("smtp", Json(nullptr));
  if (!cfg.is_object() || args.size() != 3 || !args[0].is_string() ||
      !args[1].is_string() || !args[2].is_string())
    throw RequestError(400, "mailUnavailable");
  auto recipients = cfg.value("recipients", Json::object());
  std::string alias = args.at(0);
  if (!recipients.contains(alias))
    throw RequestError(403, "mailUnavailable");
  return sendMail(cfg, recipients.at(alias), args.at(1), args.at(2),
                  "rgl-" + randomHex(16));
}
Json Storefront::deliverInvoice(const std::string &id) {
  auto d = loadInvoice(app, id, "", true);
  const auto &smtp = app.settings.at("smtp");
  std::string recipient;
  {
    Connection c(app.databaseFile);
    Query q(c.db,
            "SELECT u.id,u.contact FROM purchases p JOIN customer_accounts u "
            "ON p.owner='u:'||u.id JOIN confirmed_mailboxes v ON "
            "v.account=u.id AND v.email_index=u.email_index WHERE p.id=?",
            {id});
    if (!q.row())
      throw std::runtime_error("Recipient missing");
    recipient = app.vault
                    ->open("formwerk/account/" + q.text(0) + "/contact/v1",
                           Json::parse(q.text(1)))
                    .at("email");
  }
  auto number = d.at("number").get<std::string>();
  return sendMail(smtp, recipient, "Rechnung / Invoice " + number,
                  "Ihre Rechnung ist beigefuegt. Your invoice is attached.",
                  "invoice-" + id, pdf(d), number + ".pdf");
}
} // namespace rgl
