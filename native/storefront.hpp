#pragma once
#include "app.hpp"
#include "admin_reports.hpp"
#include "seo.hpp"
#include "stripe.hpp"
#include <set>

namespace rgl {
bool mcpVersion(const std::string &);
// Lower-case email address after a format check; throws field.email.
std::string normalizeEmail(const Json &value);
// Blind index of a normalized email address.
std::string emailIndex(const Vault &, const std::string &email);
// Refunds, shipments and the history of one order for the back office.
Json orderExtras(sqlite3 *, const Vault &, const std::string &order);
// The shipment and refunded amount a customer sees on an order.
Json orderProgress(sqlite3 *, const Vault &, const std::string &order);
struct CustomerSession {
  std::string token, owner, user, email, name;
  bool admin = false, fresh = false;
  // A password or passkey proof in the last ten minutes (sessions only).
  bool confirmed = false;
  // Set for operator API keys: the key id and its scopes.
  std::string apiKey;
  std::set<std::string> scopes;
};
class Storefront {
  App &app;
  Json settings, routes, messages, design, content, schemas, operations;
  Json elements = Json::object();
  std::string uiContextUrl;
  Json inlineUi;
  AdminReports adminReports;
  seo::Config searchSeo;
  stripe::Configuration payments;
  void loadElements(const Json &definitions);
  Json inspectElement(const std::string &name, const Json &args, bool admin) const;
  // A valid session for read-only requests, or an anonymous viewer.
  CustomerSession viewer(const std::string &token) const;
  Json renderContent() const;
  std::string executePage(const Json &context, const std::string &intro, int status, const std::string &nonce) const;

public:
  Storefront(App &, const Json &config);
  CustomerSession session(const std::string &token, bool create) const;
  Reply request(const std::string &method, const std::string &path,
                const Json &query, const std::string &body,
                const std::string &token, bool secure, const std::string &lang,
                const std::string &peer, const std::string *upload = nullptr,
                const MediaRequest &media = {});
  Json action(const CustomerSession &, const std::string &name,
              const Json &input, const std::string *upload = nullptr);
  std::string canonical(const std::string &) const;
  Json catalog(bool machine) const;
  Reply perform(const CustomerSession &, const std::string &name,
                const Json &input, bool secure, const std::string &peer,
                const std::string *upload = nullptr);
  Reply mcp(const std::string &body, const std::string &token, bool secure,
            const std::string &peer, const std::string &authorization);
  void preserveGuest(const CustomerSession &, const std::string &peer) const;
  void reapSessions() const;
  void stripeWebhook(const std::string &body, const std::string &signature);
  void initPasskeys();
  Json newChallenge(sqlite3 *, const CustomerSession &, const std::string &,
                    bool);
  Json passkeyAction(const CustomerSession &, const std::string &, const Json &,
                     const std::string &peer);
  void initRecordings();
  void initContact();
  Json contactAction(const CustomerSession &, const std::string &, const Json &, const std::string &peer);
  Json digitalAction(const CustomerSession &, const std::string &, const Json &);
  Reply downloadFile(const CustomerSession &, const std::string &, const MediaRequest &);
  Reply recordingFile(const CustomerSession &, const std::string &, const MediaRequest &);
  Json recordingAction(const CustomerSession &, const std::string &,
                       const Json &);
  Reply invoiceFile(const CustomerSession &, const std::string &);
  Json invoiceAction(const CustomerSession &, const std::string &, const Json &,
                     const std::string &peer);
  Json deliverInvoice(const std::string &);
  // Operator API keys and password confirmation (apikeys.cpp, shop_accounts.cpp).
  void initApiKeys();
  CustomerSession apiKeySession(const std::string &token) const;
  void auditKey(const CustomerSession &, const std::string &action, int status) const;
  Json apiKeyAction(const CustomerSession &, const std::string &, const Json &);
  Json confirmPassword(const CustomerSession &, const Json &, const std::string &peer);
  Reply performAction(const CustomerSession &, const std::string &name,
                      const Json &input, bool secure, const std::string &peer,
                      const std::string *upload);
  // Transactional mail, account recovery and the order workflow (workflow.cpp).
  void initWorkflow();
  std::string shopName(sqlite3 *) const;
  // Sends the next due message of the outbox. False when nothing was due.
  bool deliverMail();
  Json accountMailAction(const CustomerSession &, const std::string &, const Json &, const std::string &peer);
  Json orderAction(const CustomerSession &, const std::string &, const Json &);
  Json mailAction(const CustomerSession &, const std::string &, const Json &);
  // These queue a message in the caller's transaction.
  void queueMail(sqlite3 *, const std::string &type, const std::string &lang, const std::string &to,
                 Json values, const std::string &dedupe, const std::string &attach = {});
  void queueOrderMail(sqlite3 *, const std::string &order, const std::string &type,
                      Json values = Json::object(), const std::string &dedupe = {});
  void queueVerification(sqlite3 *, const std::string &account, const std::string &email,
                         const std::string &name, const std::string &lang);
  std::string invoicePdf(const std::string &order, std::string &filename);
  std::string invoicePreview(const Json &layout, const std::string &lang);
  void grant(const std::string &email);
  void confirmMailbox(const std::string &email);
  Json generation() const;
  std::optional<Json> watch(const Json &spec) const;
  static std::string tokenFromCookie(const std::string &cookie);

private:
  Reply auth(const CustomerSession &, const std::string &mode,
             const Json &input, bool secure, const std::string &peer);
  Json pageState(const CustomerSession &, const Json &route, const Json &query) const;
  Reply page(const CustomerSession &, const std::string &path,
             const Json &query, bool stateOnly = false);
  std::string cookie(const std::string &token, bool secure) const;
};
} // namespace rgl
