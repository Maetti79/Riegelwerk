export function passkeyClient(){
 const encode=buffer=>btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
 const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
 async function post(name,args){const r=await fetch("/api/v1/actions/"+name,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)});const b=await r.json();if(!r.ok)throw Object.assign(Error(b.error),{reference:b.reference});return b.value;}
 function options(p){p.challenge=decode(p.challenge);if(p.user)p.user.id=decode(p.user.id);for(const k of ["excludeCredentials","allowCredentials"])for(const it of p[k]||[])it.id=decode(it.id);return {publicKey:p};}
 return {
  async enroll(password){const {ticket,publicKey}=await post("passkey.enroll",{password});const c=await navigator.credentials.create(options(publicKey));await post("passkey.verify",{ticket,id:c.id,client:encode(c.response.clientDataJSON),authData:encode(c.response.getAuthenticatorData())});},
  async confirm(ticket){const {publicKey}=await post("passkey.options",{ticket});const c=await navigator.credentials.get(options(publicKey));await post("passkey.verify",{ticket,id:c.id,client:encode(c.response.clientDataJSON),authData:encode(c.response.authenticatorData),signature:encode(c.response.signature),userHandle:c.response.userHandle?encode(c.response.userHandle):null});},
  complete:ticket=>post("account.complete",{ticket})
 };
}
