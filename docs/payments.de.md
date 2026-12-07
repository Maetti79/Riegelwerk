# Stripe Checkout

[English](payments.md) · **Deutsch** · [Alle Leitfäden](README.de.md)

Der native C++-Shop unterstützt einmalige Kartenzahlungen in EUR und USD über Stripe Checkout. Stripe ist optional. Mit der Voreinstellung `"stripe": null` entstehen Demobestellungen lokal. In der gehosteten Worker-Vorschau kannst du mit persönlichem Demoguthaben einen Kauf durchspielen. [In der gehosteten Demo bestellen](demo-shop.de.md#in-der-gehosteten-demo-bestellen)

## Testmodus einrichten

In der nativen Verwaltung zeigt **Einstellungen → Zahlung, E-Mail und Server** den aktiven Stripe-Modus. Um ihn zu ändern, bearbeite die private JSON-Datei, die `RGL_CONFIG` auswählt. Der mitgelieferte systemd-Dienst verwendet `/opt/riegelwerk/private/settings.json`. Stripe-Zugangsdaten gehören in diese Datei auf dem Server. [Linux-Dienst einrichten](operations.de.md)

1. Trage unter `publicOrigin` die kanonische Shop-Adresse ein. Registriere den öffentlichen HTTPS-Endpunkt `/api/webhooks/stripe` in deiner Stripe-Testumgebung. Stripe muss ihn ohne Kundenanmeldung erreichen können.
2. Wähle die Ereignisse `checkout.session.completed`, `checkout.session.expired` und `checkout.session.async_payment_succeeded`. Trage das Signaturgeheimnis dieses Endpunkts und deinen geheimen Test-API-Schlüssel in die private Konfiguration ein. Verwende die Dateirechte 0600 und starte den Dienst neu.
3. Prüfe den aktiven Modus in der Verwaltung. Lege als Kunde einen Artikel in den Warenkorb und gehe mit einem offenen Betrag zur Kasse. Gib auf der Stripe-Testseite die Testkarte `4242 4242 4242 4242`, ein zukünftiges Ablaufdatum und eine dreistellige Prüfziffer ein. Sobald Stripe die Zahlung bestätigt hat, kannst du die PDF-Rechnung unter **Mein Konto** bei der Bestellung öffnen. Die Zahlung erscheint auch in deiner Stripe-Testumgebung. [Stripe-Testkarten](https://docs.stripe.com/testing)

Der folgende Auszug zeigt die privaten Einstellungen. Ersetze die Platzhalter durch Zugangsdaten derselben Stripe-Umgebung.

```json
{
  "publicOrigin": "https://shop.example.org",
  "stripe": {
    "mode": "test",
    "secretKey": "<geheimer Stripe-Testschlüssel>",
    "webhookSecret": "<Signaturgeheimnis des Endpunkts>"
  }
}
```

Für lokale Tests kann die Stripe CLI Ereignisse an den Server auf Loopback weiterleiten. Verwende das vom Listener ausgegebene Signaturgeheimnis und erzeuge über den Shop eine neue Bestellung mit passender Checkout-Sitzung.

```sh
stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded --forward-to http://127.0.0.1:8080/api/webhooks/stripe
```

## Wertgutscheine

Unter **Verkauf → Gutscheine** stellst du in der nativen Verwaltung einen Gutschein in einer Währung aus. `checkout.quote` liefert Warenwert, Versand, angerechnetes Guthaben und Restbetrag. Bei vollständiger Deckung schließt der Shop die Zahlung lokal ab. Bei Teildeckung reserviert er das Guthaben, während Stripe den Restbetrag einzieht. Demo- und Testguthaben sind von Live-Guthaben getrennt. Livebetrieb braucht vollständige Händlerangaben, lokalisierte Rechtstexte, Versand- und Steuereinstellungen sowie die Freigabe in der Verwaltung. [Einen Beispielkauf durchspielen](demo-shop.de.md)

## Aktionen und Zahlungsstatus

| Aktion | Ergebnis |
| --- | --- |
| `order.place` | Speichert die Bestellung, Positionen und Summe in ganzen Cent. Verwende bei einer Wiederholung denselben Bestellschlüssel. |
| `order.pay` mit `{"id":"…"}` | Öffnet die Stripe-Checkout-Sitzung der eigenen Bestellung oder setzt sie fort. Zur Eingabe der Kartendaten öffnest du die zurückgegebene `url` im Browser. |
| `payment.status` mit `{"id":"…"}` | Liefert `pending`, `paid`, `expired`, `canceled` oder `demo`. |

Shop, HTTP-API und MCP verwenden dieselben Aktionen mit Kundenanmeldung. Die Bestellseite zeigt den gespeicherten Zustand. Der Server bestätigt eine Zahlung erst, wenn ein signiertes Stripe-Ereignis zu Bestellung, Zahlungsversuch, Währung und Betrag passt. Bis dahin warten Rechnung und Bearbeitung. Nach bestätigtem Ablauf einer Sitzung mit reserviertem Gutschein gibt der Shop das Guthaben frei und schließt den Zahlungsversuch. Dieses Guthaben kann für eine neue Bestellung eingesetzt werden. Ohne Gutschein kann eine neue Sitzung für dieselbe Bestellung beginnen. Geht die Antwort auf das Anlegen einer Sitzung verloren, verwendet der Server bei einer Wiederholung denselben gespeicherten Schlüssel. Ist das Zeitfenster verstrichen und fehlen Sitzungs-ID und signiertes Ereignis, gleiche die Bestellung vor einer weiteren Zahlung in Stripe ab.

Für den Livebetrieb brauchst du den Modus `live`, einen Live-API-Schlüssel, das Signaturgeheimnis des Live-Endpunkts und eine HTTPS-Adresse. Bestehende Demo- und Testbestellungen behalten ihren Modus. Mit `stripe: null` werden neue Bestellungen wieder als Demo angelegt. Rückerstattungen verwaltest du separat in Stripe.

[Stripe Checkout](https://docs.stripe.com/payments/checkout) · [Webhook-Signaturen](https://docs.stripe.com/webhooks/signature) · [Betriebsanleitung](operations.de.md)
