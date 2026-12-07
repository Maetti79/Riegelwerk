import {withBusy} from "./riegelwerk.js";

export function patternExamples(lang) {
  const de = lang === "de";
  const l = (a,b) => de ? a : b;
  const badge = (kind,label) => `<span class="rgl-badge rgl-badge--${kind}">${label}</span>`;
  const button = (variant, label, attrs="") => `<button type="button" class="rgl-btn rgl-btn--${variant}" ${attrs}>${label}</button>`;
  const tab = (id,label,on=false) => `<button type="button" role="tab" id="kit-tab-${id}" aria-controls="kit-pane-${id}" aria-selected="${on}" tabindex="${on?0:-1}">${label}</button>`;
  const dialog = (id,title,body,foot,variant="") => `<dialog data-rgl-dialog id="kit-${id}" class="rgl-modal ${variant}" aria-labelledby="kit-title-${id}"><header class="rgl-modal__head"><h3 id="kit-title-${id}">${title}</h3><button data-rgl-close aria-label="${l("Schließen","Close")}" class="rgl-modal__close">×</button></header>${body}<footer class="rgl-modal__foot">${button("cancel",l("Abbrechen","Cancel"),"data-rgl-close autofocus")}${foot}</footer></dialog>`;
  return `<div class="rgl-stack" data-patterns>
    <div class="rgl-tabs" data-rgl-tabs role="tablist" aria-label="${l("Komponentenbeispiele","Component examples")}">${tab("workspace",l("Arbeitsbereich","Workspace"),true)}${tab("statuses",l("Status & Hinweise","Status & notices"))}${tab("buttons",l("Aktionen","Actions"))}</div>
    <section class="rgl-stack" id="kit-pane-workspace" role="tabpanel" aria-labelledby="kit-tab-workspace">
      <div class="rgl-grid rgl-grid-2">
        <div class="rgl-card rgl-kpi"><span class="rgl-t-eyebrow">${l("Freigaben offen","Pending approvals")}</span><strong class="rgl-kpi__value" data-pending>1</strong>${badge("human",l("Mensch","Human"))}</div>
        <div class="rgl-card rgl-card--accent rgl-kpi"><span class="rgl-t-eyebrow">${l("Automatisierte Prüfungen","Automated checks")}</span><strong class="rgl-kpi__value">3</strong>${badge("machine",l("KI-Agent","AI agent"))}</div>
      </div>
      <section class="rgl-panel rgl-loading-local" data-rgl-region><header class="rgl-panel__head"><h3>${l("Katalogfreigabe","Catalog approval")}</h3><div class="rgl-menu" data-rgl-menu>
      <button class="rgl-btn rgl-btn--outline" aria-haspopup="menu" aria-expanded="false">${l("Aktionen","Actions")} ▾</button>
      <div class="rgl-menu__list" role="menu" aria-label="${l("Katalogaktionen","Catalog actions")}">
      <button role="menuitem" class="rgl-menu__item" data-rgl-copy="kit-ref">${l("Referenz kopieren","Copy reference")}</button>
      <button role="menuitem" class="rgl-menu__item" data-rgl-open="kit-edit" data-requires-item>${l("Bearbeiten","Edit")}</button>
      <span class="rgl-menu__sep" role="separator"></span><button role="menuitem" class="rgl-menu__item rgl-menu__item--danger" data-rgl-open="kit-delete" data-requires-item>${l("Entfernen","Remove")}</button></div></div></header>
      <div class="rgl-panel__body rgl-stack" data-rgl-content><div class="rgl-row"><code id="kit-ref">CAT-0142</code><span data-item-status></span></div>
      <strong data-item-title></strong><div class="rgl-row" data-item-actions>${button("confirm",l("Freigeben","Approve"),'data-rgl-open="kit-approve" data-approve-trigger')}${button("secondary",l("Aktualisieren","Refresh"),"data-refresh")}</div>
      <div class="rgl-empty" data-empty hidden><h3>${l("Keine Anfrage","No request")}</h3><p>${l("Lege die Beispielanfrage erneut an.","Restore the example to continue.")}</p>${button("outline",l("Beispiel anlegen","Restore example"),"data-restore")}</div></div>
      <div class="rgl-loading-overlay rgl-is-open" data-rgl-overlay role="status" hidden><div class="rgl-loading-overlay__box"><span class="rgl-spinner rgl-spinner--lg"></span>${l("Wird geladen …","Loading…")}</div></div></section>
      <label class="rgl-label" id="kit-range-label">${l("Zeitraum","Time range")}</label><div class="rgl-row"><div class="rgl-segmented" data-rgl-segmented role="group" aria-labelledby="kit-range-label">${[7,30,90].map((n,i)=>`<button type="button" aria-pressed="${i===0}" value="${n}">${n} ${l("Tage","days")}</button>`).join("")}</div><output data-period></output></div>
    </section>
    <section class="rgl-stack" id="kit-pane-statuses" role="tabpanel" aria-labelledby="kit-tab-statuses" hidden>
      <div class="rgl-row">${[["plain",l("Entwurf","Draft")],["warn",l("Ausstehend","Pending")],["ok",l("Freigegeben","Approved")],["danger",l("Abgelehnt","Declined")],["brand","Demo"],["human",l("Mensch","Human")],["machine",l("KI-Agent","AI agent")]].map(([k,t])=>badge(k,t)).join("")}</div>
      ${[["info",l("Information","Information"),l("Dieses Beispiel verwendet lokale Daten.","This example uses local data.")],["ok",l("Erfolg","Success"),l("Die Prüfung ist abgeschlossen.","The check is complete.")],["warn",l("Freigabe ausstehend","Approval pending"),l("Eine Person muss die Anfrage prüfen.","A person needs to review the request.")],["danger",l("Änderung fehlgeschlagen","Change failed"),l("Prüfe die Eingabe und versuche es erneut.","Check your input and try again.")]].map(([k,t,b])=>`<div class="rgl-notice rgl-notice--${k}"><div><strong>${t}</strong>${b}</div></div>`).join("")}
      <div class="rgl-card rgl-card--muted rgl-stack"><strong>${l("Ladeplatzhalter","Loading placeholders")}</strong><div class="rgl-skeleton rgl-skeleton-title"></div><div class="rgl-skeleton rgl-skeleton-line"></div></div>
    </section>
    <section class="rgl-stack" id="kit-pane-buttons" role="tabpanel" aria-labelledby="kit-tab-buttons" hidden>
      <div class="rgl-row">${button("primary",l("Bearbeiten","Edit"),'data-rgl-open="kit-edit" data-requires-item')}${button("secondary",l("Erfolgsmeldung","Success toast"),"data-ok-toast")}${button("outline",l("Fehlermeldung","Error toast"),"data-error-toast")}${button("ghost",l("Kopieren","Copy"),'data-rgl-copy="kit-ref"')}${button("danger-soft",l("Entfernen","Remove"),'data-rgl-open="kit-delete" data-requires-item')}</div>
      <div class="rgl-row"><a class="rgl-link" href="#kit-controls">${l("Zu den Formularen","Go to forms")}</a><a class="rgl-link rgl-link--external" href="https://github.com/Maetti79/Riegelwerk" rel="noopener" target="_blank">GitHub</a><button type="button" class="rgl-btn rgl-btn--icon rgl-btn--outline rgl-tooltip" aria-label="${l("Hilfe","Help")}" data-tip="${l("Referenz kopieren","Copy reference")}" data-rgl-copy="kit-ref">⧉</button></div>
    </section>
    ${dialog("approve",l("Anfrage freigeben?","Approve request?"),`<p class="rgl-modal__body" data-object-name></p>`,button("confirm",l("Bestätigen","Confirm"),"data-confirm"))}
    ${dialog("delete",l("Anfrage entfernen?","Remove request?"),`<p class="rgl-modal__body" data-object-name></p>`,button("danger",l("Endgültig entfernen","Remove permanently"),"data-remove"),"rgl-modal--danger")}
    ${dialog("edit",l("Anfrage bearbeiten","Edit request"),`<form id="kit-edit-form" class="rgl-modal__body rgl-field" novalidate><label class="rgl-label" for="kit-item-name">Name</label><input id="kit-item-name" class="rgl-input" required maxlength="70" aria-describedby="kit-item-error"><small id="kit-item-error" class="rgl-error-text" hidden>${l("Bitte einen Namen eingeben.","Please enter a name.")}</small></form>`,`<button type="submit" form="kit-edit-form" class="rgl-btn rgl-btn--confirm">${l("Speichern","Save")}</button>`)}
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
    badge.className="rgl-badge rgl-badge--"+(approved?"ok":"warn");
    badge.textContent=approved?l("Freigegeben","Approved"):l("Ausstehend","Pending");
    badge.hidden=!name;
    get("[data-approve-trigger]").disabled=approved;
    for (const el of root.querySelectorAll("[data-requires-item]")) el.disabled=!name;
    for (const el of root.querySelectorAll("[data-object-name]")) el.textContent=name;
  }
  refresh();
  root.addEventListener("rgl:select",e=>{get("[data-period]").textContent=l("Letzte ","Last ")+e.detail.value+l(" Tage"," days");},{signal});
  root.addEventListener("click",event=>{
    const b=event.target.closest("button"); if(!b) return;
    if(b.dataset.rglOpen==="kit-edit"){
      get("#kit-item-name").value=name; get("#kit-item-name").removeAttribute("aria-invalid"); get("#kit-item-error").hidden=true;
    }
    if(b.hasAttribute("data-confirm") || b.hasAttribute("data-remove")){
      if(b.hasAttribute("data-remove")) name=""; else approved=true;
      b.closest("dialog").close();refresh();notify(l("Änderung gespeichert.","Change saved."));
    }
    if(b.hasAttribute("data-restore")){name=original;approved=false;refresh();get("[data-approve-trigger]").focus();}
    if(b.hasAttribute("data-refresh")) void withBusy(b.closest("[data-rgl-region]"),b,()=>new Promise(resolve=>setTimeout(resolve,950)));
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
