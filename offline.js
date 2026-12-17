// Vite supplies the build version and exact list of application files.
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(version).then((cache) => cache.addAll(files)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("red-") && name !== version) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== location.origin ||
    !files.includes(url.pathname)
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(version);
      const stored = await cache.match(url.pathname);
      if (url.pathname === "/") {
        try {
          const page = await fetch(event.request);
          if (page.ok) return page;
        } catch {}
      }
      return stored ?? fetch(event.request);
    })(),
  );
});
