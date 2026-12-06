import {componentPage, mountComponents} from "./components.js";
const root=document.querySelector("#demo");
const lang=new URLSearchParams(location.search).get("lang")==="en"?"en":"de";
document.documentElement.lang=lang;
document.title="Formwerk · "+(lang==="de"?"Komponenten":"Components");
root.innerHTML=componentPage(lang,false);
let timer;
mountComponents(root,text=>{
  const notice=document.querySelector("#notice");
  notice.textContent=text;notice.hidden=false;
  clearTimeout(timer);timer=setTimeout(()=>notice.hidden=true,3500);
});
