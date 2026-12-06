// Browser-side JSON calls. Use a named application action for remote services.
export function ajaxClient(fetcher = fetch, origin = location.origin) {
  async function request(path, method = "GET", data, signal) {
    const url = new URL(path, origin);
    if (url.origin !== origin) throw Error("AJAX requires a same-origin path");
    const options = {
      method,
      signal,
      credentials: "same-origin",
      redirect: "error",
      headers: {
        Accept: "application/json"
      }
    };
    if (data !== undefined) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(data);
    }
    const response = await fetcher(url.href, options);
    if (response.status === 204) return null;
    const value = await response.json();
    if (!response.ok) throw Object.assign(Error(value?.error || "network"), {reference:value?.reference});
    return value;
  }
  return {
    request,
    get: (path, signal) => request(path, "GET", undefined, signal),
    post: (path, body, signal) => request(path, "POST", body, signal)
  };
}
