#include "mail.hpp"
#include <map>
#include <openssl/evp.h>
#include <regex>
#include <set>

namespace rgl::mail {
namespace {
const std::vector<std::string> languages{"de", "en", "fr", "it", "es"};
struct Text { const char *subject, *body; };
using Table = std::map<std::string, std::map<std::string, Text>>;

const Table &table() {
  static const Table t{
    {"account.verify", {
      {"de", {"Bitte bestätige deine E-Mail-Adresse",
              "Hallo {{name}},\n\nbitte bestätige deine E-Mail-Adresse für {{shop}}:\n{{link}}\n\nDer Link ist 48 Stunden gültig. Wenn du dich nicht registriert hast, ignoriere diese Nachricht."}},
      {"en", {"Please confirm your email address",
              "Hello {{name}},\n\nplease confirm your email address for {{shop}}:\n{{link}}\n\nThe link is valid for 48 hours. If you did not sign up, ignore this message."}},
      {"fr", {"Veuillez confirmer votre adresse e-mail",
              "Bonjour {{name}},\n\nveuillez confirmer votre adresse e-mail pour {{shop}} :\n{{link}}\n\nLe lien est valable 48 heures. Si vous ne vous êtes pas inscrit, ignorez ce message."}},
      {"it", {"Conferma il tuo indirizzo e-mail",
              "Ciao {{name}},\n\nconferma il tuo indirizzo e-mail per {{shop}}:\n{{link}}\n\nIl link è valido per 48 ore. Se non ti sei registrato, ignora questo messaggio."}},
      {"es", {"Confirma tu dirección de correo",
              "Hola, {{name}}:\n\nconfirma tu dirección de correo para {{shop}}:\n{{link}}\n\nEl enlace es válido durante 48 horas. Si no te has registrado, ignora este mensaje."}}}},
    {"password.reset", {
      {"de", {"Neues Passwort für {{shop}}",
              "Hallo {{name}},\n\nüber diesen Link legst du ein neues Passwort fest:\n{{link}}\n\nDer Link ist {{minutes}} Minuten gültig und funktioniert einmal. Wenn du das nicht angefordert hast, ignoriere diese Nachricht. Dein Passwort bleibt unverändert."}},
      {"en", {"Set a new password for {{shop}}",
              "Hello {{name}},\n\nuse this link to set a new password:\n{{link}}\n\nThe link is valid for {{minutes}} minutes and works once. If you did not request this, ignore this message. Your password stays unchanged."}},
      {"fr", {"Nouveau mot de passe pour {{shop}}",
              "Bonjour {{name}},\n\nce lien vous permet de définir un nouveau mot de passe :\n{{link}}\n\nIl est valable {{minutes}} minutes et ne fonctionne qu’une fois. Si vous n’avez rien demandé, ignorez ce message. Votre mot de passe reste inchangé."}},
      {"it", {"Nuova password per {{shop}}",
              "Ciao {{name}},\n\ncon questo link imposti una nuova password:\n{{link}}\n\nIl link è valido per {{minutes}} minuti e funziona una sola volta. Se non l’hai richiesto, ignora questo messaggio. La tua password resta invariata."}},
      {"es", {"Nueva contraseña para {{shop}}",
              "Hola, {{name}}:\n\ncon este enlace estableces una nueva contraseña:\n{{link}}\n\nEs válido durante {{minutes}} minutos y funciona una sola vez. Si no lo has solicitado, ignora este mensaje. Tu contraseña no cambia."}}}},
    {"order.confirmation", {
      {"de", {"Bestellbestätigung {{order}}",
              "Hallo {{name}},\n\nvielen Dank für deine Bestellung bei {{shop}}.\n\n{{items}}\n\nGesamtbetrag: {{total}}\n\nDeine Bestellung: {{link}}"}},
      {"en", {"Order confirmation {{order}}",
              "Hello {{name}},\n\nthank you for your order at {{shop}}.\n\n{{items}}\n\nTotal: {{total}}\n\nYour order: {{link}}"}},
      {"fr", {"Confirmation de commande {{order}}",
              "Bonjour {{name}},\n\nmerci pour votre commande chez {{shop}}.\n\n{{items}}\n\nTotal : {{total}}\n\nVotre commande : {{link}}"}},
      {"it", {"Conferma d’ordine {{order}}",
              "Ciao {{name}},\n\ngrazie per il tuo ordine su {{shop}}.\n\n{{items}}\n\nTotale: {{total}}\n\nIl tuo ordine: {{link}}"}},
      {"es", {"Confirmación del pedido {{order}}",
              "Hola, {{name}}:\n\ngracias por tu pedido en {{shop}}.\n\n{{items}}\n\nTotal: {{total}}\n\nTu pedido: {{link}}"}}}},
    {"order.canceled", {
      {"de", {"Bestellung {{order}} storniert",
              "Hallo {{name}},\n\ndeine Bestellung {{order}} wurde storniert. {{reason}}\n\nBereits gezahlte Beträge erstatten wir auf das ursprüngliche Zahlungsmittel.\n\n{{link}}"}},
      {"en", {"Order {{order}} canceled",
              "Hello {{name}},\n\nyour order {{order}} has been canceled. {{reason}}\n\nAny amount already paid is refunded to the original payment method.\n\n{{link}}"}},
      {"fr", {"Commande {{order}} annulée",
              "Bonjour {{name}},\n\nvotre commande {{order}} a été annulée. {{reason}}\n\nTout montant déjà payé est remboursé sur le moyen de paiement d’origine.\n\n{{link}}"}},
      {"it", {"Ordine {{order}} annullato",
              "Ciao {{name}},\n\nil tuo ordine {{order}} è stato annullato. {{reason}}\n\nGli importi già pagati vengono rimborsati sul metodo di pagamento originale.\n\n{{link}}"}},
      {"es", {"Pedido {{order}} cancelado",
              "Hola, {{name}}:\n\ntu pedido {{order}} se ha cancelado. {{reason}}\n\nLos importes ya pagados se reembolsan al medio de pago original.\n\n{{link}}"}}}},
    {"order.shipped", {
      {"de", {"Deine Bestellung {{order}} ist unterwegs",
              "Hallo {{name}},\n\ndeine Bestellung {{order}} wurde versandt.\nVersanddienstleister: {{carrier}}\nSendungsnummer: {{tracking}}\n\n{{link}}"}},
      {"en", {"Your order {{order}} is on its way",
              "Hello {{name}},\n\nyour order {{order}} has shipped.\nCarrier: {{carrier}}\nTracking number: {{tracking}}\n\n{{link}}"}},
      {"fr", {"Votre commande {{order}} est en route",
              "Bonjour {{name}},\n\nvotre commande {{order}} a été expédiée.\nTransporteur : {{carrier}}\nNuméro de suivi : {{tracking}}\n\n{{link}}"}},
      {"it", {"Il tuo ordine {{order}} è in viaggio",
              "Ciao {{name}},\n\nil tuo ordine {{order}} è stato spedito.\nCorriere: {{carrier}}\nNumero di tracciamento: {{tracking}}\n\n{{link}}"}},
      {"es", {"Tu pedido {{order}} está en camino",
              "Hola, {{name}}:\n\ntu pedido {{order}} se ha enviado.\nTransportista: {{carrier}}\nNúmero de seguimiento: {{tracking}}\n\n{{link}}"}}}},
    {"return.received", {
      {"de", {"Rücksendung zu {{order}} eingegangen",
              "Hallo {{name}},\n\nwir haben deine Rücksendung zur Bestellung {{order}} erhalten und prüfen sie jetzt. Die Erstattung bestätigen wir dir in einer eigenen Nachricht.\n\n{{link}}"}},
      {"en", {"Return for {{order}} received",
              "Hello {{name}},\n\nwe have received your return for order {{order}} and are checking it now. We will confirm the refund in a separate message.\n\n{{link}}"}},
      {"fr", {"Retour de la commande {{order}} reçu",
              "Bonjour {{name}},\n\nnous avons reçu votre retour pour la commande {{order}} et le vérifions. Nous vous confirmerons le remboursement dans un message séparé.\n\n{{link}}"}},
      {"it", {"Reso dell’ordine {{order}} ricevuto",
              "Ciao {{name}},\n\nabbiamo ricevuto il reso dell’ordine {{order}} e lo stiamo verificando. Ti confermeremo il rimborso in un messaggio separato.\n\n{{link}}"}},
      {"es", {"Devolución del pedido {{order}} recibida",
              "Hola, {{name}}:\n\nhemos recibido tu devolución del pedido {{order}} y la estamos revisando. Te confirmaremos el reembolso en un mensaje aparte.\n\n{{link}}"}}}},
    {"refund.issued", {
      {"de", {"Erstattung zu {{order}}",
              "Hallo {{name}},\n\nwir haben dir {{amount}} für die Bestellung {{order}} erstattet. Je nach Bank dauert die Gutschrift einige Tage.\n\n{{link}}"}},
      {"en", {"Refund for {{order}}",
              "Hello {{name}},\n\nwe have refunded {{amount}} for order {{order}}. Depending on your bank, it may take a few days to appear.\n\n{{link}}"}},
      {"fr", {"Remboursement de la commande {{order}}",
              "Bonjour {{name}},\n\nnous vous avons remboursé {{amount}} pour la commande {{order}}. Selon votre banque, le crédit peut prendre quelques jours.\n\n{{link}}"}},
      {"it", {"Rimborso dell’ordine {{order}}",
              "Ciao {{name}},\n\nti abbiamo rimborsato {{amount}} per l’ordine {{order}}. A seconda della banca, l’accredito può richiedere alcuni giorni.\n\n{{link}}"}},
      {"es", {"Reembolso del pedido {{order}}",
              "Hola, {{name}}:\n\nte hemos reembolsado {{amount}} del pedido {{order}}. Según tu banco, el abono puede tardar unos días.\n\n{{link}}"}}}},
    {"contact.received", {
      {"de", {"Neue Kontaktanfrage von {{name}}",
              "Neue Nachricht über das Kontaktformular von {{shop}}:\n\nName: {{name}}\nE-Mail: {{email}}\n\n{{message}}"}},
      {"en", {"New contact message from {{name}}",
              "New message from the {{shop}} contact form:\n\nName: {{name}}\nEmail: {{email}}\n\n{{message}}"}},
      {"fr", {"Nouveau message de {{name}}",
              "Nouveau message via le formulaire de contact de {{shop}} :\n\nNom : {{name}}\nE-mail : {{email}}\n\n{{message}}"}},
      {"it", {"Nuovo messaggio da {{name}}",
              "Nuovo messaggio dal modulo di contatto di {{shop}}:\n\nNome: {{name}}\nE-mail: {{email}}\n\n{{message}}"}},
      {"es", {"Nuevo mensaje de {{name}}",
              "Nuevo mensaje del formulario de contacto de {{shop}}:\n\nNombre: {{name}}\nCorreo: {{email}}\n\n{{message}}"}}}},
  };
  return t;
}
const std::map<std::string, std::vector<std::string>> &fields() {
  static const std::map<std::string, std::vector<std::string>> f{
      {"account.verify", {"name", "shop", "link"}},
      {"password.reset", {"name", "shop", "link", "minutes"}},
      {"order.confirmation", {"name", "shop", "order", "items", "total", "link"}},
      {"order.canceled", {"name", "shop", "order", "total", "reason", "link"}},
      {"order.shipped", {"name", "shop", "order", "carrier", "tracking", "link"}},
      {"return.received", {"name", "shop", "order", "link"}},
      {"refund.issued", {"name", "shop", "order", "amount", "link"}},
      {"contact.received", {"name", "email", "message", "shop"}}};
  return f;
}
std::string fill(const std::string &text, const Json &values) {
  static const std::regex slot(R"(\{\{\s*([a-z]+)\s*\}\})");
  std::string out;
  auto begin = std::sregex_iterator(text.begin(), text.end(), slot);
  size_t last = 0;
  for (auto it = begin; it != std::sregex_iterator(); ++it) {
    out += text.substr(last, it->position() - last);
    const auto key = (*it)[1].str();
    if (values.contains(key)) out += values.at(key).is_string() ? values.at(key).get<std::string>() : values.at(key).dump();
    last = it->position() + it->length();
  }
  return out + text.substr(last);
}
} // namespace

const std::vector<std::string> &types() {
  static const std::vector<std::string> list{"account.verify", "password.reset", "order.confirmation",
                                             "order.canceled", "order.shipped", "return.received",
                                             "refund.issued", "contact.received"};
  return list;
}
std::vector<std::string> placeholders(const std::string &type) { return fields().at(type); }
Json defaults(const std::string &type, const std::string &lang) {
  const auto &text = table().at(type).at(lang);
  return {{"subject", text.subject}, {"body", text.body}};
}
Json validate(const std::string &type, const std::string &lang, const Json &subject, const Json &body) {
  if (!fields().contains(type)) throw RequestError(400, "field.type");
  if (std::find(languages.begin(), languages.end(), lang) == languages.end()) throw RequestError(400, "field.lang");
  if (!subject.is_string() || subject.get_ref<const std::string &>().size() > 200 ||
      subject.get_ref<const std::string &>().find_first_of("\r\n") != std::string::npos)
    throw RequestError(400, "field.subject");
  if (!body.is_string() || body.get_ref<const std::string &>().size() > 8000) throw RequestError(400, "field.body");
  const auto allowed = fields().at(type);
  static const std::regex slot(R"(\{\{\s*([a-zA-Z_.]*)\s*\}\})");
  for (const auto *text : {&subject, &body}) {
    const auto &s = text->get_ref<const std::string &>();
    for (auto it = std::sregex_iterator(s.begin(), s.end(), slot); it != std::sregex_iterator(); ++it)
      if (std::find(allowed.begin(), allowed.end(), (*it)[1].str()) == allowed.end())
        throw RequestError(400, text == &subject ? "field.subject" : "field.body");
  }
  return {{"subject", subject}, {"body", body}};
}
Json render(const Json &overrides, const std::string &type, const std::string &lang, const Json &values) {
  auto chosen = defaults(type, std::find(languages.begin(), languages.end(), lang) == languages.end() ? "en" : lang);
  if (overrides.is_object() && overrides.contains(type) && overrides.at(type).contains(lang)) {
    const auto &custom = overrides.at(type).at(lang);
    for (const auto *key : {"subject", "body"})
      if (custom.contains(key) && custom.at(key).is_string() &&
          custom.at(key).get_ref<const std::string &>().find_first_not_of(" \t\r\n") != std::string::npos)
        chosen[key] = custom.at(key);
  }
  auto subject = fill(chosen.at("subject"), values);
  for (auto &c : subject) if (c == '\r' || c == '\n') c = ' ';
  return {{"subject", subject}, {"body", fill(chosen.at("body"), values)}};
}
Json sample(const std::string &type, const std::string &lang) {
  const bool de = lang == "de";
  return {{"name", "Ada Lovelace"}, {"shop", "Riegelwerk"}, {"order", "RGL-1A2B3C4D"},
          {"items", de ? "2 × Ripple · 68,00 €\n1 × Arc · 169,00 €" : "2 × Ripple · €68.00\n1 × Arc · €169.00"},
          {"total", de ? "237,00 €" : "€237.00"}, {"amount", de ? "34,00 €" : "€34.00"},
          {"carrier", "DHL"}, {"tracking", "00340434161234567890"},
          {"reason", de ? "Grund: Artikel nicht mehr lieferbar." : "Reason: the item is no longer available."},
          {"minutes", "60"}, {"email", "ada@example.test"},
          {"message", de ? "Ist die Arc-Leuchte dimmbar?" : "Is the Arc lamp dimmable?"},
          {"link", "https://shop.example/" + lang + "/" + (type == "password.reset" ? "reset#…" : "account")}};
}
std::string header(const std::string &value) {
  if (std::all_of(value.begin(), value.end(), [](unsigned char c) { return c >= 32 && c < 127; })) return value;
  // One encoded word per chunk keeps each under the 75-character limit.
  std::string out;
  for (size_t i = 0; i < value.size();) {
    size_t n = std::min<size_t>(45, value.size() - i);
    while (i + n < value.size() && (static_cast<unsigned char>(value[i + n]) & 0xC0) == 0x80) --n;
    std::string encoded(4 * ((n + 2) / 3) + 1, '\0');
    encoded.resize(EVP_EncodeBlock(reinterpret_cast<unsigned char *>(encoded.data()),
                                   reinterpret_cast<const unsigned char *>(value.data() + i), n));
    out += (out.empty() ? "" : " ") + std::string("=?UTF-8?B?") + encoded + "?=";
    i += n;
  }
  return out;
}
} // namespace rgl::mail
