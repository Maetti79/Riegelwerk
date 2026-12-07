// The first paint follows the OS unless the visitor has allowed a saved theme.
(() => {
  const key = "riegelwerk-theme";
  const media = matchMedia("(prefers-color-scheme: dark)");
  let temporary;
  function allowed() {
    try { return /(?:^|;\s*)rgl_preferences=v1\.allow(?:;|$)/.test(document.cookie); }
    catch { return false; }
  }
  function apply() {
    let saved = temporary;
    if (!saved && allowed()) {
      try { saved = localStorage.getItem(key); } catch {}
    }
    document.documentElement.dataset.theme = ["light","dark"].includes(saved) ? saved : media.matches ? "dark" : "light";
  }
  function save() {
    if (temporary && allowed()) {
      try { localStorage.setItem(key, temporary); } catch {}
    }
  }
  addEventListener("rgl:theme", event => { temporary = event.detail; save(); apply(); });
  addEventListener("rgl:preferences", event => { if (event.detail === "allow") save(); apply(); });
  addEventListener("storage", event => { if (!event.key || event.key === key) { temporary = undefined; apply(); } });
  media.addEventListener("change", apply);
  apply();
})();
