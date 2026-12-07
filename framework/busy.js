// One action per region. The caller owns the work and can abort it on navigation.
const pending = new WeakSet();
export async function showBusy(region, overlay, work, {button, content, delay=300}={}) {
  if (pending.has(region)) return;
  pending.add(region);
  const oldDisabled=button?.disabled, oldInert=content?.inert;
  region.setAttribute("aria-busy","true");
  if (button) { button.disabled=true; button.classList.add("rgl-is-loading"); }
  const reveal=()=>{ if (content) content.inert=true; if (overlay) overlay.hidden=false; };
  const timer=delay>0 ? setTimeout(reveal,delay) : (reveal(),null);
  try { return await work(); }
  finally {
    clearTimeout(timer);
    if (overlay) overlay.hidden=true;
    if (content) content.inert=oldInert;
    if (button) { button.disabled=oldDisabled; button.classList.remove("rgl-is-loading"); }
    region.removeAttribute("aria-busy");
    pending.delete(region);
  }
}
