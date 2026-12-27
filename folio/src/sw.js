// Precache only the published app, including both offline OCR packs.
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      for (let i = 0; i < files.length; i += 20)
        await cache.addAll(
          files
            .slice(i, i + 20)
            .map((path) => new Request(path, { cache: "reload" })),
        );
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("folio-") && key !== version)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    !url.href.startsWith(self.registration.scope)
  )
    return;
  const path =
    url.pathname.slice(new URL(self.registration.scope).pathname.length) ||
    "index.html";
  if (files.includes(path))
    event.respondWith(
      caches
        .open(version)
        .then(
          async (cache) => (await cache.match(path)) || fetch(event.request),
        ),
    );
});
