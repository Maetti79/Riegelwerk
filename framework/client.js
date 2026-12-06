export function channel({
  url = "/live",
  action = "/api/action",
  onChange = () => {},
  onCommands = () => {}
} = {}) {
  let field = null,
    socket,
    closed = false,
    retry = 1000,
    lastRev,
    ping,
    pending = new Map(),
    seq = 0;
  async function http(name, input) {
    const res = await fetch(action, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        name,
        input
      })
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.error || "network");
    return data.result;
  }
  function check(v) {
    if (lastRev !== undefined && lastRev !== v) onChange();
    lastRev = v;
  }
  function start() {
    if (closed) return;
    let ws;
    try {
      ws = new WebSocket(new URL(url, location.href.replace(/^http/, "ws")));
    } catch {
      return;
    }
    socket = ws;
    ws.onopen = () => {
      retry = 1000;
      ws.send(JSON.stringify({
        type: "sync"
      }));
      if (field) ws.send(JSON.stringify({
        type: "watch",
        field
      }));
    };
    ws.onmessage = e => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.type === "revision") return check(m.revision);
      if (m.type === "commands") return onCommands(m.commands);
      const task = pending.get(m.seq);
      if (!task) return;
      pending.delete(m.seq);
      clearTimeout(task.timer);
      m.error ? task.reject(Error(m.error)) : task.resolve(m.result);
    };
    ws.onclose = () => {
      for (const t of pending.values()) {
        clearTimeout(t.timer);
        t.reject(Error("reconnect"));
      }
      pending.clear();
      if (!closed) setTimeout(start, retry);
      retry = Math.min(30000, retry * 2);
    };
    ws.onerror = () => ws.close();
  }
  start();
  ping = setInterval(async () => {
    if (document.hidden) return;
    try {
      if (socket?.readyState === 1) socket.send(JSON.stringify({
        type: "sync"
      }));else {
        const r = await fetch("/api/revision");
        if (r.ok) check((await r.json()).revision);
      }
    } catch {}
  }, 6000);
  return {
    async call(name, input) {
      if (socket?.readyState !== 1) return http(name, input);
      const id = ++seq;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(Error("reconnect"));
        }, 12000);
        pending.set(id, {
          resolve,
          reject,
          timer
        });
        socket.send(JSON.stringify({
          type: "action",
          seq: id,
          name,
          input
        }));
      });
    },
    watchField(spec) {
      field = spec;
      if (socket?.readyState === 1) socket.send(JSON.stringify({
        type: "watch",
        field
      }));
    },
    watch(revision) {
      lastRev = revision;
    },
    close() {
      closed = true;
      clearInterval(ping);
      socket?.close();
    }
  };
}
export function busyGuard(overlay) {
  let locked = false;
  return async fn => {
    if (locked) return;
    locked = true;
    const timer = setTimeout(() => {
      overlay.hidden = false;
      document.body.setAttribute("aria-busy", "true");
    }, 150);
    try {
      return await fn();
    } finally {
      clearTimeout(timer);
      overlay.hidden = true;
      document.body.removeAttribute("aria-busy");
      locked = false;
    }
  };
}
export function openWindow(dialog, {
  title,
  body,
  move = false,
  onClose
}) {
  if (dialog.open) dialog.close();
  dialog.style.removeProperty("translate");
  dialog.querySelector("[data-window-title]").textContent = title;
  dialog.querySelector("[data-window-body]").replaceChildren(body);
  dialog.dataset.move = String(move);
  dialog.showModal();
  const head = dialog.querySelector("header");
  let start;
  head.onpointerdown = e => {
    if (!move || e.target.closest("button")) return;
    const r = dialog.getBoundingClientRect();
    start = {
      x: e.clientX,
      y: e.clientY,
      left: r.left,
      top: r.top,
      w: r.width,
      h: r.height
    };
    head.setPointerCapture(e.pointerId);
  };
  head.onpointermove = e => {
    if (!start) return;
    const x = Math.min(innerWidth - start.w, Math.max(0, start.left + e.clientX - start.x)),
      y = Math.min(innerHeight - start.h, Math.max(0, start.top + e.clientY - start.y));
    dialog.style.translate = x - (innerWidth - start.w) / 2 + "px " + (y - (innerHeight - start.h) / 2) + "px";
  };
  head.onpointerup = head.onpointercancel = () => {
    start = null;
  };
  dialog.onclose = () => {
    start = null;
    onClose?.();
  };
  dialog.querySelector("[data-window-close]").onclick = () => dialog.close();
}
