# Riegelwerk UI components

**English** · [Deutsch](components.de.md) · [All guides](README.md)

<a name="riegelwerk-komponenten"></a>

The Riegelwerk mark interlocks the letters W and A in blue (`#0081ff`) and black (`#000000`). The shop header, footer, favicon and component gallery all use `public/riegelwerk-mark.svg`. Set a custom logo in the layout editor.

Explore the component gallery at `/en/components` or `/de/komponenten`. The footer also opens a guided tour of the current shop page. The examples share the shop's assets and versioned URLs.

The modules in `public/shop/` group layout and navigation, catalog views, the cart and customer account, and admin tools. `public/views.js` connects them to routing, translations and the layout editor.

<a name="komponenten-in-eigenen-anwendungen-verwenden"></a>

## Use components in your own application

In a native RGL app, list each public CSS, font and JavaScript file in the manifest. `examples/catalog/app.json` serves local copies of Inter and JetBrains Mono and includes `framework/components.rgl` as a source file. The font licenses are in this documentation directory. A smaller project can use the stylesheet on its own.

~~~rgl
let ui = new Components()
let status = ui.badge("human", "Verified")
let total = ui.kpi("Orders", 12)
let saved = ui.notice("ok", "Saved", "The change is available.")
~~~

These methods escape their text arguments for HTML. Static templates can use the CSS classes directly. Applications share the `rgl-` prefix for classes, `--rgl-` for CSS variables and `data-rgl-` for interactive behavior.

| Component | Usage |
| --- | --- |
| Colors and type | `public/riegelwerk.css` defines the palette, typography, radii, spacing and motion. The local `theme.js` script in the document head applies the system preference or a saved theme. |
| Layout | `rgl-app`, `rgl-sidebar`, `rgl-topbar`, `rgl-footer`, `rgl-card`, `rgl-panel`, `rgl-empty`, `rgl-kpi` and `rgl-skeleton` |
| Buttons | `rgl-btn` with `rgl-btn--primary`, `--secondary`, `--outline`, `--ghost`, `--confirm`, `--cancel`, `--danger` or `--danger-soft` |
| Forms | `rgl-field`, `rgl-label`, `rgl-input`, `rgl-textarea`, `rgl-select`, `rgl-check` and `rgl-switch`. Connect help and error text with `aria-describedby` and mark invalid fields with `aria-invalid`. |
| Navigation | Use `data-rgl-tabs` with the ARIA roles `tablist`, `tab` and `tabpanel`. Use `data-rgl-menu` with a trigger and `menuitem`. Both support the arrow keys, Home and End. |
| Selection | `data-rgl-segmented` emits `rgl:select` with the selection in `event.detail.value`. |
| Feedback | `toast(region, text, kind)`, `withBusy(region, button, work)` and `startTour(steps, lang, trigger)` are exported by `public/riegelwerk.js`. Each tour step specifies a DOM target, title and text. |
| Dialogs | Give `<dialog data-rgl-dialog>` a unique ID. Open it with `data-rgl-open="ID"` and dismiss it with `data-rgl-close`. |
| Status | `rgl-badge--human`, `rgl-badge--machine`, `--ok`, `--warn`, `--danger`, `--brand` and `--plain`. Use `rgl-notice` to group a heading with an explanation. |
| Product lists | `collection(rows, mode, columns)` in `public/collection.js` renders cards or a table with images and formatted prices. |

For interactive templates, call `installUI()` from `riegelwerk.js` once in the browser. The module uses event delegation and continues working after a view change. The shop's full markup examples are in `public/design-demo.js`. Approving or removing a sample request affects only the open example.
