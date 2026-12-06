// Bindings address stable component names, shared with the CSS and view layer.
export function uiCommands(out) {
  const emit = (op, fields) => {
    out.push({
      op,
      ...fields
    });
  };
  return {
    text: (target, value) => emit("text", {
      target,
      value
    }),
    visible: (target, value) => emit("visible", {
      target,
      value: Boolean(value)
    }),
    open: target => emit("open", {
      target
    }),
    close: () => emit("close", {}),
    go: path => emit("go", {
      path
    })
  };
}
