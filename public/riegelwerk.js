import {showBusy} from "../framework/busy.js";
const controlCopy = {
  de:["Dunkelmodus","Schließen","Kopiert.","Bitte Text markieren und kopieren."],
  en:["Dark mode","Close","Copied.","Please select and copy the text."],
  fr:["Mode sombre","Fermer","Copié.","Sélectionnez le texte et copiez-le."],
  it:["Modalità scura","Chiudi","Copiato.","Seleziona e copia il testo."],
  es:["Modo oscuro","Cerrar","Copiado.","Selecciona y copia el texto."]
};
// Delegated controls also work with fragments from the native .rgl renderer.
export function themeButton(lang) {
  const label = (controlCopy[lang] || controlCopy.en)[0];
  return `<button type="button" class="rgl-theme-toggle" data-rgl-theme aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path class="rgl-moon" d="M20 14a8 8 0 0 1-10-10 8.3 8.3 0 1 0 10 10Z"/><g class="rgl-sun"><circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/></g></svg></button>`;
}

export function toast(region, message, kind = "ok") {
  const entry = document.createElement("div");
  entry.className = "rgl-toast rgl-toast--" + (kind === "danger" ? "danger" : "ok");
  const mark = document.createElement("span");
  mark.setAttribute("aria-hidden", "true");
  mark.textContent = kind === "danger" ? "!" : "✓";
  const text = document.createElement("span");
  text.textContent = message;
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "×";
  close.ariaLabel = (controlCopy[document.documentElement.lang] || controlCopy.en)[1];
  const remove = () => { entry.remove(); region.hidden = !region.childElementCount; };
  close.addEventListener("click", remove);
  entry.append(mark, text, close);
  region.className = "rgl-toasts";
  region.hidden = false;
  region.append(entry);
  while (region.childElementCount > 3) region.firstElementChild.remove();
  if (kind !== "danger") setTimeout(remove, 4000);
}

export function withBusy(region, button, work) {
  return showBusy(region,region.querySelector("[data-rgl-overlay]"),work,{button,content:region.querySelector("[data-rgl-content]")});
}

function selectTab(tab) {
  const list = tab.closest("[data-rgl-tabs]");
  for (const item of list.querySelectorAll('[role="tab"]')) {
    const active = item === tab;
    item.setAttribute("aria-selected", String(active));
    item.tabIndex = active ? 0 : -1;
    const panel = document.getElementById(item.getAttribute("aria-controls"));
    if (panel?.getAttribute("role") === "tabpanel") panel.hidden = !active;
  }
}
function items(menu) {
  return [...menu.querySelectorAll('[role="menuitem"]:not(:disabled)')];
}
function setMenu(menu, open, focus = false) {
  const trigger = menu.querySelector('[aria-haspopup="menu"]');
  trigger.setAttribute("aria-expanded", String(open));
  menu.classList.toggle("rgl-is-open", open);
  if (focus) (open ? items(menu)[0] : trigger)?.focus();
}
function updateThemeLabels() {
  const dark = document.documentElement.dataset.theme === "dark";
  document.querySelectorAll("[data-rgl-theme]").forEach(b => b.setAttribute("aria-pressed", String(dark)));
}
let mounted = false;
export function installUI() {
  if (mounted) { updateThemeLabels(); return; }
  mounted = true;
  const root = document.documentElement;
  new MutationObserver(updateThemeLabels).observe(root,{attributes:true,attributeFilter:["data-theme"]});
  updateThemeLabels();
  document.addEventListener("click", event => {
    const b = event.target.closest("button, a");
    const menu = event.target.closest("[data-rgl-menu]");
    document.querySelectorAll("[data-rgl-menu].rgl-is-open").forEach(other => { if (other !== menu) setMenu(other,false); });
    if (event.target instanceof HTMLDialogElement && event.target.hasAttribute("data-rgl-dialog")) {
      const r = event.target.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.target.close();
    }
    if (!b || b.disabled) return;
    if (b.hasAttribute("data-rgl-theme")) {
      const theme = root.dataset.theme === "dark" ? "light" : "dark";
      root.dataset.theme = theme;
      window.dispatchEvent(new CustomEvent("rgl:theme", {detail:theme}));
    }
    if (b.matches('[role="tab"]') && b.closest("[data-rgl-tabs]")) selectTab(b);
    const group = b.closest("[data-rgl-segmented]");
    if (group) {
      group.querySelectorAll("button").forEach(item => item.setAttribute("aria-pressed",String(item === b)));
      group.dispatchEvent(new CustomEvent("rgl:select",{bubbles:true,detail:{value:b.value}}));
    }
    if (menu && b.matches('[aria-haspopup="menu"]')) setMenu(menu,!menu.classList.contains("rgl-is-open"),true);
    if (menu && b.matches('[role="menuitem"]')) setMenu(menu,false,true);
    const dialog = document.getElementById(b.dataset.rglOpen || "");
    if (dialog instanceof HTMLDialogElement && !dialog.open) {
      const trigger = menu?.querySelector('[aria-haspopup="menu"]') || b;
      dialog.addEventListener("close",()=>{ if (trigger.isConnected) trigger.focus(); }, {once:true});
      dialog.showModal();
    }
    if (b.hasAttribute("data-rgl-close")) b.closest("dialog")?.close();
    if (b.hasAttribute("data-rgl-copy")) {
      const source = document.getElementById(b.dataset.rglCopy);
      const region = document.querySelector("[data-rgl-toasts], #notice");
      if (!source || !region) return;
      const labels = controlCopy[root.lang] || controlCopy.en;
      Promise.resolve().then(()=>navigator.clipboard.writeText(source.textContent)).then(()=>{
        b.classList.add("rgl-copied");
        setTimeout(()=>b.classList.remove("rgl-copied"),1500);
        toast(region,labels[2]);
      }).catch(()=>toast(region,labels[3],"danger"));
    }
  });
  document.addEventListener("focusin",event=>{
    document.querySelectorAll("[data-rgl-menu].rgl-is-open").forEach(menu=>{if(!menu.contains(event.target)) setMenu(menu,false);});
  });
  document.addEventListener("keydown",event=>{
    const menu = event.target.closest("[data-rgl-menu]");
    const tab = event.target.closest('[role="tab"]');
    const list = tab?.closest("[data-rgl-tabs]");
    const key = event.key;
    if (key === "Escape" && menu?.classList.contains("rgl-is-open")) {
      event.preventDefault(); setMenu(menu,false,true); return;
    }
    const keys = list ? ["ArrowRight","ArrowLeft","Home","End"] : ["ArrowDown","ArrowUp","Home","End"];
    if ((!list && !menu) || !keys.includes(key)) return;
    const choices = list ? [...list.querySelectorAll('[role="tab"]:not(:disabled)')] : items(menu);
    if (!choices.length) return;
    event.preventDefault();
    let index = choices.indexOf(event.target);
    if (menu) setMenu(menu,true);
    if (key === "Home") index=0;
    else if (key === "End") index=choices.length-1;
    else if (key === "ArrowDown" || key === "ArrowRight") index=(index+1)%choices.length;
    else index=index<=0 ? choices.length-1 : index-1;
    if (list) selectTab(choices[index]);
    choices[index].focus();
  });
}

