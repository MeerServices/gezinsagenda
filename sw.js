// Service worker: app werkt ook offline. Verhoog VERSIE na elke update.
const VERSIE = "ga-v45";
const BESTANDEN = ["./", "index.html", "styles.css", "app.js", "store.js", "dates.js",
  "firebase-config.js", "icons.js", "holidays.js", "version.js", "voice.js", "import.js", "help.js", "prices.js", "bgremove.js", "manifest.json", "icons/icon-192.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSIE).then(c => c.addAll(BESTANDEN)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSIE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  // Firebase SDK-bestanden: cache eerst
  if (url.hostname === "www.gstatic.com") {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
      const copy = res.clone(); caches.open(VERSIE).then(c => c.put(e.request, copy)); return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return; // Firestore/Auth niet aanraken
  // eigen bestanden: netwerk eerst (altijd nieuwste), anders cache
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(res => {
    const copy = res.clone(); caches.open(VERSIE).then(c => c.put(e.request, copy)); return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
