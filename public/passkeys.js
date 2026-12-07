export function passkeyClient(){
 const encode=buffer=>btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
 const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
 async function post(name,args){const r=await fetch("/api/v1/actions/"+name,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)});const b=await r.json();if(!r.ok)throw Object.assign(Error(b.error),{reference:b.reference});return b.value;}
 function options(p){p.challenge=decode(p.challenge);if(p.user)p.user.id=decode(p.user.id);for(const k of ["excludeCredentials","allowCredentials"])for(const it of p[k]||[])it.id=decode(it.id);return {publicKey:p};}
 async function confirm(ticket) {
   const {publicKey} = await post("passkey.options", {ticket});
   const credential = await navigator.credentials.get(options(publicKey));
   const response = credential.response;
   await post("passkey.verify", {ticket, id:credential.id, client:encode(response.clientDataJSON),
     authData:encode(response.authenticatorData), signature:encode(response.signature),
     userHandle:response.userHandle ? encode(response.userHandle) : null});
 }
 return {
  async enroll(password) {
    let challenge = await post("passkey.enroll", {password});
    if (challenge.requiresPasskey) {
      await confirm(challenge.ticket);
      challenge = await post("passkey.enroll", {password, proof:challenge.ticket});
    }
    const credential = await navigator.credentials.create(options(challenge.publicKey));
    await post("passkey.verify", {ticket:challenge.ticket, id:credential.id,
      client:encode(credential.response.clientDataJSON), authData:encode(credential.response.getAuthenticatorData())});
  },
  confirm,
  complete:ticket=>post("account.complete",{ticket})
 };
}
