#pragma once
#include "app.hpp"
#include "admin_reports.hpp"
#include "seo.hpp"
#include "stripe.hpp"

namespace rgl {
bool mcpVersion(const std::string &);
struct CustomerSession {
  std::string token, owner, user, email, name;
  bool admin = false, fresh = false;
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
