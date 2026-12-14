// 只快取程式外殼，讓沒有網路時畫面仍打得開。個人資料不進快取（由頁面自己存必要的文字步驟）。
const CACHE = "memo-shell-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())),
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  const page = e.request.mode === "navigate";
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          const copy = r.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(page ? "/" : e.request, copy)));
        }
        return r;
      })
      .catch(async () => (await caches.match(page ? "/" : e.request)) ?? Response.error()),
  );
});
