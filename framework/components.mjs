// Typed component constructors for Riegelwerk view methods and HTML rendering.
export function components() {
  const element = (tag, attrs, children) => ({
    tag,
    attrs,
    children
  });
  const validClass = value => /^[a-z][a-z0-9-]*(?: [a-z][a-z0-9-]*)*$/.test(value) ? value : "";
  const safePath = value => typeof value === "string" && /^(?:\/(?!\/)|#)/.test(value) ? value : "#";
  return {
    stack: (name, children) => element("div", {
      class: validClass(name)
    }, children),
    panel: children => element("section", {
      class: "panel"
    }, children),
    title: (text, level = 2) => element([1, 2, 3].includes(level) ? "h" + level : "h2", {}, [text]),
    headline: (first, second) => element("h1", {}, [first, element("br", {}, []), element("em", {}, [second])]),
    label: text => element("div", {
      class: "eyebrow"
    }, [element("span", {
      class: "accent-rule"
    }, []), text]),
    code: text => element("code", {}, [text]),
    paragraph: text => element("p", {}, [text]),
    link: (label, path, style, id) => element("a", {
      href: safePath(path),
      ...(typeof id === "string" && /^[a-z][a-z0-9.]{0,79}$/.test(id) ? {"data-rgl-element":id} : {}),
      class: "button btn " + validClass(style)
    }, [label]),
    disclosure: (question, answer) => element("details", {
      class: "faq"
    }, [element("summary", {}, [question]), element("p", {}, [answer])])
  };
}
export function renderComponent(value) {
  const escape = x => String(x ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
  if (Array.isArray(value)) return value.map(renderComponent).join("");
  if (!value || typeof value !== "object") return escape(value);
  if (!["code", "div", "section", "h1", "h2", "h3", "br", "em", "span", "p", "a", "details", "summary"].includes(value.tag)) throw Error("Unknown component");
  const attrs = Object.entries(value.attrs).filter(([name]) => ["class", "href", "data-rgl-element"].includes(name)).map(([k, v]) => ' ' + k + '="' + escape(v) + '"').join("");
  return "<" + value.tag + attrs + ">" + (value.tag === "br" ? "" : renderComponent(value.children) + "</" + value.tag + ">");
}
