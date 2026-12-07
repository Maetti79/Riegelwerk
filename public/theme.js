// Run from the document head so both server-rendered and hydrated pages use the same palette.
(() => {
  const key = "webassembler-theme";
  const media = matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    let saved;
    try { saved = localStorage.getItem(key); } catch {}
    document.documentElement.dataset.theme = ["light","dark"].includes(saved) ? saved : media.matches ? "dark" : "light";
  }
  apply();
  media.addEventListener("change", apply);
  addEventListener("storage", event => { if (!event.key || event.key === key) apply(); });
})();
