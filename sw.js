// sw.js — offline app-shell cache for Ashen Veil.
// Precache the full game (local three.js, modules, styles, icons) so the game
// runs with no network after the first visit (installed PWA / exe / apk).

const VERSION = "ashen-veil-v3";
const PRECACHE = `./precache-${VERSION}`;

// App shell: everything the game needs to boot offline.
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/style.css",
  "./vendor/three.module.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-192-maskable.png",
  "./js/main.js",
  "./js/world.js",
  "./js/player.js",
  "./js/enemy.js",
  "./js/rig.js",
  "./js/effects.js",
  "./js/audio.js",
  "./js/ui.js",
  "./js/story.js",
  "./js/input.js",
  "./js/net.js",
  "./js/platform.js",
  "./js/utils.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(PRECACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== PRECACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Cache-first for same-origin GET; fall back to network, then cache the result.
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(PRECACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match("./index.html"));
    })
  );
});