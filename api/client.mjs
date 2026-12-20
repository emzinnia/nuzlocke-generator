// Standalone ES module. Works with Node 24 or same-origin browser fetch.
export class NuzlockeError extends Error {
  constructor(status, message, key) {
    super(message);
    this.name = "NuzlockeError";
    this.status = status;
    this.key = key;
  }
}
export function createClient(base = "https://v2.nuzlocke-generator.localhost/api/v1") {
  const root = base.replace(/\/$/, "");
  function path(id) {
    if (id !== "red" && !/^[a-f0-9-]{36}$/.test(id)) throw new TypeError("Invalid run ID.");
    return "/runs/" + id;
  }
  async function request(route, input, key) {
    const options = {};
    if (input !== undefined) {
      const binary = input instanceof Uint8Array;
      options.method = "POST";
      options.headers = {
        "Content-Type": binary ? "application/octet-stream" : "application/json",
      };
      if (key) options.headers["Idempotency-Key"] = key;
      options.body = binary ? input : JSON.stringify(input);
    }
    const response = await fetch(root + route, options);
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new NuzlockeError(response.status, body.error ?? response.statusText, key);
    }
    return response.headers.get("content-type")?.startsWith("application/octet-stream")
      ? new Uint8Array(await response.arrayBuffer())
      : response.json();
  }
  return {
    info: () => request("/"),
    catalog: () => request("/catalog"),
    list: () => request("/runs"),
    get: (id) => request(path(id)),
    create: (options = {}, key = crypto.randomUUID()) => request("/runs", options, key),
    command: (run, input, key = crypto.randomUUID()) =>
      request(path(run.id) + "/commands", { ...input, revision: run.revision }, key),
    history: (id, after = 0) => request(path(id) + "/history?after=" + encodeURIComponent(after)),
    guide: (id) => request(path(id) + "/guide"),
    roster: (id) => request(path(id) + "/roster"),
    spreadsheet: (id, options = {}) =>
      request(path(id) + "/spreadsheet?" + new URLSearchParams(options)),
    stream: (id, preview = false) => request(path(id) + "/stream" + (preview ? "?preview=1" : "")),
    controlStream: (id, input, key = crypto.randomUUID()) =>
      request(path(id) + "/stream", input, key),
    analysis: (id, input) => request(path(id) + "/analysis", input),
    importRun: (bytes, key = crypto.randomUUID()) => request("/import", bytes, key),
    exportRun: (id) => request(path(id) + "/export"),
  };
}
