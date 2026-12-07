# Upgrade to Riegelwerk

**English** · [Deutsch](upgrade.de.md) · [All guides](README.md)

The native executable is `rgl`. Rename application sources from `.wa` to `.rgl` and update their entries in your manifest, imports, build scripts and editor configuration. Run `rgl check shop/shop.rgl` and start the shop with `rgl serve shop/app.json --data DIRECTORY`. Both runtimes use the same source extension.

| Surface | Current name |
| --- | --- |
| Git remote | `https://github.com/Maetti79/Riegelwerk.git` |
| Linux package and service | `riegelwerk-linux-x86_64.tar.gz` and `riegelwerk.service` |
| Configuration | `RGL_CONFIG`, `RGL_KEY_DIR` and other `RGL_*` settings |
| Design system | `riegelwerk.css`, `riegelwerk.js`, `rgl-*` classes, `--rgl-*` CSS properties and `data-rgl-*` attributes |
| Editor | Language ID `riegelwerk`, grammar `source.riegelwerk`, language server `rgl lsp` |

For an existing installation, stop the old service, back up the database and keys, and point the renamed service at the same private configuration and data directory. Give its service account access to those existing private files. A fresh installation creates `rgl.sqlite`. If the directory contains `wa.sqlite`, the server opens it in place with any SQLite journal or WAL files. A directory containing both filenames requires an explicit operator decision. Keep your existing private keys and application secret. Historical invoices retain their numbers.

The native server accepts the previous session cookie and environment prefix during migration. With Cloudflare, keep the existing D1 database, R2 bucket and Durable Object namespace and update the binding names in the existing deployment. Apply D1 migration `0004_riegelwerk_brand.sql`. The two runtimes update only a shipped default shop name. An uploaded logo or custom name remains the operator’s choice.

For an existing Git checkout, set the new origin after GitHub has completed the rename.

```sh
git remote set-url origin https://github.com/Maetti79/Riegelwerk.git
```
