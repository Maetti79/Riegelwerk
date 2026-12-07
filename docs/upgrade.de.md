# Auf Riegelwerk umstellen

[English](upgrade.md) · **Deutsch** · [Alle Leitfäden](README.de.md)

Das native Programm heißt `rgl`. Benenne die Quelldateien von `.wa` in `.rgl` um und aktualisiere Manifest, Importe, Buildskripte und Editor-Konfiguration. Prüfe den Shop mit `rgl check shop/shop.rgl` und starte ihn mit `rgl serve shop/app.json --data VERZEICHNIS`. Beide Laufzeiten nutzen dieselbe Dateiendung.

| Bereich | Aktueller Name |
| --- | --- |
| Git-Remote | `https://github.com/Maetti79/Riegelwerk.git` |
| Linux-Paket und Dienst | `riegelwerk-linux-x86_64.tar.gz` und `riegelwerk.service` |
| Konfiguration | `RGL_CONFIG`, `RGL_KEY_DIR` und weitere `RGL_*`-Einstellungen |
| Designsystem | `riegelwerk.css`, `riegelwerk.js`, Klassen `rgl-*`, CSS-Eigenschaften `--rgl-*` und Attribute `data-rgl-*` |
| Editor | Sprachkennung `riegelwerk`, Grammatik `source.riegelwerk`, Sprachserver `rgl lsp` |

Stoppe beim Umstieg den bisherigen Dienst, sichere Datenbank und Schlüssel und verwende im umbenannten Dienst dieselbe private Konfiguration und dasselbe Datenverzeichnis. Gib dem Dienstkonto die erforderlichen Rechte auf die vorhandenen privaten Dateien. Neue Installationen legen `rgl.sqlite` an. Existiert `wa.sqlite`, öffnet der Server diese Datei mit ihren SQLite-Journalen am bisherigen Ort. Sind beide Namen vorhanden, fordert der Server eine eindeutige Auswahl. Behalte Schlüssel und App-Secret bei. Bestehende Rechnungen behalten ihre Nummer.

Der native Server akzeptiert beim Umstieg auch das bisherige Sitzungscookie und das frühere Präfix der Umgebungsvariablen. Verwende bei Cloudflare dieselbe D1-Datenbank, denselben R2-Bucket und denselben Durable-Object-Namensraum. Passe die Bindings im bestehenden Deployment an und wende die D1-Migration `0004_riegelwerk_brand.sql` an. Beide Laufzeiten aktualisieren den ausgelieferten Standardnamen. Eigene Shopnamen und hochgeladene Logos bleiben erhalten.

Sobald GitHub die Umbenennung abgeschlossen hat, kannst du ein vorhandenes Git-Arbeitsverzeichnis auf den neuen Remote umstellen.

```sh
git remote set-url origin https://github.com/Maetti79/Riegelwerk.git
```
