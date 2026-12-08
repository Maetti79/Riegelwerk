import {collection, productCard, escapeHtml as esc} from "../collection.js";
import {icon} from "../icons.js";
import {checkoutMode, commerceText, currencySelect, productPrice, stockNote} from "./commerce.js";

export function shopCatalog({asset, context, r, query, lang, items, A, T, L, t, money, missing, cats, categoryLabel, currency, priceLink}) {
  const l = value => value?.[lang] || value?.en || value?.de || "";
  const displayPrice = p => {
    const cents = productPrice(p,currency);
    return cents === null ? commerceText(lang,"noPrice") : money(cents);
  };
  function productRow(p) {
    const notes = [l(p.kind), p.type === "digital" ? commerceText(lang,"digitalItem") : "", stockNote(p,lang)].filter(Boolean);
    return {name:p.name,href:priceLink("product",p.id),image:asset(p.image),kind:notes.join(" · "),
      category:categoryLabel(p.category),material:l(p.material),price:displayPrice(p)};
  }
  const card = p => productCard(productRow(p));
  function productSet() {
    if (context.state.listing) return items;
    let list = items.slice();
    const cat = r.name === "category" ? r.params.id : query.category;
    if (cat && cats.includes(cat)) list = list.filter(p => p.category === cat);
    if (query.q) {
      const q = query.q.trim().toLocaleLowerCase(lang);
      list = list.filter(p => [p.name, l(p.kind), l(p.material), categoryLabel(p.category)].some(v => v.toLocaleLowerCase(lang).includes(q)));
    }
    if (["low","high"].includes(query.sort)) list.sort((a,b) => {
      const left = productPrice(a,currency), right = productPrice(b,currency);
      if (left === null || right === null) return Number(left === null)-Number(right === null);
      return query.sort === "low" ? left-right : right-left;
    });
    if (query.sort === "nameSort") list.sort((a, b) => a.name.localeCompare(b.name, lang));
    return list;
  }
  function pages(home) {
    const listing=context.state.listing;
    if (!listing || listing.pages <= 1) return "";
    const link=(route,page,text)=>{
      const params=new URLSearchParams(query);
      if (page>1) params.set("page",page); else params.delete("page");
      const search=params.toString();
      const url=L(route,route==="category" ? r.params.id : undefined)+(search ? "?"+search : "")+"#collection";
      return '<a class="btn" href="'+esc(url)+'">'+esc(text)+'</a>';
    };
    if (home) return '<div class="kit-actions catalog-pager">'+link("catalog",1,t("showCollection"))+'</div>';
    return '<nav class="kit-actions catalog-pager" aria-label="'+esc(t("catalogPages"))+'">'+
      (listing.page>1 ? link(r.name,listing.page-1,t("previous")) : "")+
      '<span>'+esc(t("pageOf",{page:listing.page,pages:listing.pages}))+'</span>'+
      (listing.page<listing.pages ? link(r.name,listing.page+1,t("nextPage")) : "")+'</nav>';
  }
  function catalog(home = false) {
    const list = productSet(),
      active = r.name === "category" ? r.params.id : query.category;
    const chip = k => {
      const u = new URL(L(r.name === "home" ? "home" : r.name === "search" ? "search" : "catalog"), "https://shop.local");
      if (k) u.searchParams.set("category", k);
      if (query.view==="table")u.searchParams.set("view","table");
      if (query.sort) u.searchParams.set("sort", query.sort);
      if (query.q) u.searchParams.set("q", query.q);
      if (!context.native && currency === "USD") u.searchParams.set("currency", currency);
      return '<a href="' + esc(u.pathname + u.search + (home ? "#collection" : "")) + '" class="chip ' + ((active || "") === (k || "") ? "selected" : "") + '">' + esc(k ? categoryLabel(k) : t("all")) + '</a>';
    };
    const table=query.view==="table";
    const viewLink=(mode,label,symbol)=>{const u=new URLSearchParams(query);u.set("view",mode);return '<a class="chip '+((table?"table":"cards")===mode?"selected":"")+'" href="'+esc(L(r.name,r.params?.id)+"?"+u.toString()+(home?"#collection":""))+'">'+icon(symbol)+esc(t(label))+'</a>';};
    const switcher='<div class="kit-actions view-choice">'+viewLink("cards","cards","grid")+viewLink("table","tableView","tableView")+'</div>';
    const columns = ["name","category","material","price"].map(key=>[key,t(key)]);
    const result = collection(list.map(productRow),table?"table":"cards",columns);
    const count=context.state.listing?.total ?? list.length;
    const heading = home ? t("curated") : r.name === "category" ? categoryLabel(r.params.id) : t(r.name);
    const about = r.name === "category" && !home ? l(context.state.commerce?.categories?.find(c => c.id === r.params.id)?.descriptions) : "";
    return '<section class="collection wrap" id="collection"><div class="section-title"><' + (home ? "h2" : "h1") + '>' + esc(heading) + '</' + (home ? "h2" : "h1") + '><span class="count">' + t(count === 1 ? "oneObject" : "objects", {
      n: count
    }) + '</span></div>' + (about ? '<p class="category-intro">' + esc(about) + '</p>' : '') + '<div class="catalog-tools">'  + searchForm() + currencySelect(lang,currency,context.state.commerce?.currencies) + '</div>' + '<div class="filter-row"><div class="chips">' + ["", ...cats].map(chip).join("") + '</div><label class="sort">' + icon("sliders") + '<span>' + t("sort") + '</span><select aria-label="' + t("sort") + '" data-sort>' + ["featured", "low", "high", "nameSort"].map(k => '<option ' + (query.sort === k ? "selected" : "") + ' value="' + k + '">' + esc(t(k)) + '</option>').join("") + '</select></label>'+switcher+'</div>'+result + pages(home) + (!list.length ? '<div class="empty"><p>' + t("noResults") + '</p>' + T("catalog", "btn") + '</div>' : "") + '</section>';
  }
  function hero() {
    const views = context.views[lang] || context.views.en || {};
    const preview = checkoutMode(context) === "preview" ? '<p class="wrap commerce-preview">' + esc(commerceText(lang,"preview")) + '</p>' : "";
    // Edited shop texts replace the prepared hero copy for this language.
    const edited = ["heroSmall","heroTitle","heroItalic","heroText"].some(key => context.state.commerce?.content?.[key]?.[lang]);
    const copy = edited ? '<div class="hero-copy"><div class="eyebrow"><span class="accent-rule"></span>' + esc(t("heroSmall")) + '</div><h1>' +
      esc(t("heroTitle")) + '<br><em>' + esc(t("heroItalic")) + '</em></h1><p>' + esc(t("heroText")) + '</p><a data-rgl-element="home.explore" href="#collection" class="button btn primary">' +
      esc(t("explore")) + '</a></div>' : views.hero;
    const photo = context.state.commerce?.content?.heroImage;
    return preview + '<section class="hero wrap">' + copy + '<div class="hero-photo">' + (photo ? '<img fetchpriority="high" src="' + esc(photo) + '" alt="' + esc(t("heroPhotoAlt")) + '">' : views.heroImage ||
      '<img fetchpriority="high" src="' + esc(asset("/img/hero.webp")) + '" alt="' + esc(t("heroPhotoAlt")) + '">') + (items.some(p => p.id === "arc") ? A("product", '<span class="dot"></span> Arc <span class="photo-sep">/</span> ' + esc(l(items.find(p => p.id === "arc").kind)), "photo-tag", "arc") : "") + '</div></section>';
  }
  function searchForm() {
    return '<form data-form="search" class="search-form">' + icon("search") + '<input name="q" aria-label="' + t("search") + '" value="' + esc(query.q || "") + '" placeholder="' + t("searchPrompt") + '"><button class="btn">' + t("searchGo") + '</button></form>';
  }
  function productPage() {
    const p = items.find(p => p.id === r.params.id);
    if (!p) return missing();
    const available = productPrice(p,currency) !== null && !(Number.isSafeInteger(p.stock) && p.stock <= 0);
    const related = items.filter(x => x.id !== p.id).slice(0, 3);
    const note = [p.type === "digital" ? commerceText(lang,"digitalItem") : "", stockNote(p,lang)].filter(Boolean).join(" · ");
    const watch = available ? ' data-bind="product.price" data-watch="' + esc(p.id) + '"' : "";
    return '<div class="wrap page"><div class="crumb">' + T("catalog") + ' / ' + A("category", esc(categoryLabel(p.category)), "", p.category) + '</div><div class="detail-grid"><img class="detail-picture" src="' + esc(asset(p.image)) + '" alt="' + esc(p.name) + '"><div class="detail-copy"><div class="eyebrow">' + esc(l(p.kind)) + '</div><h1>' + esc(p.name) + '</h1><div class="detail-price" ' + watch + '>' + esc(displayPrice(p)) + '</div>' + (note ? '<p class="stock-note" role="status">' + esc(note) + '</p>' : '') + currencySelect(lang,currency,context.state.commerce?.currencies) + '<p>' + esc(l(p.description)) + '</p><form data-form="add" data-id="' + esc(p.id) + '" class="add-row"><label>' + t("qty") + ' <input type="number" min="1" max="99" name="qty" value="1" required></label><button class="btn primary" data-rgl-element="product.add"' + (available ? "" : " disabled") + '>' + icon("bag") + t("add") + '</button></form><dl class="spec"><dt>' + t("material") + '</dt><dd>' + esc(l(p.material)) + '</dd><dt>' + t("size") + '</dt><dd>' + esc(p.size) + '</dd></dl></div></div>' + (related.length ? '<h2 class="related-title">' + t("more") + '</h2><div class="product-grid">' + related.map(card).join("") + '</div>' : '') + '</div>';
  }
  function categoryPage() {
    return '<section class="page wrap"><h1>' + t("categories") + '</h1><div class="cat-grid">' + cats.map(c => {
      const group = items.filter(p => p.category === c);
      const stats=context.state.categoryStats?.[c], count=stats?.count ?? group.length, image=stats?.image ?? group[0]?.image;
      return A("category", (image ? '<img src="' + esc(asset(image)) + '" alt="">' : icon(c)) + '<div><h2>' + esc(categoryLabel(c)) + '</h2><span>' + t(count === 1 ? "oneObject" : "objects", {
        n: count
      }) + '</span></div>', "category-card", c);
    }).join("") + '</div></section>';
  }
  return {catalog, hero, searchForm, productPage, categoryPage};
}
