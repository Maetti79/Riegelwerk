const en = document.documentElement.lang === "en";
const money = new Intl.NumberFormat(en ? "en-IE" : "de-DE", {style:"currency",currency:"EUR"});
document.addEventListener("click", async event => {
  const button = event.target.closest("button[data-id]");
  if (!button || button.disabled) return;
  button.disabled = true;
  try {
    const response = await fetch("/api/action", {method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({name:"quote",input:{id:button.dataset.id,qty:2}})});
    if (!response.ok) throw Error();
    button.nextElementSibling.textContent = money.format((await response.json()).result / 100);
  } catch { button.nextElementSibling.textContent = en ? "Could not load price." : "Preis konnte nicht geladen werden."; }
  finally { button.disabled = false; }
});
async function updatePrices(){
  const response = await fetch("/api/products");
  if (!response.ok) return;
  const catalog = await response.json();
  for (const button of document.querySelectorAll("button[data-id]")) {
    const product = catalog.find(row => row.id === button.dataset.id);
    if (product) button.previousElementSibling.textContent = money.format(product.price / 100);
    button.nextElementSibling.textContent = "";
  }
}
function connect() {
  const url = new URL("/live", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url);
  socket.onmessage = event => {
    const msg = JSON.parse(event.data);
    if (["event","ready","sync"].includes(msg.type)) updatePrices().catch(() => {});
  };
  socket.onclose = () => setTimeout(connect, 3000);
}
connect();
