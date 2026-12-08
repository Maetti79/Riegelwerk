# Einen eigenen Demo-Shop betreiben

[English](demo-shop.md) · **Deutsch** · [Betriebshandbuch](operations.de.md)

Der native C++-Server enthält einen vollständigen Beispielshop für die **Demo GmbH**. Beim ersten Start legt er sechs Produkte, vier Kategorien und Preislisten in EUR und USD an. Warenkorb, Wertgutscheine, Kundenkonten und PDF-Rechnungen funktionieren lokal mit abgeschaltetem Stripe und SMTP. Der Shop spricht Deutsch, Englisch, Französisch, Italienisch und Spanisch.

## In der gehosteten Demo bestellen

1. Öffne den [Demo-Shop](https://riegelwerk.maetti79.chatgpt.site/de), wähle EUR oder USD und lege einen Becher **Ripple** in den Warenkorb. Der Beispielpreis beträgt 34 EUR oder 39 USD.
2. Gehe zur Kasse, melde dich mit deiner E-Mail-Adresse und deinem Shop-Kennwort an und wähle **Demogutschein verwenden**. Jedes Konto hat anfangs 100 EUR und 100 USD in getrennten Guthaben. Die Kasse zeigt das Restguthaben der gewählten Währung.
3. Prüfe den Betrag, setze das Häkchen für die unverbindliche Testbestellung und wähle **Testbestellung aufgeben**. Reicht der Gutschein für einen Teilbetrag, simuliert der Shop den Rest. Dafür brauchst du weder Zahlungsdaten noch eine echte Anschrift. Es wird nichts abgebucht oder versandt.
4. Der Beleg öffnet sich automatisch. Auf ihm steht die Bestellnummer. Unter **Mein Konto → Bestellungen** kannst du die Bestellung erneut öffnen. Bei den Beispielpreisen und ungenutztem Guthaben bleiben nach einem Becher 66 EUR oder 61 USD für den nächsten Kauf in derselben Währung.

## Shopkonto und Wiederherstellung

Zur Registrierung genügen eine E-Mail-Adresse und ein Kennwort mit mindestens zwölf Zeichen. Der Shop zeigt dir einmalig einen Wiederherstellungscode, den du etwa in deinem Passwortmanager ablegen kannst. Über **Anmelden → Passwort vergessen?** setzt du damit ein neues Kennwort. Nach der Wiederherstellung erhältst du einen neuen Code. Bestehende Sitzungen enden und hinterlegte Passkeys bleiben mit deinem Konto verbunden. Bei eingerichtetem Mailversand steht außerdem ein Wiederherstellungslink per E-Mail zur Verfügung.

Für Kunden ist ein Passkey freiwillig. Die Verwaltung erfordert eine Anmeldung mit dem Kennwort des freigeschalteten Betreiberkontos und eine Passkey-Bestätigung.

## Adressen und Passkeys

Wähle unter **Mein Konto → Meine Adressen** die Option **Adressen hinzufügen**. Trage deine Lieferanschrift ein. Lasse **Rechnungsadresse entspricht der Lieferadresse** ausgewählt oder gib eine abweichende Rechnungsanschrift ein. Wähle **Speichern**. Über **Adressen bearbeiten** kannst du beide Anschriften später ändern. Für die Testbestellung in der gehosteten Demo ist das Speichern einer Anschrift freiwillig.

Im nativen Shop kannst du unter **Mein Konto** einen optionalen Passkey hinzufügen und dich damit anmelden. In der gehosteten Demo meldest du dich zuerst mit deinem Shop-Kennwort an und wählst im Konto **Passkey oder Sicherheitsschlüssel hinzufügen**. Hast du bereits einen Schlüssel hinterlegt, wähle bei der Abfrage **Sicherheitsschlüssel bestätigen**, um auf deine gespeicherten Adressen zuzugreifen. Erscheint in der eingebetteten Vorschau keine Geräteabfrage, öffne die Kontoseite unter der HTTPS-Adresse des Shops in einem eigenen Browser-Tab. Starte den Vorgang dort erneut und bestätige ihn am Gerät. [Kontoseite der gehosteten Demo öffnen](https://riegelwerk.maetti79.chatgpt.site/de/konto)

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

Öffne <http://127.0.0.1:8080/de/verwaltung>. Jede Installation hat eigene Administratoren und Schlüssel. Verwende beim Hinzufügen eines Hardware-Schlüssels die konfigurierte HTTPS-Adresse deines Shops. [Zugriff, TLS und Datensicherung](operations.de.md)

## Einen Händlergutschein im nativen Shop testen

Für einen schnellen Test als Kunde lasse Stripe unkonfiguriert, melde dich an und wähle an der Kasse **Demogutschein verwenden**. Mit den folgenden Schritten kannst du als Betreiber einen Gutschein über einen selbst gewählten Betrag ausstellen.

1. Stelle in der Verwaltung unter **Verkauf → Gutscheine** einen Wertgutschein über 100 USD aus und kopiere den angezeigten Code. In der Übersicht siehst du die letzten vier Zeichen und das Restguthaben.
2. Öffne ein separates Browserprofil als Kunde. Wähle USD, suche **Ripple**, lege einen Becher in den Warenkorb und registriere dich beim Checkout. Gib die Lieferanschrift und bei Bedarf eine abweichende Rechnungsanschrift ein.
3. Löse den Gutschein ein. Mit den mitgelieferten Preisen und Versandkosten kostet der Becher 39 USD. Bestätige den offenen Betrag von 0 USD. Der Beleg führt zur PDF-Rechnung. Auf dem Gutschein bleiben 61 USD. Ohne Gutschein lässt sich derselbe Kauf als simulierte Bestellung durchspielen.
4. Öffne in der Verwaltung den Kunden und seine Bestellung. Wähle für die Statistik USD. Bestellwerte in EUR und USD werden getrennt berechnet. Produkte, Kategorien, Produktbilder und das Shopdesign haben eigene Bereiche.

## Die Installation anpassen

| In der Verwaltung | In der privaten Serverkonfiguration |
| --- | --- |
| Firmenname und Anschrift, getrennte EUR- und USD-Preise, Lieferländer, Versand und Steuerbehandlung | Datenbank und Datenverzeichnis, HTTPS-Adresse und Zertifikat, Schlüsselverzeichnis, SMTP- und Stripe-Zugangsdaten, Bildnormalisierung |
| Impressum, Bedingungen, Datenschutz und Cookie-Texte je Sprache | `RGL_CONFIG` wählt die Datei aus. Die Verwaltung zeigt Integrationsstatus und Datenpfad an. |

Die Währungsauswahl verwendet hinterlegte Preise. Die Mustertexte kennzeichnen den Demobetrieb. Auf der Cookie-Seite lassen sich das Speichern von Sprache und Design erlauben und die Auswahl widerrufen. Warenkorb und Anmeldung verwenden Sitzungscookies. Wer den Shop übernimmt, kann eigene Texte und Einstellungen hinterlegen. Der Rechnungsversand per E-Mail setzt einen konfigurierten Mailserver und eine bestätigte Empfängeradresse voraus. [SMTP einrichten](operations.de.md)

Um eine Kartenzahlung im nativen Shop zu testen, hinterlege die privaten Stripe-Testschlüssel und gib eine Bestellung mit offenem Restbetrag auf. Nach der Zahlungsbestätigung kannst du die PDF-Rechnung herunterladen. [Stripe-Testmodus einrichten](payments.de.md)
