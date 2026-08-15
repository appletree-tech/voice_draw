const CACHE = "sound-draw-v20-narrow-corridors";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css?v=20",
  "./pitch.js?v=20",
  "./app.js?v=20",
  "./maze-game.js?v=20",
  "./manifest.json?v=20",
  "./icon.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;

  const isFreshAsset = event.request.mode === "navigate" ||
    ["script", "style", "manifest"].includes(event.request.destination);

  if (isFreshAsset) {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(event.request, copy));
          return response;
        })
        .catch(() => caches.match(event.request).then(cached => cached || caches.match("./")))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cached => cached || fetch(event.request))
  );
});
