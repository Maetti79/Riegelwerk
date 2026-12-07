import {escapeHtml as esc} from "../collection.js";
import {icon} from "../icons.js";
import {themeButton} from "../webassembler.js";

export const sourceRepository = "https://github.com/Maetti79/WebAssembler";

export function shopLayout({asset, r, s, d, query, lang, url, A, T, L, t, bag}) {
  const ico = (name, label, act) => '<button type="button" class="icon-button" aria-label="' + esc(t(label)) + '" title="' + esc(t(label)) + '" data-act="' + act + '">' + icon(name) + '</button>';
  function wordmark() {
    const mark = d.logo
      ? '<img class="custom-logo" src="' + esc(d.logo) + '" alt="">'
      : '<img class="brand-mark" src="' + esc(asset("/ui/project-mark.svg")) + '" width="32" height="32" alt="">';
    const label = d.brand === "WebAssembler"
      ? '<span class="wordmark-full">WebAssembler</span><span class="wordmark-short" aria-hidden="true">WebA#</span>'
      : '<span>' + esc(d.brand) + '</span>';
    return '<span class="wordmark">' + mark + label + '</span>';
  }
  const linksNav = () => T("catalog") + T("categories");
  function switchLang() {
    const other = lang === "de" ? "en" : "de",
      dest = r.name === "missing" ? "/" + other : L(r.name, r.params?.id, other);
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v)).toString();
    return '<a class="lang" hreflang="' + other + '" aria-label="' + t("mobileLang") + '" href="' + esc(dest + (qs ? "?" + qs : "")) + '"><b>' + lang.toUpperCase() + '</b><span>/</span>' + other.toUpperCase() + '</a>';
  }
  function header() {
    if (r.header === "hidden") return "";
    return '<header class="site-header" data-mode="' + (r.header === "compact" ? "sticky" : esc(["normal", "fixed", "sticky"].includes(r.header) ? r.header : d.header)) + '"><div class="wrap header-inner">' + A("home", wordmark(), "brand") + '<nav class="head-links" aria-label="' + t("pageNav") + '">' + (r.header === "compact" ? T("catalog") : linksNav()) + '</nav><div class="head-tools">' + switchLang() + themeButton(lang) + '<span class="tool-divider"></span>' + ico("search", "search", "search") + '<a class="icon-button account-link" href="' + url("account") + '" aria-label="' + t("account") + '">' + icon("user") + '</a><a class="bag" href="' + url("cart") + '" aria-label="' + t("cart") + ' (' + bag + ')">' + icon("bag") + '<span data-bind="cart.count">' + bag + '</span></a><span class="mobile-menu">' + ico("menu", "menu", "menu") + '</span></div></div></header>';
  }
  function footer() {
    return '<footer class="footer" data-mode="' + esc(d.footer || "normal") + '"><div class="wrap footer-grid"><div>' + A("home", wordmark(), "brand") + '<p>' + t("footerLine") + '</p></div><div class="footer-links">' + T("catalog") + T("categories") + T("faq") + T("account") + T("developers") + T("components") + '<a href="' + sourceRepository + '">GitHub</a>'  + '<button type="button" class="footer-tour" data-inspect-toggle>' + t("inspector") + '</button><button type="button" class="footer-tour" data-shop-tour>' + (lang === "de" ? "Shop-Tour" : "Shop tour") + '</button></div><div class="footer-links">'  + T("imprint") + T("terms") + T("privacy") + (s.identity.admin ? T("admin") : "") + '</div></div></footer>';
  }
  const menu = () => '<nav class="drawer-menu">' + linksNav() + T("search") + T("account") + T("cart") + (s.identity.admin ? T("admin") + T("editor") : "") + switchLang() + '</nav>';
  return {wordmark, header, footer, menu};
}
