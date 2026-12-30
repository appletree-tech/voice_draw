const CACHE = "sound-draw-v43-daily-maze-code";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css?v=43",
  "./ranking.css?v=36",
  "./design.css?v=36",
  "./pitch.js?v=39",
  "./settings.js?v=41",
  "./app.js?v=41",
  "./maze-game.js?v=42",
  "./practice-mode.js?v=43",
  "./random-maze.js?v=43",
  "./records.js?v=43",
  "./ranking.js?v=40",
  "./manifest.json?v=29",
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

// 오프라인일 때 같은 주소, 같은 파일의 다른 ?v=, (화면 요청만) 시작 화면 순서로 찾는다.
// 스크립트·스타일 자리에 HTML을 돌려주면 앱 전체가 깨지므로 나머지는 네트워크 오류로 둔다.
async function offlineFallback(request) {
  return (await caches.match(request)) ||
    (await caches.match(request, { ignoreSearch: true })) ||
    (request.mode === "navigate" ? caches.match("./") : Response.error());
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;

  // 다른 출처는 Firebase SDK 같은 스크립트만 캐시한다. Firestore·인증 통신은 서비스 워커를 거치지 않는다.
  const sameOrigin = new URL(request.url).origin === self.location.origin;
  if (!sameOrigin && request.destination !== "script") return;

  const isFreshAsset = request.mode === "navigate" ||
    ["script", "style", "manifest"].includes(request.destination);

  if (isFreshAsset) {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)));
          }
          return response;
        })
        .catch(() => offlineFallback(request))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request))
  );
});
