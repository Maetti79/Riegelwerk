import {languageNames} from "../framework/i18n.mjs";

export function installInspector({language, translate, report, navigate, home}) {
  const toolbar = document.createElement("aside");
  toolbar.className = "inspect-bar";
  toolbar.hidden = true;
  const dialog = document.createElement("dialog");
  dialog.className = "inspect-dialog";
  dialog.setAttribute("aria-labelledby","rgl-inspect-heading");
  const heading = document.createElement("h2");
  heading.id = "rgl-inspect-heading";
  const label = document.createElement("label");
  const locale = document.createElement("select");
  for (const [value,name] of Object.entries(languageNames)) locale.add(new Option(name,value));
  const controls = document.createElement("div");
  controls.className = "kit-actions";
  const status = document.createElement("p");
  status.setAttribute("role","status");
  const output = document.createElement("textarea");
  output.readOnly = true;
  output.spellcheck = false;
  const button = (parent, fn) => {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "btn";
    node.addEventListener("click",fn);
    parent.append(node);
    return node;
  };
  const hint = document.createElement("span");
  toolbar.append(hint);
  const stop = button(toolbar,() => setPicking(false));
  const text = button(controls,()=>show("text"));
  const logic = button(controls,()=>show("logic"));
  let id, part, request, trigger;
  const copy = button(controls,async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      status.textContent = translate("inspectorCopied");
    } catch {
      output.focus(); output.select();
      status.textContent = translate("inspectorCopyHint");
    }
  });
  const close = button(controls,()=>dialog.close());
  locale.addEventListener("change",()=>show(part));
  const langName = document.createElement("span");
  label.append(langName,locale);
  dialog.append(heading,label,controls,status,output);
  document.body.append(toolbar,dialog);

  function localize() {
    hint.textContent = translate("inspectHint");
    stop.textContent = translate("inspectStop");
    langName.textContent = translate("inspectLanguage");
    text.textContent = translate("inspectText");
    logic.textContent = translate("inspectLogic");
    copy.textContent = translate("copyContext");
    close.textContent = translate("close");
    output.setAttribute("aria-label",translate("inspectContext"));
    toolbar.setAttribute("aria-label",translate("inspector"));
  }
  function setPicking(active) {
    document.documentElement.classList.toggle("rgl-inspecting",active);
    toolbar.hidden = !active;
    localize();
    if (active) {
      const first = document.querySelector("[data-rgl-element]:not(:disabled)");
      (first ?? stop).focus();
    } else (trigger?.isConnected ? trigger : document.querySelector("[data-inspect-toggle]"))?.focus();
  }
  async function show(next) {
    part = next;
    request?.abort();
    const current = new AbortController();
    request = current;
    text.setAttribute("aria-pressed",String(part === "text"));
    logic.setAttribute("aria-pressed",String(part === "logic"));
    label.hidden = part !== "text";
    copy.disabled = true;
    output.value = "";
    status.textContent = translate("loading");
    try {
      const res = await fetch("/api/v1/actions/element.inspect",{method:"POST",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({id,lang:locale.value,part}),signal:current.signal});
      // Server source is reserved for administrators unless the operator publishes it.
      if (!res.ok) throw Object.assign(Error(),{key:res.status === 403 ? "noAccess" : "errGeneric"});
      const {value} = await res.json();
      if (current.signal.aborted) return;
      output.rows = part === "logic" ? Math.min(14,value.source.split("\n").length+3) : 6;
      output.value = part === "logic"
        ? value.path + ":" + value.startLine + " · " + value.method + "\n\n" + value.source
        : JSON.stringify(value,null,2);
      status.textContent = part === "logic" ? value.method : value.key + " · " + value.lang.toUpperCase();
      copy.disabled = false;
    } catch (error) {
      if (!current.signal.aborted) {
        const key = error?.key || "errGeneric";
        status.textContent = translate(key);
        // An access notice is expected in the dialog and needs no alert.
        if (key === "errGeneric") report(translate(key));
      }
    }
  }
  dialog.addEventListener("close",()=>request?.abort());
  document.addEventListener("keydown",event=>{
    if (event.key === "Escape" && !toolbar.hidden && !dialog.open && !document.querySelector("dialog[open]")) setPicking(false);
  });
  document.addEventListener("click",async event=>{
    const target = event.target.closest?.("[data-inspect-toggle], [data-rgl-element]");
    if (!target || (!target.hasAttribute("data-inspect-toggle") && toolbar.hidden)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (target.hasAttribute("data-inspect-toggle")) {
      trigger = target;
      if (toolbar.hidden) {
        if (target.dataset.inspectPath) await navigate(target.dataset.inspectPath);
        else if (!document.querySelector("[data-rgl-element]:not(:disabled)")) await navigate(home());
        setPicking(true);
      } else setPicking(false);
      return;
    }
    id = target.dataset.rglElement;
    localize();
    heading.textContent = id;
    locale.value = language();
    dialog.showModal();
    show("text");
  },true);
  localize();
  return localize;
}
