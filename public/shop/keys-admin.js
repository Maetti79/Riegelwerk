import {escapeHtml as esc} from "../collection.js";

// Operator API keys for AI agents and scripts. The secret is shown once after
// creation; the list shows name, scopes, expiry, last use and call count.
const scopes = ["shop:read", "catalog:write", "orders:write", "payments:write", "settings:write"];

export async function mountPanel(section, kind, {call, text, notify, failure, lang, signal}) {
  const when = v => v ? new Intl.DateTimeFormat(lang, {dateStyle: "medium", timeStyle: "short"}).format(new Date(v * 1000)) : text("apiKeyNever");
  section.innerHTML = `<h2>${esc(text("apiKeys"))}</h2><p class="muted small">${esc(text("apiKeyIntro"))}</p>
    <form class="stack" data-key-create>
      <div class="fields-two"><label class="field"><span>${esc(text("apiKeyName"))}</span><input name="name" required maxlength="60" placeholder="Claude Agent"></label>
      <label class="field"><span>${esc(text("apiKeyDays"))}</span><input name="days" type="number" min="1" max="365" value="90" required></label></div>
      <fieldset class="stack"><legend>${esc(text("apiKeyScopes"))}</legend>${scopes.map(scope => `<label class="checkbox">
        <input type="checkbox" name="scope" value="${scope}" ${scope === "shop:read" ? "checked" : ""}>
        <span><code>${scope}</code> · ${esc(text("scope_" + scope))}</span></label>`).join("")}</fieldset>
      <div class="actions"><button class="btn primary">${esc(text("apiKeyCreate"))}</button></div>
    </form>
    <div class="rgl-inline-note" data-key-secret hidden></div>
    <div data-key-list aria-live="polite"></div>`;
  const list = section.querySelector("[data-key-list]");
  async function load() {
    list.setAttribute("aria-busy", "true");
    try {
      const keys = await call("apikey.list", {});
      list.innerHTML = keys.length ? `<ul class="admin-list">${keys.map(k => `<li class="admin-row"><div class="grow">
        <b>${esc(k.name)}</b> <code>rgl_${esc(k.id)}_…</code>
        <small>${k.scopes.map(s => `<code>${esc(s)}</code>`).join(" ")} · ${esc(text("apiKeyExpires"))} ${esc(when(k.expires))} ·
        ${esc(text("apiKeyLastUsed"))} ${esc(when(k.lastUsed))} · ${esc(text("apiKeyCalls"))} ${k.calls}</small></div>
        ${k.revoked ? `<span class="rgl-dash-badge">${esc(text("apiKeyRevoked"))}</span>` :
          `<button type="button" class="btn" data-key-revoke="${esc(k.id)}">${esc(text("apiKeyRevoke"))}</button>`}</li>`).join("")}</ul>` :
        `<p>${esc(text("apiKeyNone"))}</p>`;
    } catch (error) { failure(error); }
    finally { list.removeAttribute("aria-busy"); }
  }
  section.addEventListener("submit", async event => {
    const form = event.target.closest("[data-key-create]");
    if (!form) return;
    event.preventDefault();
    const chosen = [...form.querySelectorAll('[name="scope"]:checked')].map(box => box.value);
    if (!chosen.length) { form.querySelector('[name="scope"]').setCustomValidity(text("apiKeyScopes")); form.reportValidity(); return; }
    form.querySelector('[name="scope"]').setCustomValidity("");
    try {
      const created = await call("apikey.create", {name: form.elements.name.value.trim(), scopes: chosen, days: Number(form.elements.days.value)});
      const box = section.querySelector("[data-key-secret]");
      box.innerHTML = `<p><b>${esc(text("apiKeyCreated"))}</b></p><p><code class="rgl-key-secret">${esc(created.token)}</code></p>
        <div class="actions"><button type="button" class="btn" data-key-copy>${esc(text("apiKeyCopy"))}</button>
        <button type="button" class="text-btn" data-key-hide>${esc(text("close"))}</button></div>`;
      box.hidden = false;
      form.reset();
      await load();
    } catch (error) { failure(error); }
  }, {signal});
  section.addEventListener("click", async event => {
    const button = event.target.closest("button");
    if (!button) return;
    try {
      if (button.dataset.keyRevoke) {
        await call("apikey.revoke", {id: button.dataset.keyRevoke});
        notify(text("apiKeyRevoked"));
        await load();
      } else if (button.hasAttribute("data-key-copy")) {
        await navigator.clipboard.writeText(section.querySelector(".rgl-key-secret").textContent);
        notify(text("apiKeyCopied"));
      } else if (button.hasAttribute("data-key-hide")) {
        const box = section.querySelector("[data-key-secret]");
        box.replaceChildren();
        box.hidden = true;
      }
    } catch (error) { failure(error); }
  }, {signal});
  await load();
}
