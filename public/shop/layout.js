import {escapeHtml as esc} from "../collection.js";
import {internalReturn} from "./commerce.js";
import {languageNames} from "../../framework/i18n.mjs";
import {icon} from "../icons.js";
import {themeButton} from "../riegelwerk.js";

export const sourceRepository = "https://github.com/Maetti79/Riegelwerk";

export function shopLayout({asset, r, s, d, query, lang, url, A, T, L, t, bag, matchRoute}) {
  const ico = (name, label, act) => '<button type="button" class="icon-button" aria-label="' + esc(t(label)) + '" title="' + esc(t(label)) + '" data-act="' + act + '">' + icon(name) + '</button>';
  function wordmark() {
    const mark = d.logo
      ? '<img class="custom-logo" src="' + esc(d.logo) + '" alt="">'
      : '<img class="brand-mark" src="' + esc(asset("/ui/riegelwerk-mark.svg")) + '" width="32" height="32" alt="">';
    const label = d.brand === "Riegelwerk"
      ? '<span class="wordmark-full">Riegelwerk</span><span class="wordmark-short" aria-hidden="true">RGL</span>'
      : '<span>' + esc(d.brand) + '</span>';
    return '<span class="wordmark">' + mark + label + '</span>';
  }
  const showManagement = s.identity.admin && r.name !== "account";
  const accountLinks = (s.identity.signed ? "" : T("login")) + T("account");
  const linksNav = () => T("catalog") + T("categories");
  function switchLang() {
    const currentQuery = new URLSearchParams(Object.entries(query).filter(([, value]) => value));
    const returnRoute = ["login","register"].includes(r.name) && query.next?.startsWith("/")
      ? internalReturn(query.next, matchRoute, lang) : "account";
    const options = Object.entries(languageNames).map(([code, name]) => {
      const dest = r.name === "missing" ? "/" + code : L(r.name, r.params?.id, code);
      const params = new URLSearchParams(currentQuery);
      if (returnRoute !== "account") params.set("next",L(returnRoute,null,code));
      const qs = params.toString();
      return '<a lang="' + code + '" hreflang="' + code + '" href="' + esc(dest + (qs ? "?" + qs : "")) + '"' +
        (code === lang ? ' aria-current="true"' : "") + '>' + esc(name) + '</a>';
    });
    return '<details class="locale-menu"><summary class="lang" aria-label="' + esc(t("language") + " · " + languageNames[lang]) +
      '"><b>' + lang.toUpperCase() + '</b><span aria-hidden="true">⌄</span></summary><nav aria-label="' +
      esc(t("language")) + '">' + options.join("") + '</nav></details>';
  }
  function header() {
    if (r.header === "hidden") return "";
    const account = s.identity.signed
      ? '<a class="icon-button account-link" href="' + url("account") + '" aria-label="' + esc(t("account")) + '">' + icon("user") + '</a>'
      : T("login", "btn header-login");
    return '<header class="site-header" data-mode="' + (r.header === "compact" ? "sticky" : esc(["normal", "fixed", "sticky"].includes(r.header) ? r.header : d.header)) + '"><div class="wrap header-inner">' + A("home", wordmark(), "brand") + '<nav class="head-links" aria-label="' + t("pageNav") + '">' + (r.header === "compact" ? T("catalog") : linksNav()) + '</nav><div class="head-tools">' + switchLang() + themeButton(lang) + '<span class="tool-divider"></span>' + ico("search", "search", "search") + account + '<a class="bag" href="' + url("cart") + '" aria-label="' + t("cart") + ' (' + bag + ')">' + icon("bag") + '<span data-bind="cart.count">' + bag + '</span></a><span class="mobile-menu">' + ico("menu", "menu", "menu") + '</span></div></div></header>';
  }
  // Published pages the merchant chose to link in the footer.
  function customPages() {
    const pick = value => value?.[lang] || value?.en || value?.de || Object.values(value || {})[0] || "";
    return (s.commerce?.pages || []).filter(p => p.footer).map(p =>
      '<a href="' + esc(L("page", p.id)) + '">' + esc(pick(p.title)) + '</a>').join("");
  }
  function footer() {
    return '<footer class="footer" data-mode="' + esc(d.footer || "normal") + '"><div class="wrap footer-grid"><div>' + A("home", wordmark(), "brand") + '<p>' + t("footerLine") + '</p></div><div class="footer-links">' + T("catalog") + T("categories") + T("faq") + T("account") + T("contact") + T("developers") + '<button type="button" class="footer-tour" data-shop-tour>' + esc(t("shopTour")) + '</button></div><div class="footer-links">'  + customPages() + T("imprint") + T("terms") + T("privacy") + '<a data-cookie-link href="' + url("cookies") + '">' + esc(t("cookies")) + '</a>' + (showManagement ? T("admin") : "") + '</div></div></footer>';
  }
  const menu = () => '<nav class="drawer-menu">' + linksNav() + T("search") + accountLinks + T("cart") + (showManagement ? T("admin") + T("editor") : "") + switchLang() + '</nav>';
  return {wordmark, header, footer, menu};
}
