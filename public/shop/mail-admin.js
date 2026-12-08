import {escapeHtml as esc} from "../collection.js";

// Back office for transactional email: templates with placeholders and a
// live preview, the invoice text per language, and the outbox. Loaded only
// when one of these panels is opened.
const languages = ["de", "en", "fr", "it", "es"];
const languageNames = {de:"Deutsch", en:"English", fr:"Français", it:"Italiano", es:"Español"};

function languageSelect(name, value, text) {
  return `<label class="field"><span>${esc(text("language"))}</span><select name="${name}">${languages.map(code =>
    `<option value="${code}" ${code === value ? "selected" : ""}>${languageNames[code]}</option>`).join("")}</select></label>`;
}

async function mountTemplates(section, {call, text, notify, failure, lang, signal}) {
  const model = await call("mail.templates", {});
  let type = model.types[0].type, language = lang;
  const custom = () => model.types.find(t => t.type === type);
  const current = () => custom().custom?.[language] || custom().defaults[language];
  section.innerHTML = `<h2>${esc(text("mailTemplates"))}</h2>
    ${model.smtp ? "" : `<p class="rgl-inline-note">${esc(text("mailNoSmtp"))}</p>`}
    <form class="stack" data-mail-template>
      <div class="fields-two"><label class="field"><span>${esc(text("mailKind"))}</span><select name="type">${model.types.map(t =>
        `<option value="${esc(t.type)}">${esc(text("mailType_" + t.type))}</option>`).join("")}</select></label>
      ${languageSelect("lang", language, text)}</div>
      <label class="field"><span>${esc(text("mailSubject"))}</span><input name="subject" maxlength="200" required></label>
      <label class="field"><span>${esc(text("mailBody"))}</span><textarea name="body" rows="10" maxlength="8000" required></textarea></label>
      <p class="small"><span class="muted">${esc(text("mailPlaceholders"))}:</span> <span data-placeholders></span></p>
      <div class="actions"><button class="btn primary">${esc(text("save"))}</button>
        <button type="button" class="btn" data-mail-preview>${esc(text("mailPreview"))}</button>
        <button type="button" class="text-btn" data-mail-default>${esc(text("mailDefault"))}</button></div>
      <div data-mail-output hidden><h3 data-preview-subject></h3><pre class="rgl-mail-preview" data-preview-body></pre></div>
    </form>`;
  const form = section.querySelector("form");
  let lastField = form.elements.body;
  function fill() {
    form.elements.type.value = type;
    form.elements.lang.value = language;
    form.elements.subject.value = current().subject;
    form.elements.body.value = current().body;
    section.querySelector("[data-placeholders]").innerHTML = custom().placeholders.map(p =>
      `<button type="button" class="text-btn" data-placeholder="${esc(p)}">{{${esc(p)}}}</button>`).join(" ");
    section.querySelector("[data-mail-output]").hidden = true;
  }
  async function preview() {
    const out = await call("mail.preview", {type, lang:language, subject:form.elements.subject.value, body:form.elements.body.value});
    section.querySelector("[data-preview-subject]").textContent = out.subject;
    section.querySelector("[data-preview-body]").textContent = out.body;
    section.querySelector("[data-mail-output]").hidden = false;
  }
  fill();
  form.addEventListener("focusin", e => { if (e.target.name === "subject" || e.target.name === "body") lastField = e.target; }, {signal});
  form.addEventListener("change", e => {
    if (e.target.name === "type") type = e.target.value;
    if (e.target.name === "lang") language = e.target.value;
    if (e.target.name === "type" || e.target.name === "lang") fill();
  }, {signal});
  form.addEventListener("submit", async e => {
    e.preventDefault();
    try {
      const value = {subject:form.elements.subject.value, body:form.elements.body.value};
      await call("mail.template.save", {type, lang:language, ...value});
      custom().custom = {...(custom().custom || {}), [language]: value};
      notify(text("saved"));
    } catch (error) { failure(error); }
  }, {signal});
  form.addEventListener("click", async e => {
    const button = e.target.closest("button");
    if (!button) return;
    try {
      if (button.dataset.placeholder) {
        const slot = "{{" + button.dataset.placeholder + "}}";
        const field = lastField;
        const at = field.selectionStart ?? field.value.length;
        field.value = field.value.slice(0, at) + slot + field.value.slice(field.selectionEnd ?? at);
        field.focus();
        field.setSelectionRange(at + slot.length, at + slot.length);
      } else if (button.hasAttribute("data-mail-preview")) await preview();
      else if (button.hasAttribute("data-mail-default")) {
        await call("mail.template.save", {type, lang:language, subject:"", body:""});
        if (custom().custom) delete custom().custom[language];
        fill();
        notify(text("saved"));
      }
    } catch (error) { failure(error); }
  }, {signal});
}

