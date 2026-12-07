# Einen eigenen Demo-Shop betreiben

[English](demo-shop.md) · **Deutsch** · [Betriebshandbuch](operations.de.md)

Der native C++-Server enthält einen vollständigen Beispielshop für die **Demo GmbH**. Beim ersten Start legt er sechs Produkte, vier Kategorien und Preislisten in EUR und USD an. Warenkorb, Wertgutscheine, Kundenkonten und PDF-Rechnungen funktionieren lokal mit abgeschaltetem Stripe und SMTP. Der Shop spricht Deutsch, Englisch, Französisch, Italienisch und Spanisch.

## Aus Quellcode oder Archiv starten

Verwende Debian 13 auf x86-64 mit den Systempaketen aus dem [Betriebshandbuch](operations.de.md). Führe im Quellverzeichnis `make -j2` aus. Alternativ lade das Artefakt `riegelwerk-linux-x86_64` aus einem erfolgreichen [GitHub-Actions-Lauf](https://github.com/Maetti79/Riegelwerk/actions/workflows/test.yml) herunter. Entpacke die ZIP-Datei und das enthaltene `.tar.gz`. Wechsle in das Verzeichnis mit `build/rgl` und `shop/`.

Diese Befehle laufen unter deinem eigenen Benutzerkonto. Die ersten zwei Zeilen legen ein dauerhaftes Verzeichnis außerhalb des Projekts fest. Der Schlüsselspeicher wird einmal pro Installation angelegt und bei jedem Neustart wiederverwendet.

```sh
shop_state="$HOME/.local/state/riegelwerk-demo"
mkdir -p -m 700 "$shop_state"
export RGL_KEY_DIR="$shop_state/keys"
if [ ! -d "$RGL_KEY_DIR" ]; then ./build/rgl keys init "$RGL_KEY_DIR"; fi
./build/rgl serve shop/app.json --port 8080 --data "$shop_state/data"
```

Öffne <http://127.0.0.1:8080/de>, lege einen Artikel in den Warenkorb und erstelle beim Checkout ein Konto. Gib deinem **bereits registrierten** Betreiberkonto in einem zweiten Terminal im Projektverzeichnis die Adminrolle. Ersetze die Beispieladresse durch die Adresse des Kontos.

```sh
shop_state="$HOME/.local/state/riegelwerk-demo"
export RGL_KEY_DIR="$shop_state/keys"
./build/rgl grant-admin shop/app.json --data "$shop_state/data" owner@example.test
```

Öffne <http://127.0.0.1:8080/de/verwaltung>. Jede Installation hat ihre eigenen Administratoren und Schlüssel. Angemeldete Kunden können unter **Mein Konto** freiwillig einen Passkey hinzufügen. Für den Hardware-Key-Test verwende die konfigurierte HTTPS-Adresse. Ein zweiter Sicherheitsschlüssel lässt sich ebenfalls hinzufügen. [Zugriff, TLS und Datensicherung](operations.de.md)

## Einen Kauf durchspielen

1. Stelle in der Verwaltung unter **Verkauf → Gutscheine** einen Wertgutschein über 100 USD aus und kopiere den angezeigten Code. In der Übersicht siehst du die letzten vier Zeichen und das Restguthaben.
2. Öffne ein separates Browserprofil als Kunde. Wähle USD, suche **Ripple**, lege einen Becher in den Warenkorb und registriere dich beim Checkout. Gib die Lieferanschrift und bei Bedarf eine abweichende Rechnungsanschrift ein.
3. Löse den Gutschein ein. Mit den mitgelieferten Preisen und Versandkosten kostet der Becher 39 USD. Bestätige den offenen Betrag von 0 USD. Der Beleg führt zur PDF-Rechnung. Auf dem Gutschein bleiben 61 USD. Ohne Gutschein lässt sich derselbe Kauf als simulierte Bestellung durchspielen.
4. Öffne in der Verwaltung den Kunden und seine Bestellung. Wähle für die Statistik USD. Bestellwerte in EUR und USD werden getrennt berechnet. Produkte, Kategorien, Produktbilder und das Shopdesign haben eigene Bereiche.

## Die Installation anpassen

| In der Verwaltung | In der privaten Serverkonfiguration |
| --- | --- |
| Firmenname und Anschrift, getrennte EUR- und USD-Preise, Lieferländer, Versand und Steuerbehandlung | Datenbank und Datenverzeichnis, HTTPS-Adresse und Zertifikat, Schlüsselverzeichnis, SMTP- und Stripe-Zugangsdaten, Bildnormalisierung |
| Impressum, Bedingungen, Datenschutz und Cookie-Texte je Sprache | `RGL_CONFIG` wählt die Datei aus. Die Verwaltung zeigt Integrationsstatus und Datenpfad an. |

Die Währungsauswahl verwendet hinterlegte Preise. Die Mustertexte kennzeichnen den Demobetrieb. Auf der Cookie-Seite lassen sich das Speichern von Sprache und Design erlauben und die Auswahl widerrufen. Warenkorb und Anmeldung verwenden Sitzungscookies. Wer den Shop übernimmt, kann eigene Texte und Einstellungen hinterlegen. Die optionale [Stripe-Anbindung](payments.de.md) unterstützt Testzahlungen mit einem eigenen Stripe-Testkonto. Der [Rechnungsversand per SMTP](operations.de.md) setzt einen konfigurierten Mailserver und eine bestätigte Empfängeradresse voraus.

Die [gehostete Vorschau](https://riegelwerk.maetti79.chatgpt.site/de) verwendet den Worker-Adapter mit Plattformanmeldung. Das native Paket enthält die in dieser Anleitung verwendete Händlerverwaltung, einlösbare Wertgutscheine, Stripe und den PDF-Rechnungsgenerator.
