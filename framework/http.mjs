// Request/response capability for WebAssembler route handlers.
export function httpContext(request, headers, initialStatus = 200) {
  let status = initialStatus;
  return {
    get status() {
      return status;
    },
    headers,
    operations: {
      header: name => request.headers.get(name),
      setHeader: (name, value) => headers.set(name, String(value)),
      setStatus: code => {
        if (!Number.isInteger(code) || code < 200 || code > 599) throw Error("Invalid HTTP status");
        status = code;
      },
      redirect: (path, code = 302) => {
        if (![301, 302, 303, 307, 308].includes(code) || !String(path).startsWith("/") || new URL(path, request.url).origin !== new URL(request.url).origin) throw Error("Invalid redirect");
        status = code;
        headers.set("Location", path);
      }
    }
  };
}