async function mountInvoice(section, {call, text, notify, failure, lang, signal}) {
  const model = await call("mail.templates", {});
  const layouts = model.invoice || {};
  let language = lang;
  section.innerHTML = `<h2>${esc(text("invoiceTemplate"))}</h2><form class="stack" data-invoice-template>
    ${languageSelect("lang", language, text)}
    <label class="field"><span>${esc(text("invoiceTitle"))}</span><input name="title" maxlength="80"></label>
    <label class="field"><span>${esc(text("invoiceIntro"))}</span><textarea name="intro" rows="3" maxlength="1000"></textarea></label>
    <label class="field"><span>${esc(text("invoiceFooter"))}</span><textarea name="footer" rows="4" maxlength="2000"></textarea></label>
    <div class="actions"><button class="btn primary">${esc(text("save"))}</button>
      <button type="button" class="btn" data-invoice-preview>${esc(text("invoicePreview"))}</button></div>
    <p data-invoice-link hidden></p></form>`;
  const form = section.querySelector("form");
  const values = () => ({lang:language, title:form.elements.title.value, intro:form.elements.intro.value, footer:form.elements.footer.value});
  function fill() {
    for (const key of ["title","intro","footer"]) form.elements[key].value = layouts[language]?.[key] || "";
  }
  fill();
  form.addEventListener("change", e => { if (e.target.name === "lang") { language = e.target.value; fill(); } }, {signal});
  form.addEventListener("submit", async e => {
    e.preventDefault();
    try {
      await call("invoice.template.save", values());
      layouts[language] = values();
      notify(text("saved"));
    } catch (error) { failure(error); }
  }, {signal});
  form.addEventListener("click", async e => {
    if (!e.target.closest("[data-invoice-preview]")) return;
    try {
      const out = await call("invoice.preview", values());
      const bytes = Uint8Array.from(atob(out.pdf), c => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], {type:"application/pdf"}));
      const holder = section.querySelector("[data-invoice-link]");
      holder.innerHTML = `<a class="btn" href="${url}" download="invoice-preview.pdf" target="_blank" rel="noopener">${esc(text("invoicePreview"))} (PDF)</a>`;
      holder.hidden = false;
      setTimeout(() => URL.revokeObjectURL(url), 600000);
    } catch (error) { failure(error); }
  }, {signal});
}

async function mountOutbox(section, {call, text, notify, failure, lang, signal}) {
  const when = v => new Intl.DateTimeFormat(lang,{dateStyle:"medium",timeStyle:"short"}).format(new Date(v * 1000));
  section.innerHTML = `<h2>${esc(text("mailOutbox"))}</h2><label class="field"><span>${esc(text("status"))}</span>
    <select data-outbox-state>${["all","queued","sent","failed","held"].map(s =>
      `<option value="${s}">${esc(s === "all" ? text("dashAllStatus") : text("mailState_" + s))}</option>`).join("")}</select></label>
    <div data-outbox-list aria-live="polite"></div>`;
  const list = section.querySelector("[data-outbox-list]");
  async function load() {
    list.setAttribute("aria-busy","true");
    try {
      const rows = await call("mail.outbox", {state:section.querySelector("[data-outbox-state]").value});
      list.innerHTML = rows.length ? `<ul class="admin-list">${rows.map(m => `<li class="admin-row"><div class="grow">
        <b>${esc(m.subject)}</b><small>${esc(text("mailType_" + m.type))} · ${esc(m.to)} · ${esc(when(m.created))}</small></div>
        <span class="rgl-dash-badge">${esc(text("mailState_" + m.state))}${m.attempts > 1 ? " · " + m.attempts : ""}</span>
        ${["failed","held"].includes(m.state) && !["account.verify","password.reset"].includes(m.type) ?
          `<button type="button" class="btn" data-mail-retry="${esc(m.id)}">${esc(text("mailRetry"))}</button>` : ""}</li>`).join("")}</ul>` :
        `<p>${esc(text("mailEmpty"))}</p>`;
    } catch (error) { failure(error); }
    finally { list.removeAttribute("aria-busy"); }
  }
  section.addEventListener("change", e => { if (e.target.matches("[data-outbox-state]")) void load(); }, {signal});
  section.addEventListener("click", async e => {
    const id = e.target.closest("[data-mail-retry]")?.dataset.mailRetry;
    if (!id) return;
    try { await call("mail.retry", {id}); notify(text("saved")); await load(); } catch (error) { failure(error); }
  }, {signal});
  await load();
}

export async function mountPanel(section, kind, context) {
  if (kind === "emails") return mountTemplates(section, context);
  if (kind === "invoiceTemplate") return mountInvoice(section, context);
  if (kind === "outbox") return mountOutbox(section, context);
}
