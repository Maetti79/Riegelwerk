import {showBusy} from "../framework/busy.js";
import {collection} from "./collection.js";
import {startTour} from "./riegelwerk.js";
import {patternExamples,mountPatterns} from "./design-demo.js";
import QRCode from "./qr.js";
import {controls,mountCapture} from "./capture.js";
import {icon} from "./icons.js";
const photos=[{id:"arc",name:"Arc"},{id:"ripple",name:"Ripple"},{id:"ember",name:"Ember"},{id:"fold",name:"Fold"}];
export function componentPage(lang,signed=false) {
  const de = lang === "de";
  const l = (g, e) => de ? g : e;
  const nav = [["controls",l("Formulare","Forms"),"sliders"],["feedback","Feedback","check"],["files",l("Dateien & Listen","Files & lists"),"file"],["media",l("Medien","Media"),"grid"],["codes","QR-Code","grid"],["data",l("Katalogansicht","Catalog view"),"tableView"],["patterns",l("Designsystem","Design system"),"grid"]];
  const section = (id, body) => `<section class="kit-section" id="kit-${id}" tabindex="-1"><h2>${nav.find(n=>n[0]===id)[1]}</h2>${body}</section>`;
  const check = (type, group, title, attrs="") => `<label class="kit-choice"><input type="${type}" name="${group}" ${attrs}> ${title}</label>`;
  const images = photos.map(p=>`<button type="button" class="kit-thumb" data-zoom="${p.id}" aria-label="${l("Vergrößern","Enlarge")} ${p.name}"><img src="/img/${p.id}.webp" alt="${p.name}"></button>`).join("");
  const navButtons = () => [...nav.slice(-1),...nav.slice(0,-1)].map(([id,label,ico])=>`<button data-section="${id}" class="rgl-nav__item" ${id==="patterns"?'aria-current="location"':""}>${icon(ico)}${label}</button>`).join("");
  const navigation = (drawer=false) => `<div class="rgl-t-eyebrow">${l("Bibliothek","Library")}</div><nav aria-label="${l("Seitennavigation","Section navigation")}">${navButtons()}</nav><button class="rgl-btn rgl-btn--outline" data-demo="${drawer?"drawer-tour":"tour"}">${icon("user")}${l("Hilfetour","Guided tour")}</button>`;
  return `<div class="wrap kit" data-kit data-lang="${lang}"><aside class="kit-side">${navigation()}</aside>
  <dialog class="rgl-drawer" id="kit-drawer" aria-label="${l("Seitennavigation","Section navigation")}" data-rgl-dialog><button class="rgl-btn rgl-btn--outline" data-rgl-close>${l("Schließen","Close")} ×</button>${navigation(true)}</dialog>
  <article class="kit-body"><button class="kit-mobile-nav rgl-btn rgl-btn--outline" data-rgl-open="kit-drawer">${icon("menu")}${l("Bibliothek","Library")}</button>
  <header class="kit-title"><div><div class="rgl-t-eyebrow">Riegelwerk</div><h1>${l("Komponenten","Components")}</h1><p>${l("Formulare, Navigation und Rückmeldungen für deine Webanwendung.","Forms, navigation and feedback for your web application.")}</p></div><div class="kit-brand-art" aria-hidden="true"><img src="/ui/riegelwerk-mark.svg" alt=""></div></header>
  ${section("patterns",patternExamples(lang))}
  ${section("controls",`<form class="kit-form"><div class="kit-fields"><label class="field">${l("Bezeichnung","Label")}<input name="label" required maxlength="60" placeholder="${l("Neue Kollektion","New collection")}"></label><label class="field">${l("Kategorie","Category")}<select name="category"><option>Studio</option><option>Design</option><option>Print</option></select></label></div>
  <div class="kit-fields"><fieldset><legend>${l("Ausgabe","Output")}</legend>${check("radio","layout",l("Karten","Cards"),"checked")}${check("radio","layout",l("Tabelle","Table"))}</fieldset><fieldset><legend>${l("Optionen","Options")}</legend>${check("checkbox","caption",l("Bildtitel","Captions"),"checked")}${check("checkbox","export",l("Export gesperrt","Export locked"),"disabled")}</fieldset></div>
  <div class="kit-fields"><label class="kit-choice"><input class="kit-toggle" type="checkbox" role="switch" checked> ${l("Vorschau","Preview")}</label><label class="field">${l("Abstand","Spacing")} <output data-range>16 px</output><input type="range" min="0" max="40" value="16" name="spacing"></label></div>
  <fieldset class="kit-segments"><legend>${l("Sichtbare Ebenen","Visible layers")}</legend>${["Grid",l("Bilder","Images"),"Text"].map((item,i)=>`<button type="button" aria-pressed="${i!==0}" data-segment>${item}</button>`).join("")}</fieldset>
  <div class="kit-actions"><button class="btn primary" type="submit">${icon("check")}${l("Anwenden","Apply")}</button><button class="btn" disabled>${l("Deaktiviert","Disabled")}</button></div></form>`)}
  ${section("feedback",`<div class="kit-actions"><button class="btn" data-demo="toast">${l("Toast anzeigen","Show toast")}</button><button class="btn" data-demo="spinner">${l("Spinner für 5 Sekunden","Show spinner for 5 seconds")}</button></div><div class="kit-icons" aria-label="Icons">${["search","bag","edit","grid","sliders","check"].map(i=>`<span title="${i}">${icon(i)}</span>`).join("")}</div>`)}
  ${section("files",`<label class="kit-drop">${icon("file")}<strong>${l("Dateien hier ablegen","Drop files here")}</strong><span>${l("oder vom Gerät auswählen","or choose from your device")}</span><input type="file" multiple></label><p class="kit-note">${l("Testliste auf diesem Gerät. Ziehen oder Pfeiltasten-Schaltflächen ändern die Reihenfolge.","Local test list. Drag items or use the arrow buttons to reorder.")}</p><ul class="kit-list" aria-live="polite"></ul>`)}
  ${section("media",`<div class="kit-media"><figure><figcaption>Video · Studio</figcaption><video controls playsinline preload="metadata" poster="/img/hero.webp" aria-label="Studio"><source src="/ui/demo/studio.webm" type="video/webm"></video></figure><figure><figcaption>Audio · ${l("Dreiklang","Studio chime")}</figcaption><audio controls preload="metadata" src="/ui/demo/chime.ogg"></audio></figure></div>
  <figure class="kit-carousel"><img data-slide src="/img/arc.webp" alt="Arc"><figcaption><strong data-caption>Arc</strong><span><button class="icon-button" data-step="-1" aria-label="${l("Zurück","Previous")}">←</button><button class="icon-button" data-step="1" aria-label="${l("Weiter","Next")}">→</button></span></figcaption></figure><div class="kit-gallery">${images}</div>`)}
  ${controls(lang,signed)}
  ${section("codes",`<form data-qr><label class="field">${l("Text oder URL","Text or URL")}<input maxlength="280" required name="value" value="https://github.com/Maetti79/Riegelwerk"></label><button class="btn">${l("QR-Code erzeugen","Generate QR code")}</button></form><div data-code></div>`)}
  ${section("data",`<div class="kit-actions"><label class="field">${l("Suche","Search")}<input type="search" data-find></label><label class="field">${l("Sortieren","Sort")}<select data-order><option value="name">Name</option><option value="low">${l("Preis ↑","Price ↑")}</option><option value="high">${l("Preis ↓","Price ↓")}</option></select></label><label class="field">${l("Ansicht","View")}<select data-display><option value="cards">${l("Karten","Cards")}</option><option value="table">${l("Tabelle","Table")}</option></select></label></div><div data-samples></div>`)}
  </article><dialog class="kit-dialog"><div data-dialog-body></div><button class="btn" data-demo="dismiss">${l("Schließen","Close")}</button></dialog></div>`;
}
export function mountComponents(root, notify, call=null) {
  const kit=root.querySelector("[data-kit]");
  if(!kit)return ()=>{};
  const de=kit.dataset.lang==="de", l=(g,e)=>de?g:e;
  const controller=new AbortController(), options={signal:controller.signal};
  const get=sel=>kit.querySelector(sel);
  const dialog=get(".kit-dialog"), body=get("[data-dialog-body]"), list=get(".kit-list");
  let stopTour, slide=0, drag=null, focus=null;
  const files=[{name:"Arc.webp"},{name:"Ripple.webp"},{name:"Ember.webp"}];
  const sections=["controls","feedback","files","media","codes","data","patterns"].map(id=>get("#kit-"+id));
  const tips=[l("Probiere Auswahlfelder und Schalter aus.","Try the selection controls and switches."),l("Teste Toast und Ladezustand.","Try notifications and loading feedback."),l("Füge Dateien hinzu und ändere ihre Reihenfolge.","Add files and change their order."),l("Spiele Medien ab oder vergrößere ein Bild.","Play the media or enlarge a photo."),l("Erzeuge einen QR-Code.","Generate a QR code."),l("Filtere und sortiere die Produktansicht.","Filter and sort the product view."),l("Teste Status, Dialoge und Menüs.","Try statuses, dialogs and menus.")];
  const endCapture=mountCapture(kit,kit.dataset.lang,call);
  mountPatterns(kit,notify,controller.signal);
  function activeSection(id){
    kit.querySelectorAll("[data-section]").forEach(b=>{if(b.dataset.section===id)b.setAttribute("aria-current","location");else b.removeAttribute("aria-current");});
  }
  const observer = new IntersectionObserver(entries=>{
    const visible=entries.filter(item=>item.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top);
    if(visible.length) activeSection(visible[0].target.id.slice(4));
  },{rootMargin:"-8% 0px -65% 0px"});
  for(const section of sections) observer.observe(section);
  function samples(){
    const prices=[169,34,89,59], rows=photos.map((p,i)=>({...p,price:prices[i]})).filter(p=>p.name.toLowerCase().includes(get("[data-find]").value.trim().toLowerCase()));
    const sort=get("[data-order]").value;rows.sort((a,b)=>sort==="name"?a.name.localeCompare(b.name):sort==="low"?a.price-b.price:b.price-a.price);
    const money=new Intl.NumberFormat(kit.dataset.lang,{style:"currency",currency:"EUR"});
    const display=rows.map(p=>({name:p.name,image:"/img/"+p.id+".webp",price:money.format(p.price)}));
    get("[data-samples]").innerHTML=collection(display,get("[data-display]").value,[["name","Name"],["price",l("Preis","Price")]]);
    if(!rows.length)get("[data-samples]").textContent=l("Keine Treffer","No matches");
  }
  for(const field of ["[data-find]","[data-order]","[data-display]"])get(field).addEventListener("input",samples,options);samples();
  const qrForm=get("[data-qr]");function qr(){
    const text=qrForm.elements.value.value;const bytes=new TextEncoder().encode(text);if(!bytes.length||bytes.length>1120)return;
    const qr=new QRCode(0,0);qr.addData(String.fromCharCode(...bytes));qr.make();const n=qr.getModuleCount();let path="";
    for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))path+="M"+(x+4)+" "+(y+4)+"h1v1h-1z";
    get("[data-code]").innerHTML='<svg role="img" aria-label="QR Code" width="210" height="210" viewBox="0 0 '+(n+8)+' '+(n+8)+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path fill="black" d="'+path+'"/></svg>';
  }
  qrForm.addEventListener("submit",e=>{e.preventDefault();qr();},options);qr();
  function renderFiles(){
    list.replaceChildren(...files.map((file,i)=>{
      const row=document.createElement("li");row.draggable=true;row.dataset.index=i;
      const label=document.createElement("span");label.textContent=file.name;row.append(label);
      for(const [delta,text] of [[-1,"↑"],[1,"↓"]]){
        const b=document.createElement("button");b.type="button";b.className="icon-button";b.textContent=text;b.dataset.move=delta;
        b.ariaLabel=(delta<0?l("Nach oben","Move up"):l("Nach unten","Move down"))+" · "+file.name;
        b.disabled=i+delta<0||i+delta>=files.length;row.append(b);
      }return row;
    }));
  }
  function reorder(from,to){
    if(from==null||from===to||to<0||to>=files.length)return;
    const item=files.splice(from,1)[0];files.splice(to,0,item);renderFiles();
    list.children[to]?.querySelector("button:not(:disabled)")?.focus();
  }
  function add(incoming){for(const f of incoming){if(files.length>=50)break;files.push({name:f.name});}renderFiles();}
  const zone=get(".kit-drop");
  zone.addEventListener("dragover",e=>{e.preventDefault();zone.classList.add("over");},options);
  zone.addEventListener("dragleave",()=>zone.classList.remove("over"),options);
  zone.addEventListener("drop",e=>{e.preventDefault();zone.classList.remove("over");add(e.dataTransfer.files);},options);
  zone.querySelector("input").addEventListener("change",e=>{add(e.target.files);e.target.value="";},options);
  list.addEventListener("dragstart",e=>{const row=e.target.closest("li");if(row){drag=Number(row.dataset.index);e.dataTransfer.setData("text/plain",String(drag));}},options);
  list.addEventListener("dragover",e=>e.preventDefault(),options);
  list.addEventListener("drop",e=>{e.preventDefault();const row=e.target.closest("li");if(row)reorder(drag,Number(row.dataset.index));drag=null;},options);
  list.addEventListener("dragend",()=>{drag=null;},options);renderFiles();
  function showSlide(){const p=photos[slide],img=get("[data-slide]");img.src="/img/"+p.id+".webp";img.alt=p.name;get("[data-caption]").textContent=p.name;}
  kit.addEventListener("click",e=>{
    const b=e.target.closest("button");if(!b)return;
    if(b.dataset.section){b.closest("dialog[open]")?.close();activeSection(b.dataset.section);const section=get("#kit-"+b.dataset.section);section.focus();section.scrollIntoView({block:"start"});return;}
    if(b.hasAttribute("data-segment")){b.setAttribute("aria-pressed",b.getAttribute("aria-pressed")!=="true");return;}
    if(b.hasAttribute("data-move")){const i=Number(b.closest("li").dataset.index);reorder(i,i+Number(b.dataset.move));return;}
    if(b.hasAttribute("data-step")){slide=(slide+Number(b.dataset.step)+photos.length)%photos.length;showSlide();return;}
    if(b.dataset.zoom){const p=photos.find(x=>x.id===b.dataset.zoom);if(!p)return;focus=b;body.innerHTML=`<img class="kit-zoom" src="/img/${p.id}.webp" alt="${p.name}"><h3>${p.name}</h3>`;dialog.setAttribute("aria-label",p.name);dialog.showModal();return;}
    switch(b.dataset.demo){
      case "drawer-tour":
      case "tour":{
        const drawer=b.closest("dialog[open]");drawer?.close();
        stopTour=startTour(sections.map((target,i)=>({target,title:target.querySelector("h2").textContent,text:tips[i]})),kit.dataset.lang,drawer?get("[data-rgl-open=kit-drawer]"):b);
        break;
      }
      case "dismiss":dialog.close();break;
      case "toast":notify(l("Die Vorschau ist bereit.","The preview is ready."));break;
      case "spinner":{
        const wait = () => new Promise(resolve=>{
          const finish=()=>{clearTimeout(timer);controller.signal.removeEventListener("abort",finish);resolve();};
          const timer=setTimeout(finish,5000);
          controller.signal.addEventListener("abort",finish,{once:true});
        });
        void showBusy(document.body,document.querySelector("#loading"),wait,{content:root,button:b,delay:0}).then(()=>{if(b.isConnected)b.focus();});
        break;
      }
    }
  },options);
  dialog.addEventListener("close",()=>{dialog.classList.remove("kit-tour");sections.forEach(s=>s.classList.remove("kit-highlight"));focus?.focus();},options);
  get(".kit-form").addEventListener("submit",e=>{e.preventDefault();notify(l("Formular übernommen.","Form applied."));},options);
  get("[name=spacing]").addEventListener("input",e=>{get("[data-range]").textContent=e.target.value+" px";},options);
  return ()=>{observer.disconnect();stopTour?.();endCapture();controller.abort();if(dialog.open)dialog.close();};
}
