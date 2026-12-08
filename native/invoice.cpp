#include "storefront.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include "currency.hpp"
#include "mail.hpp"
#include "commerce.hpp"
#include <cairo/cairo-pdf.h>
#include <curl/curl.h>
#include "tls_policy.hpp"
#include <iomanip>
#include <regex>
#include <sstream>

namespace rgl {
namespace {
Json loadInvoice(App &app, const std::string &id, const std::string &owner,
                 bool admin) {
  Connection db(app.databaseFile);
  Query q(db.db,
          "SELECT p.detail,p.created,s.state,n.seq,s.live,p.status FROM purchases p "
          "JOIN invoice_numbers n ON n.purchase=p.id LEFT JOIN stripe_payments s ON s.purchase=p.id "
          "WHERE p.id=? AND (p.owner=? OR "
          "?='yes')",
          {id, owner, admin ? "yes" : "no"});
  if (!q.row())
    throw RequestError(404, "missing");
  const auto status = q.text(2);
  if ((!status.empty() && status != "paid") || q.text(5) == "canceled" || q.text(5) == "cancelled")
    throw RequestError(409,"paymentPending");
  auto out = app.vault->open("formwerk/order/" + id + "/detail/v1",
                             Json::parse(q.text(0)));
  const auto mode = out.value("mode","demo");
  if (status.empty() && mode != "demo") throw RequestError(409,"paymentPending");
  if (mode == "stripe") out["mode"] = sqlite3_column_int(q.s,4) ? "live" : "test";
  out["date"] = q.text(1).substr(0, 10);
  out["number"] = std::string(id.starts_with("RGL-") ? "RGL-" : "FW-") + std::to_string(sqlite3_column_int64(q.s, 3));
  out["order"] = id;
  Query layout(db.db, "SELECT data FROM records WHERE collection='settings' AND id='invoiceTemplate'");
  if (layout.row()) {
    const auto all = Json::parse(layout.text(0));
    const auto lang = out.value("lang", "de");
    if (all.is_object() && all.contains(lang)) out["template"] = all.at(lang);
  }
  return out;
}
struct InvoiceLabels {
  const char *invoice, *order, *billedTo, *shippingAddress, *taxId, *items, *goods, *shipping,
             *net, *tax, *gross, *voucher, *remainder, *exemption, *demo, *test, *emailBody;
};
const InvoiceLabels &invoiceLabels(const std::string &lang) {
  static const InvoiceLabels de{"Rechnung","Bestellung","Rechnungsanschrift","Lieferanschrift","Steuernummer / USt-IdNr.",
    "Artikel · Menge × Einzelpreis · Betrag","Warenwert","Versand","Nettobetrag","Enthaltene Umsatzsteuer",
    "Rechnungsbetrag (brutto)","Mit Wertgutschein bezahlt",
    "Restbetrag nach Gutschein","Kein Umsatzsteuerausweis gemäß Kleinunternehmerregelung.",
    "Demobestellung","Testbestellung","Ihre Rechnung finden Sie im Anhang."};
  static const InvoiceLabels en{"Invoice","Order","Billing address","Shipping address","Tax / VAT ID",
    "Item · Quantity × unit price · Amount","Merchandise","Shipping","Net amount","VAT included","Invoice total (gross)",
    "Paid by gift voucher","Amount after voucher",
    "VAT is not charged under the small-business scheme.","Demo order","Test order","Your invoice is attached."};
  static const InvoiceLabels fr{"Facture","Commande","Adresse de facturation","Adresse de livraison","Identifiant fiscal",
    "Article · Quantité × prix unitaire · Montant","Marchandises","Livraison","Montant hors taxe","TVA incluse",
    "Total de la facture","Payé par bon d’achat",
    "Montant après bon d’achat","TVA non facturée au titre du régime des petites entreprises.",
    "Commande de démonstration","Commande de test","Votre facture se trouve en pièce jointe."};
  static const InvoiceLabels it{"Fattura","Ordine","Indirizzo di fatturazione","Indirizzo di spedizione","Codice fiscale / partita IVA",
    "Articolo · Quantità × prezzo unitario · Importo","Importo della merce","Spedizione","Imponibile","IVA inclusa",
    "Totale lordo fattura","Pagato con buono acquisto",
    "Importo dopo il buono","IVA non addebitata in base al regime delle piccole imprese.",
    "Ordine dimostrativo","Ordine di prova","La fattura è allegata a questo messaggio."};
  static const InvoiceLabels es{"Factura","Pedido","Dirección de facturación","Dirección de envío","Identificación fiscal",
    "Artículo · Cantidad × precio unitario · Importe","Importe de los productos","Envío","Base imponible","IVA incluido",
    "Importe total bruto","Pagado con vale",
    "Importe tras aplicar el vale","No se aplica IVA en el régimen de pequeñas empresas.",
    "Pedido de demostración","Pedido de prueba","Se adjunta la factura."};
  if (lang == "en") return en;
  if (lang == "fr") return fr;
  if (lang == "it") return it;
  if (lang == "es") return es;
  return de;
}
std::string decimal(int64_t hundredths, const std::string &lang) {
  std::ostringstream s;
  s << hundredths / 100 << (lang == "en" ? '.' : ',') << std::setw(2)
    << std::setfill('0') << hundredths % 100;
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
  const auto lang = d.value("lang","de"), currency = d.value("currency","EUR");
  const auto &labels = invoiceLabels(lang);
  const auto layout = d.value("template", Json::object());
  const auto custom = [&](const char *key) {
    const auto v = layout.is_object() ? layout.value(key, Json()) : Json();
    return v.is_string() && v.get_ref<const std::string &>().find_first_not_of(" \t\r\n") != std::string::npos
               ? v.get<std::string>() : std::string();
  };
  const auto paragraph = [&](const std::string &text, double size) {
    size_t start = 0;
    while (start <= text.size()) {
      const auto end = text.find('\n', start);
      auto part = text.substr(start, end == text.npos ? text.npos : end - start);
      if (!part.empty() && part.back() == '\r') part.pop_back();
      if (part.empty()) y += size / 2; else line(part, size);
      if (end == text.npos) break;
      start = end + 1;
    }
  };
  const auto title = custom("title").empty() ? std::string(labels.invoice) : custom("title");
  const auto money = [&](int64_t cents) { return decimal(cents,lang) + " " + currency; };
  const auto issuer = d.value("issuer", Json::object());
  line(issuer.value("issuer", "Demo GmbH"), 22);
  if (!issuer.value("address", "").empty()) line(issuer.at("address"));
  if (!issuer.value("email", "").empty()) line(issuer.at("email"));
  if (!issuer.value("taxId", "").empty())
    line(std::string(labels.taxId) + "  " + issuer.at("taxId").get<std::string>());
  y += 10;
  line(title + " " + d.at("number").get<std::string>(), 18);
  line(d.at("date").get<std::string>() + "   |   " + labels.order + " " +
       d.at("order").get<std::string>());
  y += 12;
  const auto &billing = d.contains("billing") ? d.at("billing") : d;
  const auto printAddress = [&](const char *label, const Json &address) {
    line(label,10);
    line(address.at("name"));
    line(address.at("street"));
    line(address.at("postal").get<std::string>() + " " + address.at("city").get<std::string>() +
         "  " + address.at("country").get<std::string>());
  };
  printAddress(labels.billedTo,billing);
  if (d.contains("shippingAddress") && d.at("shippingAddress") != billing)
    printAddress(labels.shippingAddress,d.at("shippingAddress"));
  y += 14;
  if (!custom("intro").empty()) { paragraph(custom("intro"), 11); y += 8; }
  line(labels.items,10);
  for (auto &row : d.at("items"))
    line(row.at("name").get<std::string>() + "    " +
         std::to_string(row.at("qty").get<int>()) + " × " +
         money(row.at("price")) + "    " +
         money(row.at("qty").get<int64_t>() * row.at("price").get<int64_t>()));
  y += 15;
  const auto total = d.at("total").get<int64_t>();
  const auto gross = d.value("gross",total), discount = d.value("discount",int64_t{0});
  const auto amount = [&](const char *label, int64_t value, double size = 12) {
    line(std::string(label) + "    " + money(value),size);
  };
  if (d.contains("subtotal")) amount(labels.goods,d.at("subtotal"));
  if (d.contains("shipping")) amount(labels.shipping,d.at("shipping"));
  const auto taxMode = d.value("taxMode","unset");
  if (taxMode == "inclusive_vat") {
    const auto tax = d.at("tax").get<int64_t>();
    amount(labels.net,gross-tax);
    // Orders with several tax classes list the VAT of each rate.
    const auto taxes = d.value("taxes", Json::array());
    if (taxes.is_array() && taxes.size() > 1) {
      for (const auto &entry : taxes) {
        auto label = std::string(labels.tax) + " (" + decimal(entry.at("rateBps"),lang) + " %)";
        amount(label.c_str(),entry.at("tax").get<int64_t>());
      }
    } else {
      auto label = std::string(labels.tax) + " (" + decimal(d.at("taxRateBps"),lang) + " %)";
      amount(label.c_str(),tax);
    }
  } else if (taxMode == "small_business") {
    line(labels.exemption,10);
  }
  amount(labels.gross,gross,16);
  if (discount > 0) {
    amount(labels.voucher,discount);
    amount(labels.remainder,total);
  }
  const auto mode = d.value("mode", "");
  if (mode == "demo") line(labels.demo,10);
  if (mode == "test") line(labels.test,10);
  if (!custom("footer").empty()) { y += 14; paragraph(custom("footer"), 10); }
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
Json sendMail(const Json &smtp, const std::string &recipient,
              const std::string &subject, const std::string &body,
              const std::string &msgId, const std::string &attachment,
              const std::string &filename, const std::string &fromName) {
  std::string url = smtp.at("url"), sender = smtp.at("from");
  if (subject.empty() || subject.size() > 400 || body.size() > 65536 ||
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
  tls::configureClient(h);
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
  auto display = fromName;
  for (auto &ch : display) if (ch == '\r' || ch == '\n' || ch == '"' || ch == '\\') ch = ' ';
  if (display.size() > 120) display.resize(120);
  const auto from = display.find_first_not_of(' ') == std::string::npos
                        ? mailFrom
                        : (mail::header(display) == display ? "\"" + display + "\"" : mail::header(display)) + " " + mailFrom;
  for (const auto &v :
       {"From: " + from, "To: " + mailTo, "Subject: " + mail::header(subject),
        std::string("Auto-Submitted: auto-generated"),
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
    int64_t subtotal = 0;
    for (auto &item : invoice.at("items")) {
      if (!item.is_object() || !item.contains("name") ||
          !item["name"].is_string() || !item.contains("qty") ||
          !item["qty"].is_number_integer() || item["qty"] < 1 ||
          item["qty"] > 1000000 || !item.contains("price") ||
          !item["price"].is_number_integer() || item["price"] < 0 ||
          item["price"] > 1000000000)
        throw RequestError(400, "form");
      subtotal += item["qty"].get<int64_t>() * item["price"].get<int64_t>();
    }
    const auto cents = [&](const char *name,int64_t upper) -> int64_t {
      if (!invoice.contains(name)) return 0;
      const auto &v = invoice.at(name);
      if (!v.is_number_integer() || v < 0 || v > upper) throw RequestError(400,"form");
      return v.get<int64_t>();
    };
    const auto gross = subtotal + cents("shipping",1000000000);
    const auto total = gross - cents("discount",gross);
    if ((invoice.contains("total") && invoice.at("total") != total) ||
        (invoice.contains("subtotal") && invoice.at("subtotal") != subtotal) ||
        (invoice.contains("gross") && invoice.at("gross") != gross))
      throw RequestError(400,"form");
    if (invoice.contains("currency") && (!invoice.at("currency").is_string() || !currency::known(invoice.at("currency"))))
      throw RequestError(400,"form");
    for (const auto *key : {"lang","mode","taxMode"})
      if (invoice.contains(key) && !invoice.at(key).is_string()) throw RequestError(400,"form");
    const auto taxMode = invoice.value("taxMode","unset");
    const auto tax = cents("tax",gross), rate = cents("taxRateBps",10000);
    if (taxMode == "inclusive_vat") {
      if (!invoice.contains("tax") || !invoice.contains("taxRateBps")) throw RequestError(400,"form");
    } else if ((taxMode != "small_business" && taxMode != "unset") || tax || rate) {
      throw RequestError(400,"form");
    }
    for (const auto *key : {"billing","shippingAddress"}) {
      if (!invoice.contains(key)) continue;
      const auto &address = invoice.at(key);
      for (const auto *part : {"name","street","postal","city","country"})
        if (!address.contains(part) || !address.at(part).is_string()) throw RequestError(400,"form");
    }
    invoice["subtotal"] = subtotal;
    invoice["gross"] = gross;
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
                  "rgl-" + randomHex(16), {}, {}, {});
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
  const auto &labels = invoiceLabels(d.value("lang","de"));
  return sendMail(smtp, recipient, std::string(labels.invoice) + " " + number, labels.emailBody,
                  "invoice-" + id, pdf(d), number + ".pdf", d.value("issuer", Json::object()).value("issuer", ""));
}
std::string Storefront::invoicePdf(const std::string &id, std::string &filename) {
  auto d = loadInvoice(app, id, "", true);
  filename = d.at("number").get<std::string>() + ".pdf";
  return pdf(d);
}
std::string Storefront::invoicePreview(const Json &layout, const std::string &lang) {
  Connection c(app.databaseFile);
  const auto merchant = commerce::settings(c.db, payments);
  const bool de = lang != "en";
  Json sample = {{"lang", lang}, {"currency", merchant.value("currency", "EUR")}, {"number", "RGL-1001"},
                 {"date", "2026-12-08"}, {"order", "RGL-1A2B3C4D"}, {"mode", "demo"},
                 {"issuer", {{"issuer", merchant.value("company", "Shop")}, {"address", merchant.value("address", "")},
                             {"email", merchant.value("email", "")}, {"taxId", merchant.value("vatId", "")}}},
                 {"billing", {{"name", "Ada Lovelace"}, {"street", de ? "Musterstraße 1" : "1 Sample Street"},
                              {"postal", "10115"}, {"city", "Berlin"}, {"country", "DE"}}},
                 {"items", Json::array({{{"name", "Ripple"}, {"qty", 2}, {"price", 3400}},
                                        {{"name", "Arc"}, {"qty", 1}, {"price", 16900}}})},
                 {"subtotal", 23700}, {"shipping", 0}, {"gross", 23700}, {"discount", 0}, {"total", 23700},
                 {"taxMode", merchant.value("taxMode", "unset")}, {"tax", 3784}, {"taxRateBps", 1900},
                 {"template", layout}};
  if (sample.at("taxMode") != "inclusive_vat") { sample["tax"] = 0; sample["taxRateBps"] = 0; }
  return pdf(sample);
}
} // namespace rgl
