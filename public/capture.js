export function controls(lang,signed) {
 const de=lang==="de",l=(a,b)=>de?a:b;
 return `<div class="kit-recorder" data-capture><h3>${l("Kamera & Mikrofon","Camera & microphone")}</h3><div class="kit-actions"><button type="button" class="btn" data-device="video">${l("Kamera anzeigen","Show camera")}</button><button type="button" class="btn" data-device="audio">${l("Mikrofon testen","Test microphone")}</button><button type="button" class="btn" data-end disabled>${l("Geräte ausschalten","Turn devices off")}</button></div><video data-camera muted playsinline autoplay hidden aria-label="${l("Kameravorschau","Camera preview")}"></video><label class="kit-meter">${l("Mikrofonpegel","Microphone level")} <meter data-level min="0" max="1" value="0"></meter><output>0 %</output></label><div class="kit-actions"><button type="button" class="btn primary" data-record disabled>${l("Aufnahme starten","Start recording")}</button><button type="button" class="btn" data-stop disabled>${l("Aufnahme beenden","Stop recording")}</button></div><p data-rec-status aria-live="polite">${signed?l("Bis zu 60 Sekunden pro Aufnahme.","Up to 60 seconds per recording."):l("Für die Speicherung auf dem Server ist ein Kundenkonto im nativen Shop erforderlich.","Saving recordings to the server requires a customer account in the native shop.")}</p><div data-saved></div></div>`;
}
export function mountCapture(kit,lang,call) {
 const box=kit.querySelector("[data-capture]");if(!box)return ()=>{};
 const l=(a,b)=>lang==="de"?a:b, get=s=>box.querySelector(s),video=get("[data-camera]"),meter=get("meter"),label=get(".kit-meter output"),record=get("[data-record]"),stop=get("[data-stop]"),end=get("[data-end]"),status=get("[data-rec-status]");
 const devices=[...box.querySelectorAll("[data-device]")];
 let stream,ctx,frame,timer,rec,disposed=false,busy=false,serial=0,kind,id,seq=0,chain=Promise.resolve(),broken=false;
 const setStatus=t=>{if(!disposed)status.textContent=t;};
 function release(){stream?.getTracks().forEach(t=>t.stop());stream=null;cancelAnimationFrame(frame);if(ctx)ctx.close().catch(()=>{});ctx=null;video.srcObject=null;video.hidden=true;meter.value=0;label.textContent="0 %";end.disabled=true;record.disabled=true;}
 function lock(v){busy=v;devices.forEach(b=>b.disabled=v);end.disabled=v||!stream;record.disabled=v||!stream||!call;}
 function measure(){
   ctx=new AudioContext();const analyser=ctx.createAnalyser();analyser.fftSize=512;ctx.createMediaStreamSource(stream).connect(analyser);const samples=new Float32Array(analyser.fftSize);
   let last=0;function draw(time){if(!stream||disposed)return;analyser.getFloatTimeDomainData(samples);if(time-last>85){let energy=0;for(const x of samples)energy+=x*x;const level=Math.min(1,Math.sqrt(energy/samples.length)*3);meter.value=level;label.textContent=Math.round(level*100)+" %";last=time;}frame=requestAnimationFrame(draw);}frame=requestAnimationFrame(draw);
 }
 async function device(mode){if(busy)return;const epoch=++serial;release();lock(true);
  try{const acquired=await navigator.mediaDevices.getUserMedia({audio:true,video:mode==="video"?{width:{ideal:640},height:{ideal:360},frameRate:{ideal:20}}:false});
   if(disposed||epoch!==serial){acquired.getTracks().forEach(t=>t.stop());return;}stream=acquired;kind=mode;
   if(mode==="video"){video.srcObject=stream;video.hidden=false;await video.play();}measure();setStatus(l("Vorschau aktiv.","Preview active."));
  }catch{release();setStatus(l("Gerät nicht verfügbar oder Freigabe abgelehnt.","Device unavailable or permission declined."));}finally{if(!disposed)lock(false);}
 }
 const enc=bytes=>btoa(String.fromCharCode(...bytes));
 async function saveList(){if(!call||disposed)return;const rows=await call("recording.list",{});if(disposed)return;const target=get("[data-saved]");target.replaceChildren();
  for(const r of rows.filter(x=>x.state==="done")){const p=document.createElement("p");const a=document.createElement("a");a.className="under";a.download="";a.href="/api/recordings/"+encodeURIComponent(r.id)+(r.kind==="video"?".mp4":".mp3");a.textContent=(r.kind==="video"?"MP4":"MP3")+" · "+new Date(r.created*1000).toLocaleString(lang);p.append(a);const del=document.createElement("button");del.className="btn";del.type="button";del.textContent=l("Löschen","Delete");del.onclick=async()=>{try{await call("recording.delete",{id:r.id});await saveList();}catch{setStatus(l("Löschen fehlgeschlagen.","Delete failed."));}};p.append(" ",del);target.append(p);}
 }
 function finish(){if(rec?.state==="recording")rec.stop();stop.disabled=true;}
 async function start(){if(!stream||!call||busy)return;lock(true);broken=false;chain=Promise.resolve();seq=0;
  try{const types=kind==="video"?["video/webm;codecs=vp8,opus","video/webm","video/mp4"]:["audio/webm;codecs=opus","audio/webm","audio/mp4"];const mimeType=types.find(x=>MediaRecorder.isTypeSupported(x));if(!mimeType)throw Error();
   rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:550000,audioBitsPerSecond:64000});id=(await call("recording.start",{kind})).id;
   if(disposed){await call("recording.delete",{id});return;}
   rec.ondataavailable=e=>{if(!e.data.size)return;chain=chain.then(async()=>{if(broken||disposed)return;const bytes=new Uint8Array(await e.data.arrayBuffer());
    for(let i=0;i<bytes.length;i+=32000){await call("recording.append",{id,seq,data:enc(bytes.subarray(i,i+32000))});seq++;}}).catch(()=>{broken=true;finish();});};
   rec.onerror=()=>{broken=true;finish();};
   rec.onstop=async()=>{clearTimeout(timer);release();await chain;
    try{if(disposed||broken)throw Error();setStatus(l("Aufnahme wird konvertiert …","Converting recording …"));await call("recording.finish",{id,count:seq});await saveList();setStatus(l("Aufnahme gespeichert.","Recording saved."));}
    catch{await call("recording.delete",{id}).catch(()=>{});setStatus(l("Aufnahme konnte nicht gespeichert werden.","Recording could not be saved."));}finally{if(!disposed)lock(false);}};
   rec.start(750);stop.disabled=false;timer=setTimeout(finish,60000);setStatus(l("Aufnahme läuft.","Recording in progress."));
  }catch{if(id)await call("recording.delete",{id}).catch(()=>{});lock(false);setStatus(l("Aufnahme konnte nicht starten.","Recording could not start."));}
 }
 devices.forEach(b=>b.onclick=()=>device(b.dataset.device));end.onclick=()=>{release();setStatus(l("Geräte ausgeschaltet.","Devices off."));};record.onclick=start;stop.onclick=finish;
 if(call)saveList().catch(()=>{});return ()=>{disposed=true;serial++;clearTimeout(timer);finish();release();};
}
