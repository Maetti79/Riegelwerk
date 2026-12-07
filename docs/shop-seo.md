# Shop SEO and structured product data

**English** · [Deutsch](shop-seo.de.md) · [All guides](README.md)

<a name="suchmaschinen-und-produktdaten"></a>

Public storefront pages include titles, descriptions, social previews and JSON-LD in the initial HTML. Product pages take their name, description, material, dimensions and image from the current catalog. Edits are visible on the next page request. The document head also updates when visitors navigate within the shop.

<a name="öffentlichen-shop-konfigurieren"></a>

## Configure a public shop

Set these values in the native server environment or the Worker's configuration, then restart the server or redeploy the Worker.

~~~sh
RGL_SEO_ORIGIN=https://shop.example.com
RGL_SEO_INDEX=true
RGL_SEO_OFFERS=true
~~~

| Setting | Effect |
| --- | --- |
| `RGL_SEO_ORIGIN` | Fixed public HTTPS origin for the shop. Local testing also supports HTTP on `localhost`, `127.0.0.1` and `[::1]`. |
| `RGL_SEO_INDEX` | With a valid origin, `true` enables indexing of public pages and publishes `/sitemap.xml`. The default is `noindex`. |
| `RGL_SEO_OFFERS` | Set to `true` to add an `Offer` to purchasable products. EUR and USD prices come from separate integer-cent catalog fields. A product needs a price in the displayed currency to publish an offer. The private demo describes products without publishing offers. |

Canonical URLs and reciprocal links for German, English, French, Italian and Spanish use the configured origin. When the displayed currency differs from the shop default, the canonical URL retains its currency parameter. The storefront's `x-default` points to the German variant. Sort and display choices use the list's canonical URL. Selecting a category in the collection points to the category's own URL. Each regular catalog page from page two onward gets its own canonical URL and corresponding language variants.

The sitemap includes the homepage, collection, categories, active products, FAQ and developer page. From 2,001 entries, a sitemap index links the shards. Each entry supplies five localized URLs and their reciprocal language links. Internal search results, sign-in, account, cart, order, admin and error pages get `noindex`. The sitemap and structured data exclude personal information. Private installation access controls apply independently of crawler settings.

<a name="strukturierte-daten-prüfen"></a>

## Check structured data

The homepage describes a `WebSite` and an `Organization`. Lists use `CollectionPage`, products use `Product` and public subpages include a `BreadcrumbList`. When offers are enabled, product pages use the shop's current price and currency. Product markup includes only information present in the catalog.

After publishing, check a public product URL in the Rich Results Test and submit the sitemap in Search Console. Search engines decide which pages to crawl and which results to display. [Product data](https://developers.google.com/search/docs/appearance/structured-data/product-snippet) · [Language variants](https://developers.google.com/search/docs/specialty/international/localized-versions) · [Sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) · [Rich Results Test](https://search.google.com/test/rich-results)
