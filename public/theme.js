// Run from the document head so both server-rendered and hydrated pages use the same palette.
(() => {
  const key = "riegelwerk-theme";
  const media = matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    let saved;
    try {
      saved = localStorage.getItem(key);
      if (!saved) {
        const previous = localStorage.getItem("webassembler-theme");
        if (previous === "dark" || previous === "light") {
          localStorage.setItem(key, previous);
          localStorage.removeItem("webassembler-theme");
          saved = previous;
        }
      }
    } catch {}
    document.documentElement.dataset.theme = ["light","dark"].includes(saved) ? saved : media.matches ? "dark" : "light";
  }
  apply();
  media.addEventListener("change", apply);
  addEventListener("storage", event => { if (!event.key || event.key === key) apply(); });
})();
