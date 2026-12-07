# Riegelwerk-Komponenten

[English](components.md) · **Deutsch** · [Alle Handbücher](README.de.md)

Das Riegelwerk-Logo aus den verschränkten Buchstaben W und A in Blau (`#0081ff`) und Schwarz (`#000000`) liegt in `public/riegelwerk-mark.svg`. Shopkopf, Footer, Favicon und Komponentenübersicht verwenden dieselbe Grafik. Ein eigenes Logo lässt sich im Layout-Editor hinterlegen.

Der Shop stellt die interaktive Bibliothek unter `/de/komponenten` und `/en/components` bereit. Der Footer enthält außerdem die Hilfetour für die aktuelle Shopseite. Alle Beispiele verwenden dieselben Assets und denselben Versionspfad wie der Shop.

Die Shopansichten in `public/shop/` gruppieren Layout und Navigation, Katalog, Warenkorb und Kundenkonto sowie Administration. `public/views.js` verbindet sie mit Routing, Übersetzungen und dem Layout-Editor.

## Komponenten in eigenen Anwendungen verwenden

Für eine native RGL-Anwendung deklariert das Manifest exakt die öffentlichen CSS-, Schrift- und JavaScript-Dateien. `examples/catalog/app.json` zeigt die lokale Auslieferung von Inter und JetBrains Mono und bindet `framework/components.rgl` als Quelle ein. Die Schriftlizenzen liegen in diesem Verzeichnis. Ein kleineres Projekt kann allein das Stylesheet verwenden.

```rgl
let ui = new Components()
let status = ui.badge("human", "Geprüft")
let total = ui.kpi("Bestellungen", 12)
let saved = ui.notice("ok", "Gespeichert", "Die Änderung ist verfügbar.")
```

Diese Methoden maskieren die übergebenen Texte für HTML. Statische Vorlagen können die Klassen direkt verwenden. Die Präfixe `rgl-` für Klassen, `--rgl-` für CSS-Variablen und `data-rgl-` für interaktive Komponenten sind über alle Anwendungen gleich.

| Element | Verwendung |
| --- | --- |
| Farben und Schriften | `public/riegelwerk.css` definiert die Riegelwerk-Palette, Typografie, Radien, Abstände und Bewegungen. Die kleine lokale `theme.js` im Dokumentkopf übernimmt die Systemeinstellung und die gespeicherte Auswahl. |
| Layout | `rgl-app`, `rgl-sidebar`, `rgl-topbar`, `rgl-footer`, `rgl-card`, `rgl-panel`, `rgl-empty`, `rgl-kpi` und `rgl-skeleton` |
| Schaltflächen | `rgl-btn` mit `rgl-btn--primary`, `--secondary`, `--outline`, `--ghost`, `--confirm`, `--cancel`, `--danger` oder `--danger-soft` |
| Formulare | `rgl-field`, `rgl-label`, `rgl-input`, `rgl-textarea`, `rgl-select`, `rgl-check`, `rgl-switch`, Hilfetext und Fehler mit `aria-describedby` und `aria-invalid` |
| Navigation | `data-rgl-tabs` mit den ARIA-Rollen tablist, tab und tabpanel. `data-rgl-menu` mit Menüauslöser und menuitem. Beide unterstützen Pfeiltasten, Home und End. |
| Auswahl | `data-rgl-segmented` meldet die Auswahl über `rgl:select` mit `event.detail.value`. |
| Feedback | `toast(region, text, kind)`, `withBusy(region, button, work)` und `startTour(steps, lang, trigger)` aus `public/riegelwerk.js`. Die Schritte einer Tour enthalten DOM-Ziel, Titel und Text. |
| Dialoge | `<dialog data-rgl-dialog>` mit eigener ID. Auslöser verwenden `data-rgl-open="ID"`, Abbrechen verwendet `data-rgl-close`. |
| Status | `rgl-badge--human`, `rgl-badge--machine`, `--ok`, `--warn`, `--danger`, `--brand`, `--plain`. Hinweise mit `rgl-notice` gruppieren Überschrift und Erklärung. |
| Produktlisten | `collection(rows, mode, columns)` aus `public/collection.js` rendert Karten oder Tabellen mit Bild und formatiertem Preis. |

Für interaktive Vorlagen `installUI()` aus `riegelwerk.js` einmal im Browser aufrufen. Das Modul arbeitet mit delegierten Ereignissen, auch nach einem Ansichtswechsel. Die vom Shop verwendeten vollständigen Markup-Beispiele stehen in `public/design-demo.js`. Die Freigabe und das Entfernen einer Beispielanfrage wirken ausschließlich auf das geöffnete Beispiel.
