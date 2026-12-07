# WebAssembler UI components

**English** · [Deutsch](components.de.md) · [All guides](README.md)

<a name="webassembler-komponenten"></a>

The WebAssembler mark interlocks the letters W and A in blue (`#0081ff`) and black (`#000000`). The shop header, footer, favicon and component gallery all use `public/project-mark.svg`. Set a custom logo in the layout editor.

Explore the component gallery at `/en/components` or `/de/komponenten`. The footer also opens a guided tour of the current shop page. The examples share the shop's assets and versioned URLs.

The modules in `public/shop/` group layout and navigation, catalog views, the cart and customer account, and admin tools. `public/views.js` connects them to routing, translations and the layout editor.

<a name="komponenten-in-eigenen-anwendungen-verwenden"></a>

## Use components in your own application

In a native WA app, list each public CSS, font and JavaScript file in the manifest. `examples/catalog/app.json` serves local copies of Inter and JetBrains Mono and includes `framework/components.rgl` as a source file. The font licenses are in this documentation directory. A smaller project can use the stylesheet on its own.

~~~rgl
let ui = new Components()
let status = ui.badge("human", "Verified")
let total = ui.kpi("Orders", 12)
let saved = ui.notice("ok", "Saved", "The change is available.")
~~~

These methods escape their text arguments for HTML. Static templates can use the CSS classes directly. Applications share the `wa-` prefix for classes, `--wa-` for CSS variables and `data-wa-` for interactive behavior.

| Component | Usage |
| --- | --- |
| Colors and type | `public/webassembler.css` defines the palette, typography, radii, spacing and motion. The local `theme.js` script in the document head applies the system preference or a saved theme. |
| Layout | `wa-app`, `wa-sidebar`, `wa-topbar`, `wa-footer`, `wa-card`, `wa-panel`, `wa-empty`, `wa-kpi` and `wa-skeleton` |
| Buttons | `wa-btn` with `wa-btn--primary`, `--secondary`, `--outline`, `--ghost`, `--confirm`, `--cancel`, `--danger` or `--danger-soft` |
| Forms | `wa-field`, `wa-label`, `wa-input`, `wa-textarea`, `wa-select`, `wa-check` and `wa-switch`. Connect help and error text with `aria-describedby` and mark invalid fields with `aria-invalid`. |
| Navigation | Use `data-wa-tabs` with the ARIA roles `tablist`, `tab` and `tabpanel`. Use `data-wa-menu` with a trigger and `menuitem`. Both support the arrow keys, Home and End. |
| Selection | `data-wa-segmented` emits `wa:select` with the selection in `event.detail.value`. |
| Feedback | `toast(region, text, kind)`, `withBusy(region, button, work)` and `startTour(steps, lang, trigger)` are exported by `public/webassembler.js`. Each tour step specifies a DOM target, title and text. |
| Dialogs | Give `<dialog data-wa-dialog>` a unique ID. Open it with `data-wa-open="ID"` and dismiss it with `data-wa-close`. |
| Status | `wa-badge--human`, `wa-badge--machine`, `--ok`, `--warn`, `--danger`, `--brand` and `--plain`. Use `wa-notice` to group a heading with an explanation. |
| Product lists | `collection(rows, mode, columns)` in `public/collection.js` renders cards or a table with images and formatted prices. |

For interactive templates, call `installUI()` from `webassembler.js` once in the browser. The module uses event delegation and continues working after a view change. The shop's full markup examples are in `public/design-demo.js`. Approving or removing a sample request affects only the open example.
