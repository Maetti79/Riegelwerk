// A WebAuthn credential and its device session belong to the shop's own origin.
function crossOriginFrame() {
  let frame = window;
  try {
    while (frame.parent !== frame) {
      frame = frame.parent;
      if (frame.location.origin !== window.location.origin) return true;
    }
  } catch { return true; }
  return false;
}

function contextProblem(mode) {
  if (crossOriginFrame()) return "passkeyDirect";
  if (!window.isSecureContext || location.protocol !== "https:") return "passkeyHttps";
  const method = mode === "register" ? "create" : "get";
  const feature = "publickey-credentials-" + method;
  const policy = document.permissionsPolicy || document.featurePolicy;
  // Some browsers omit these policy names even though WebAuthn works.
  if (policy?.features?.().includes(feature) && !policy.allowsFeature(feature)) return "passkeyPolicy";
  if (!window.PublicKeyCredential || typeof navigator.credentials?.[method] !== "function") return "passkeyUnsupported";
  return "";
}

export function mountPasskeyControls(root, t) {
  const guestLink = root.querySelector("[data-account-direct]");
  if (guestLink) guestLink.hidden = guestLink.origin === location.origin && !crossOriginFrame();
  const panel = root.querySelector("[data-passkey-panel]");
  if (!panel) return;
  const direct = panel.querySelector("[data-passkey-direct]");
  const problem = direct.origin === location.origin ? contextProblem(panel.dataset.passkeyPanel) : "passkeyDirect";
  panel.querySelector("[data-passkey-actions]").hidden = Boolean(problem);
  const note = panel.querySelector("[data-passkey-note]");
  note.textContent = problem ? t(problem) : "";
  note.hidden = !problem;
  direct.hidden = problem !== "passkeyDirect";
}

export function requirePasskeyContext(mode) {
  const problem = contextProblem(mode);
  if (problem) throw Error(problem);
}

export async function requestPasskey(mode, options) {
  try {
    const credential = mode === "register"
      ? await navigator.credentials.create(options)
      : await navigator.credentials.get(options);
    if (!credential) throw Error("passkeyIncomplete");
    return credential;
  } catch (error) {
    if (error.name === "NotAllowedError" || error.name === "AbortError") throw Error("passkeyIncomplete");
    if (error.name === "InvalidStateError" && mode === "register") throw Error("passkeyDuplicate");
    if (error.name === "NotSupportedError") throw Error("passkeyUnsupported");
    if (error.name === "SecurityError") throw Error("passkeyPolicy");
    throw error;
  }
}

export function passkeyClient(){
 const encode=buffer=>btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
 const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
 async function post(name,args){const r=await fetch("/api/v1/actions/"+name,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)});const b=await r.json();if(!r.ok)throw Object.assign(Error(b.error),{reference:b.reference});return b.value;}
 function options(p){p.challenge=decode(p.challenge);if(p.user)p.user.id=decode(p.user.id);for(const k of ["excludeCredentials","allowCredentials"])for(const it of p[k]||[])it.id=decode(it.id);return {publicKey:p};}
 async function confirm(ticket) {
   requirePasskeyContext("verify");
   const {publicKey} = await post("passkey.options", {ticket});
   const credential = await requestPasskey("verify", options(publicKey));
   const response = credential.response;
   await post("passkey.verify", {ticket, id:credential.id, client:encode(response.clientDataJSON),
     authData:encode(response.authenticatorData), signature:encode(response.signature),
     userHandle:response.userHandle ? encode(response.userHandle) : null});
 }
 return {
  async enroll(password) {
    requirePasskeyContext("register");
    let challenge = await post("passkey.enroll", {password});
    if (challenge.requiresPasskey) {
      await confirm(challenge.ticket);
      challenge = await post("passkey.enroll", {password, proof:challenge.ticket});
    }
    const credential = await requestPasskey("register", options(challenge.publicKey));
    const response = credential.response;
    const authData = typeof response.getAuthenticatorData === "function"
      ? encode(response.getAuthenticatorData())
      : credential.toJSON?.().response?.authenticatorData;
    if (!authData) throw Error("passkeyUnsupported");
    await post("passkey.verify", {ticket:challenge.ticket, id:credential.id,
      client:encode(response.clientDataJSON), authData});
  },
  confirm,
  complete:ticket=>post("account.complete",{ticket})
 };
}
