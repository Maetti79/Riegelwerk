import {withBusy} from "./webassembler.js";

export function patternExamples(lang) {
  const de = lang === "de";
  const l = (a,b) => de ? a : b;
  const badge = (kind,label) => `<span class="wa-badge wa-badge--${kind}">${label}</span>`;
  const button = (variant, label, attrs="") => `<button type="button" class="wa-btn wa-btn--${variant}" ${attrs}>${label}</button>`;
  const tab = (id,label,on=false) => `<button type="button" role="tab" id="kit-tab-${id}" aria-controls="kit-pane-${id}" aria-selected="${on}" tabindex="${on?0:-1}">${label}</button>`;
  const dialog = (id,title,body,foot,variant="") => `<dialog data-wa-dialog id="kit-${id}" class="wa-modal ${variant}" aria-labelledby="kit-title-${id}"><header class="wa-modal__head"><h3 id="kit-title-${id}">${title}</h3><button data-wa-close aria-label="${l("Schließen","Close")}" class="wa-modal__close">×</button></header>${body}<footer class="wa-modal__foot">${button("cancel",l("Abbrechen","Cancel"),"data-wa-close autofocus")}${foot}</footer></dialog>`;
  return `<div class="wa-stack" data-patterns>
    <div class="wa-tabs" data-wa-tabs role="tablist" aria-label="${l("Komponentenbeispiele","Component examples")}">${tab("workspace",l("Arbeitsbereich","Workspace"),true)}${tab("statuses",l("Status & Hinweise","Status & notices"))}${tab("buttons",l("Aktionen","Actions"))}</div>
    <section class="wa-stack" id="kit-pane-workspace" role="tabpanel" aria-labelledby="kit-tab-workspace">
      <div class="wa-grid wa-grid-2">
        <div class="wa-card wa-kpi"><span class="wa-t-eyebrow">${l("Freigaben offen","Pending approvals")}</span><strong class="wa-kpi__value" data-pending>1</strong>${badge("human",l("Mensch","Human"))}</div>
        <div class="wa-card wa-card--accent wa-kpi"><span class="wa-t-eyebrow">${l("Automatisierte Prüfungen","Automated checks")}</span><strong class="wa-kpi__value">3</strong>${badge("machine",l("KI-Agent","AI agent"))}</div>
      </div>
      <section class="wa-panel wa-loading-local" data-wa-region><header class="wa-panel__head"><h3>${l("Katalogfreigabe","Catalog approval")}</h3><div class="wa-menu" data-wa-menu>
      <button class="wa-btn wa-btn--outline" aria-haspopup="menu" aria-expanded="false">${l("Aktionen","Actions")} ▾</button>
      <div class="wa-menu__list" role="menu" aria-label="${l("Katalogaktionen","Catalog actions")}">
      <button role="menuitem" class="wa-menu__item" data-wa-copy="kit-ref">${l("Referenz kopieren","Copy reference")}</button>
      <button role="menuitem" class="wa-menu__item" data-wa-open="kit-edit" data-requires-item>${l("Bearbeiten","Edit")}</button>
      <span class="wa-menu__sep" role="separator"></span><button role="menuitem" class="wa-menu__item wa-menu__item--danger" data-wa-open="kit-delete" data-requires-item>${l("Entfernen","Remove")}</button></div></div></header>
      <div class="wa-panel__body wa-stack" data-wa-content><div class="wa-row"><code id="kit-ref">CAT-0142</code><span data-item-status></span></div>
      <strong data-item-title></strong><div class="wa-row" data-item-actions>${button("confirm",l("Freigeben","Approve"),'data-wa-open="kit-approve" data-approve-trigger')}${button("secondary",l("Aktualisieren","Refresh"),"data-refresh")}</div>
      <div class="wa-empty" data-empty hidden><h3>${l("Keine Anfrage","No request")}</h3><p>${l("Lege die Beispielanfrage erneut an.","Restore the example to continue.")}</p>${button("outline",l("Beispiel anlegen","Restore example"),"data-restore")}</div></div>
      <div class="wa-loading-overlay wa-is-open" data-wa-overlay role="status" hidden><div class="wa-loading-overlay__box"><span class="wa-spinner wa-spinner--lg"></span>${l("Wird geladen …","Loading…")}</div></div></section>
      <label class="wa-label" id="kit-range-label">${l("Zeitraum","Time range")}</label><div class="wa-row"><div class="wa-segmented" data-wa-segmented role="group" aria-labelledby="kit-range-label">${[7,30,90].map((n,i)=>`<button type="button" aria-pressed="${i===0}" value="${n}">${n} ${l("Tage","days")}</button>`).join("")}</div><output data-period></output></div>
    </section>
    <section class="wa-stack" id="kit-pane-statuses" role="tabpanel" aria-labelledby="kit-tab-statuses" hidden>
      <div class="wa-row">${[["plain",l("Entwurf","Draft")],["warn",l("Ausstehend","Pending")],["ok",l("Freigegeben","Approved")],["danger",l("Abgelehnt","Declined")],["brand","Demo"],["human",l("Mensch","Human")],["machine",l("KI-Agent","AI agent")]].map(([k,t])=>badge(k,t)).join("")}</div>
      ${[["info",l("Information","Information"),l("Dieses Beispiel verwendet lokale Daten.","This example uses local data.")],["ok",l("Erfolg","Success"),l("Die Prüfung ist abgeschlossen.","The check is complete.")],["warn",l("Freigabe ausstehend","Approval pending"),l("Eine Person muss die Anfrage prüfen.","A person needs to review the request.")],["danger",l("Änderung fehlgeschlagen","Change failed"),l("Prüfe die Eingabe und versuche es erneut.","Check your input and try again.")]].map(([k,t,b])=>`<div class="wa-notice wa-notice--${k}"><div><strong>${t}</strong>${b}</div></div>`).join("")}
      <div class="wa-card wa-card--muted wa-stack"><strong>${l("Ladeplatzhalter","Loading placeholders")}</strong><div class="wa-skeleton wa-skeleton-title"></div><div class="wa-skeleton wa-skeleton-line"></div></div>
    </section>
    <section class="wa-stack" id="kit-pane-buttons" role="tabpanel" aria-labelledby="kit-tab-buttons" hidden>
      <div class="wa-row">${button("primary",l("Bearbeiten","Edit"),'data-wa-open="kit-edit" data-requires-item')}${button("secondary",l("Erfolgsmeldung","Success toast"),"data-ok-toast")}${button("outline",l("Fehlermeldung","Error toast"),"data-error-toast")}${button("ghost",l("Kopieren","Copy"),'data-wa-copy="kit-ref"')}${button("danger-soft",l("Entfernen","Remove"),'data-wa-open="kit-delete" data-requires-item')}</div>
      <div class="wa-row"><a class="wa-link" href="#kit-controls">${l("Zu den Formularen","Go to forms")}</a><a class="wa-link wa-link--external" href="https://github.com/Maetti79/WebAssembler" rel="noopener" target="_blank">GitHub</a><button type="button" class="wa-btn wa-btn--icon wa-btn--outline wa-tooltip" aria-label="${l("Hilfe","Help")}" data-tip="${l("Referenz kopieren","Copy reference")}" data-wa-copy="kit-ref">⧉</button></div>
    </section>
    ${dialog("approve",l("Anfrage freigeben?","Approve request?"),`<p class="wa-modal__body" data-object-name></p>`,button("confirm",l("Bestätigen","Confirm"),"data-confirm"))}
    ${dialog("delete",l("Anfrage entfernen?","Remove request?"),`<p class="wa-modal__body" data-object-name></p>`,button("danger",l("Endgültig entfernen","Remove permanently"),"data-remove"),"wa-modal--danger")}
    ${dialog("edit",l("Anfrage bearbeiten","Edit request"),`<form id="kit-edit-form" class="wa-modal__body wa-field" novalidate><label class="wa-label" for="kit-item-name">Name</label><input id="kit-item-name" class="wa-input" required maxlength="70" aria-describedby="kit-item-error"><small id="kit-item-error" class="wa-error-text" hidden>${l("Bitte einen Namen eingeben.","Please enter a name.")}</small></form>`,`<button type="submit" form="kit-edit-form" class="wa-btn wa-btn--confirm">${l("Speichern","Save")}</button>`)}
  </div>`;
}

