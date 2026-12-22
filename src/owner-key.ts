// A hosted server gives owner rights to whichever browser holds a run's key.
// Each browser mints one key on first use and keeps it in local storage.
export const hosted = import.meta.env.VITE_HOSTED === "1";
const storageKey = "nuzlocke-owner-key";

export function ownerKey() {
  let key = localStorage.getItem(storageKey);
  if (!key || !/^[\w-]{32}$/.test(key)) {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    key = btoa(String.fromCharCode(...bytes))
      .replaceAll("+", "-")
      .replaceAll("/", "_");
    localStorage.setItem(storageKey, key);
  }
  return key;
}
// Requests to the HTTP API carry the key on a hosted server.
export function authorization(): Record<string, string> {
  return hosted ? { Authorization: "Bearer " + ownerKey() } : {};
}
