const from64 = value => Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")), c => c.charCodeAt(0));
const to64 = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/g,"");
async function api(mode,step,body) {
  const response=await fetch("/api/account/keys/"+mode+"/"+step,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw Object.assign(Error(data.error||"passkeyFailed"),{reference:data.reference});
  return data;
}
export async function hostedKey(mode) {
  if(!window.PublicKeyCredential || !["register","verify"].includes(mode)) throw Error("passkeyUnavailable");
  const {ticket,publicKey:p}=await api(mode,"options",{});
  p.challenge=from64(p.challenge);if(p.user)p.user.id=from64(p.user.id);
  for(const name of ["excludeCredentials","allowCredentials"])for(const entry of p[name]||[]) entry.id=from64(entry.id);
  const credential=mode==="register"?await navigator.credentials.create({publicKey:p}):await navigator.credentials.get({publicKey:p});
  if(!credential)throw Error("passkeyFailed");
  const r=credential.response;
  const response={clientDataJSON:to64(r.clientDataJSON)};
  if(mode==="register"){
    response.attestationObject=to64(r.attestationObject);response.transports=r.getTransports?.()||[];
  }else{
    response.authenticatorData=to64(r.authenticatorData);response.signature=to64(r.signature);
    if(r.userHandle)response.userHandle=to64(r.userHandle);
  }
  return api(mode,"finish",{ticket,credential:{rawId:to64(credential.rawId),id:credential.id,type:"public-key",response,
    clientExtensionResults:credential.getClientExtensionResults()}});
}
