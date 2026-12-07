import {collection, productCard, escapeHtml as esc} from "../collection.js";
import {icon} from "../icons.js";

export function shopCatalog({asset, context, r, query, lang, items, A, T, L, t, money, missing, cats}) {
  function productRow(p) {
    return {name:p.name,href:L("product",p.id),image:asset(p.image),kind:p.kind[lang],
      category:t(p.category),material:p.material[lang],price:money(p.price)};
  }
  const card = p => productCard(productRow(p));
  function productSet() {
    if (context.state.listing) return items;
    let list = items.slice();
    const cat = r.name === "category" ? r.params.id : query.category;
    if (cat && cats.includes(cat)) list = list.filter(p => p.category === cat);
    if (query.q) {
      const q = query.q.trim().toLocaleLowerCase(lang);
      list = list.filter(p => [p.name, p.kind[lang], p.material[lang], t(p.category)].some(v => v.toLocaleLowerCase(lang).includes(q)));
    }
    if (query.sort === "low") list.sort((a, b) => a.price - b.price);
    if (query.sort === "high") list.sort((a, b) => b.price - a.price);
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
      return '<a href="' + esc(u.pathname + u.search + (home ? "#collection" : "")) + '" class="chip ' + ((active || "") === (k || "") ? "selected" : "") + '">' + esc(t(k || "all")) + '</a>';
    };
    const table=query.view==="table";
    const viewLink=(mode,label,symbol)=>{const u=new URLSearchParams(query);u.set("view",mode);return '<a class="chip '+((table?"table":"cards")===mode?"selected":"")+'" href="'+esc(L(r.name,r.params?.id)+"?"+u.toString()+(home?"#collection":""))+'">'+icon(symbol)+esc(t(label))+'</a>';};
    const switcher='<div class="kit-actions view-choice">'+viewLink("cards","cards","grid")+viewLink("table","tableView","tableView")+'</div>';
    const columns = ["name","category","material","price"].map(key=>[key,t(key)]);
    const result = collection(list.map(productRow),table?"table":"cards",columns);
    const count=context.state.listing?.total ?? list.length;
    const heading = home ? t("curated") : r.name === "category" ? t(r.params.id) : t(r.name);
    return '<section class="collection wrap" id="collection"><div class="section-title"><' + (home ? "h2" : "h1") + '>' + esc(heading) + '</' + (home ? "h2" : "h1") + '><span class="count">' + t(count === 1 ? "oneObject" : "objects", {
      n: count
    }) + '</span></div>' + searchForm() + '<div class="filter-row"><div class="chips">' + ["", ...cats].map(chip).join("") + '</div><label class="sort">' + icon("sliders") + '<span>' + t("sort") + '</span><select aria-label="' + t("sort") + '" data-sort>' + ["featured", "low", "high", "nameSort"].map(k => '<option ' + (query.sort === k ? "selected" : "") + ' value="' + k + '">' + esc(t(k)) + '</option>').join("") + '</select></label>'+switcher+'</div>'+result + pages(home) + (!list.length ? '<div class="empty"><p>' + t("noResults") + '</p>' + T("catalog", "btn") + '</div>' : "") + '</section>';
  }
  function hero() {
    return '<section class="hero wrap">' + context.views[lang].hero + '<div class="hero-photo">' + (context.views[lang].heroImage ||
      '<img fetchpriority="high" src="' + esc(asset("/img/hero.webp")) + '" alt="' + esc(t("heroPhotoAlt")) + '">') + (items.some(p => p.id === "arc") ? A("product", '<span class="dot"></span> Arc <span class="photo-sep">/</span> ' + esc(items.find(p => p.id === "arc").kind[lang]), "photo-tag", "arc") : "") + '</div></section>';
  }
  function searchForm() {
    return '<form data-form="search" class="search-form">' + icon("search") + '<input name="q" aria-label="' + t("search") + '" value="' + esc(query.q || "") + '" placeholder="' + t("searchPrompt") + '"><button class="btn">' + t("searchGo") + '</button></form>';
  }
  function productPage() {
    const p = items.find(p => p.id === r.params.id);
    if (!p) return missing();
    return '<div class="wrap page"><div class="crumb">' + T("catalog") + ' / ' + A("category", esc(t(p.category)), "", p.category) + '</div><div class="detail-grid"><img class="detail-picture" src="' + esc(asset(p.image)) + '" alt="' + esc(p.name) + '"><div class="detail-copy"><div class="eyebrow">' + esc(p.kind[lang]) + '</div><h1>' + esc(p.name) + '</h1><div class="detail-price" data-bind="product.price" data-watch="' + esc(p.id) + '">' + money(p.price) + '</div><p>' + esc(p.description[lang]) + '</p><form data-form="add" data-id="' + esc(p.id) + '" class="add-row"><label>' + t("qty") + ' <input type="number" min="1" max="99" name="qty" value="1" required></label><button class="btn primary" data-rgl-element="product.add">' + icon("bag") + t("add") + '</button></form><dl class="spec"><dt>' + t("material") + '</dt><dd>' + esc(p.material[lang]) + '</dd><dt>' + t("size") + '</dt><dd>' + esc(p.size) + '</dd></dl></div></div><h2 class="related-title">' + t("more") + '</h2><div class="product-grid">' + items.filter(x => x.id !== p.id).slice(0, 3).map(card).join("") + '</div></div>';
  }
  function categoryPage() {
    return '<section class="page wrap"><h1>' + t("categories") + '</h1><div class="cat-grid">' + cats.map(c => {
      const group = items.filter(p => p.category === c);
      const stats=context.state.categoryStats?.[c], count=stats?.count ?? group.length, image=stats?.image ?? group[0]?.image;
      return A("category", (image ? '<img src="' + esc(asset(image)) + '" alt="">' : icon(c)) + '<div><h2>' + esc(t(c)) + '</h2><span>' + t(count === 1 ? "oneObject" : "objects", {
        n: count
      }) + '</span></div>', "category-card", c);
    }).join("") + '</div></section>';
  }
  return {catalog, hero, searchForm, productPage, categoryPage};
}