export function startTour(steps, lang, trigger) {
  const available = steps.filter(step=>step.target?.isConnected && step.target.getClientRects().length);
  if (!available.length) return;
  const de = lang === "de";
  const dialog = document.createElement("dialog");
  dialog.className = "kit-dialog kit-tour";
  dialog.setAttribute("aria-label",de?"Hilfetour":"Guided tour");
  const count = document.createElement("small"), title=document.createElement("h3"), desc=document.createElement("p");
  const buttons=document.createElement("div");
  buttons.className="kit-actions";
  function button(label,variant) {
    const b=document.createElement("button"); b.type="button"; b.className="rgl-btn rgl-btn--"+variant;b.textContent=label;buttons.append(b);return b;
  }
  const back=button(de?"Zurück":"Back","outline"),next=button("","confirm"),close=button(de?"Schließen":"Close","ghost");
  next.dataset.demo="next";
  let index=0;
  let frame;
  let lastHole;
  let padding;
  function followTarget() {
    if (!dialog.open) return;
    const rect = available[index].target.getBoundingClientRect();
    const left = rect.left - padding, right = rect.right + padding;
    const top = rect.top - padding, bottom = rect.bottom + padding;
    const hole = `${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px, ${left}px ${top}px`;
    if (hole !== lastHole) {
      dialog.style.setProperty("--rgl-tour-hole", hole);
      lastHole = hole;
    }
    frame = requestAnimationFrame(followTarget);
  }
  function show(i) {
    available[index].target.classList.remove("kit-highlight");
    index=i;
    const step=available[index];
    step.target.classList.add("kit-highlight");step.target.scrollIntoView({block:"center",behavior:"instant"});
    const style = getComputedStyle(step.target);
    padding = Math.max(0, parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth));
    cancelAnimationFrame(frame);
    followTarget();
    count.textContent=(index+1)+" / "+available.length;
    title.textContent=step.title;desc.textContent=step.text;
    back.disabled=index===0;next.textContent=index===available.length-1?(de?"Fertig":"Finish"):(de?"Weiter":"Next");
    next.focus();
  }
  back.onclick=()=>show(index-1);next.onclick=()=>index===available.length-1?dialog.close():show(index+1);
  close.onclick=()=>dialog.close();
  dialog.addEventListener("close",()=>{
    cancelAnimationFrame(frame);
    available[index].target.classList.remove("kit-highlight");
    dialog.remove();
    if (trigger?.isConnected) trigger.focus();
  },{once:true});
  dialog.append(count,title,desc,buttons);document.body.append(dialog);dialog.showModal();show(0);
  return ()=>{if(dialog.open)dialog.close();};
}
