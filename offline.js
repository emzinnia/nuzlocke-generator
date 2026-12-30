// Vite supplies the build version and exact list of application files.
// Checking for older windows before upgrading IndexedDB avoids trapping
// subsequent tab loads behind an exclusive upgrade request.
self.addEventListener("message", (event) => {
  if (event.data !== "only-editor" || !event.ports[0]) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      event.ports[0].postMessage(windows.every((client) => client.id === event.source.id));
    }),
  );
});

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      // The image reader and its language model are several megabytes.
      // Save them for offline use only when someone actually reads a team.
      await cache.addAll(files.filter((path) => !imageReader(path)));
      // Don't leave the offline editor pinned to a previous release by another open tab.
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const older = (await caches.keys()).filter(
        (name) => name.startsWith("red-") && name !== version,
      );
      // Keep one generation of hashed assets for open editors (e.g. the PNG worker).
      // Only the new cache supplies the document on subsequent navigations.
      for (const name of older.slice(0, -1)) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});
function imageReader(path) {
  return /^\/assets\/(?:team-ocr-.*\.js|eng\.traineddata-.*\.gz)$/.test(path);
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  // Larger portraits are content-addressed. Cache just the ones used by the team.
  if (url.pathname.startsWith("/portraits/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(version);
        const stored = await caches.match(event.request);
        if (stored) return stored;
        const response = await fetch(event.request);
        if (response.ok && response.headers.get("Content-Type")?.startsWith("image/"))
          await cache.put(event.request, response.clone()).catch(() => {});
        return response;
      })(),
    );
    return;
  }
  if (!files.includes(url.pathname)) {
    if (url.pathname.startsWith("/assets/")) {
      event.respondWith(
        caches.match(event.request).then((stored) => stored ?? fetch(event.request)),
      );
    }
    return;
  }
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
      if (!stored && imageReader(url.pathname)) {
        const response = await fetch(event.request);
        if (response.ok) await cache.put(url.pathname, response.clone()).catch(() => {});
        return response;
      }
      return stored ?? fetch(event.request);
    })(),
  );
});