export function mountPatterns(container, notify, signal) {
  const root=container.querySelector("[data-patterns]");
  if (!root) return;
  const get=selector=>root.querySelector(selector);
  const de=container.dataset.lang==="de", l=(a,b)=>de?a:b;
  const original=l("Frühjahrskatalog","Spring catalog");
  let name=original, approved=false;
  function refresh() {
    get("[data-item-title]").textContent=name;
    get("[data-item-actions]").hidden=!name;
    get("[data-empty]").hidden=Boolean(name);
    get("[data-pending]").textContent=name && !approved ? "1" : "0";
    const badge=get("[data-item-status]");
    badge.className="wa-badge wa-badge--"+(approved?"ok":"warn");
    badge.textContent=approved?l("Freigegeben","Approved"):l("Ausstehend","Pending");
    badge.hidden=!name;
    get("[data-approve-trigger]").disabled=approved;
    for (const el of root.querySelectorAll("[data-requires-item]")) el.disabled=!name;
    for (const el of root.querySelectorAll("[data-object-name]")) el.textContent=name;
  }
  refresh();
  root.addEventListener("wa:select",e=>{get("[data-period]").textContent=l("Letzte ","Last ")+e.detail.value+l(" Tage"," days");},{signal});
  root.addEventListener("click",event=>{
    const b=event.target.closest("button"); if(!b) return;
    if(b.dataset.waOpen==="kit-edit"){
      get("#kit-item-name").value=name; get("#kit-item-name").removeAttribute("aria-invalid"); get("#kit-item-error").hidden=true;
    }
    if(b.hasAttribute("data-confirm") || b.hasAttribute("data-remove")){
      if(b.hasAttribute("data-remove")) name=""; else approved=true;
      b.closest("dialog").close();refresh();notify(l("Änderung gespeichert.","Change saved."));
    }
    if(b.hasAttribute("data-restore")){name=original;approved=false;refresh();get("[data-approve-trigger]").focus();}
    if(b.hasAttribute("data-refresh")) void withBusy(b.closest("[data-wa-region]"),b,()=>new Promise(resolve=>setTimeout(resolve,950)));
    if(b.hasAttribute("data-ok-toast"))notify(l("Änderungen gespeichert.","Changes saved."));
    if(b.hasAttribute("data-error-toast"))notify(l("Speichern fehlgeschlagen. Bitte erneut versuchen.","Could not save. Please try again."),true);
  },{signal});
  get("#kit-edit-form").addEventListener("submit",event=>{
    event.preventDefault();
    const input=get("#kit-item-name"), value=input.value.trim();
    input.setAttribute("aria-invalid",String(!value));get("#kit-item-error").hidden=Boolean(value);
    if(!value){input.focus();return;}
    name=value;refresh();get("#kit-edit").close();notify(l("Name gespeichert.","Name saved."));
  },{signal});
}
