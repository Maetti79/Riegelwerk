#pragma once
#include "language.hpp"
#include <string>
#include <vector>

// Transactional emails. Templates are plain text in five languages with
// {{placeholders}}. Merchants override subject and body per type and language;
// an empty override falls back to the built-in text.
namespace rgl::mail {
// Template types, in the order the back office lists them.
const std::vector<std::string> &types();
// Placeholders a type may use, without braces.
std::vector<std::string> placeholders(const std::string &type);
// Built-in {subject, body} for a type and language.
Json defaults(const std::string &type, const std::string &lang);
// Rejects unknown types, languages, placeholders and header-breaking subjects.
Json validate(const std::string &type, const std::string &lang, const Json &subject, const Json &body);
// Fills a template. Unknown or missing values become empty text.
Json render(const Json &overrides, const std::string &type, const std::string &lang, const Json &values);
// Sample values for previews.
Json sample(const std::string &type, const std::string &lang);
// RFC 2047 encoded-word for a header value with non-ASCII text.
std::string header(const std::string &value);
} // namespace rgl::mail

namespace rgl {
// Sends one plain-text message over SMTP with TLS 1.3 (invoice.cpp).
Json sendMail(const Json &smtp, const std::string &recipient, const std::string &subject,
              const std::string &body, const std::string &msgId, const std::string &attachment,
              const std::string &filename, const std::string &fromName);
} // namespace rgl
