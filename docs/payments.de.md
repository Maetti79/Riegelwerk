# Stripe Checkout

[English](payments.md) · **Deutsch** · [Alle Leitfäden](README.de.md)

Der native Shop unterstützt einmalige Kartenzahlungen in EUR und USD über die von Stripe gehostete Zahlungsseite. In der Standardkonfiguration entstehen Demobestellungen. Diese Einstellung gilt auch für die gehostete Worker-Demo. Der native Server verwendet libcurl und OpenSSL und läuft ohne Node.js.

## Testmodus einrichten

1. Trage unter `publicOrigin` die kanonische Shop-Adresse in die private Konfiguration ein, die `RGL_CONFIG` auswählt. Registriere den öffentlichen HTTPS-Endpunkt `/api/webhooks/stripe` in der Stripe Workbench. Stripe muss ihn ohne Kundenanmeldung erreichen können.
2. Wähle die Ereignisse `checkout.session.completed`, `checkout.session.expired` und `checkout.session.async_payment_succeeded`. Trage das Signaturgeheimnis dieses Endpunkts und deinen geheimen Test-API-Schlüssel in die private Konfiguration ein. Verwende die Dateirechte 0600 und starte den Dienst neu.
3. Registriere ein Kundenkonto, lege einen Artikel in den Warenkorb und schließe die Zahlung im Stripe-Testmodus ab. Prüfe dieselbe Bestellung im Kundenkonto und in der Stripe Workbench.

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

Die Händlerverwaltung stellt Gutscheine in einer Währung aus. `checkout.quote` liefert Warenwert, Versand, angerechnetes Guthaben und Restbetrag. Bei vollständiger Deckung schließt der Shop die Zahlung lokal ab. Bei Teildeckung reserviert er das Guthaben, während Stripe den Restbetrag einzieht. Demo- und Testguthaben sind von Live-Guthaben getrennt. Livebetrieb braucht vollständige Händlerangaben, lokalisierte Rechtstexte, Versand- und Steuereinstellungen sowie die Freigabe in der Verwaltung. [Einen Beispielkauf durchspielen](demo-shop.de.md)

## Aktionen und Zahlungsstatus

| Aktion | Ergebnis |
| --- | --- |
| `order.place` | Speichert die Bestellung, Positionen und Summe in ganzen Cent. Verwende bei einer Wiederholung denselben Bestellschlüssel. |
| `order.pay` mit `{"id":"…"}` | Öffnet die Stripe-Checkout-Sitzung der eigenen Bestellung oder setzt sie fort. Zur Eingabe der Kartendaten öffnest du die zurückgegebene `url` im Browser. |
| `payment.status` mit `{"id":"…"}` | Liefert `pending`, `paid`, `expired`, `canceled` oder `demo`. |

Shop, HTTP-API und MCP verwenden dieselben Aktionen mit Kundenanmeldung. Die Bestellseite zeigt den gespeicherten Zustand. Der Server bestätigt eine Zahlung erst, wenn ein signiertes Stripe-Ereignis zu Bestellung, Zahlungsversuch, Währung und Betrag passt. Bis dahin warten Rechnung und Bearbeitung. Nach bestätigtem Ablauf einer Sitzung mit reserviertem Gutschein gibt der Shop das Guthaben frei und schließt den Zahlungsversuch. Dieses Guthaben kann für eine neue Bestellung eingesetzt werden. Ohne Gutschein kann eine neue Sitzung für dieselbe Bestellung beginnen. Geht die Antwort auf das Anlegen einer Sitzung verloren, verwendet der Server bei einer Wiederholung denselben gespeicherten Schlüssel. Ist das Zeitfenster verstrichen und fehlen Sitzungs-ID und signiertes Ereignis, gleiche die Bestellung vor einer weiteren Zahlung in Stripe ab.

Für den Livebetrieb brauchst du den Modus `live`, einen Live-API-Schlüssel, das Signaturgeheimnis des Live-Endpunkts und eine HTTPS-Adresse. Bestehende Demo- und Testbestellungen behalten ihren Modus. Mit `stripe: null` werden neue Bestellungen wieder als Demo angelegt. Rückerstattungen verwaltest du separat in Stripe.

[Stripe Checkout](https://docs.stripe.com/payments/checkout) · [Webhook-Signaturen](https://docs.stripe.com/webhooks/signature) · [Betriebsanleitung](operations.de.md)
