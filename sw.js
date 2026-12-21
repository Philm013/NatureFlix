/* NatureFlix (Nat-Flix) GitHub Pages Service Worker */
"use strict";

const CACHE_VERSION = "v15";
const SHELL_CACHE = `natflix-ghp-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `natflix-ghp-runtime-${CACHE_VERSION}`;
const CACHE_PREFIX = "natflix-ghp-";

const SCOPE_URL = new URL("./", self.registration.scope);
const rel = (p) => new URL(p, SCOPE_URL).pathname;

const SHELL_ASSETS = [
  "./",
  "./offline.html",
  "./manifest.json",
  "./styles.css",
  "./app.js",
  "./pwa.js",
  "./world_data.js",
  "./world_map.js",
  "./soundscapes.js",
  "./library.js",
  "./birdnet_web.js",
  "./xray.js",
  "./hls.min.js",
  "./icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
];

const STREAM_EXT_RE = /\.(m3u8|ts|m4s|mp4|webm|aac|mp3)(\?|$)/i;
const CACHE_FIRST_PATHS = new Set([rel("hls.min.js"), rel("icon.svg")]);
const SWR_PATHS = new Set([
  rel("styles.css"),
  rel("app.js"),
  rel("pwa.js"),
  rel("world_data.js"),
  rel("world_map.js"),
  rel("soundscapes.js"),
  rel("library.js"),
  rel("birdnet_web.js"),
  rel("xray.js"),
]);
const CATALOG_PATH = rel("cams.json");
const SW_PATH = rel("sw.js");
const INDEX_PATHS = new Set([rel("./"), rel("index.html")]);
const OFFLINE_PATH = rel("offline.html");
const MANIFEST_PATH = rel("manifest.json");
const ICONS_PREFIX = rel("icons/");

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL_ASSETS.map((url) => new Request(new URL(url, SCOPE_URL).toString(), { cache: "reload" })));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE && key !== RUNTIME_CACHE)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function shouldBypass(url, request) {
  if (request.method !== "GET") return true;
  if (url.origin !== self.location.origin) return true;
  if (request.headers.has("range")) return true;
  if (url.pathname === SW_PATH) return true;
  if (STREAM_EXT_RE.test(url.pathname)) return true;
  return false;
}

async function networkFirst(request, cacheName, fallbackUrl) {
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      const cache = await caches.open(cacheName);
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const exact = await caches.match(request);
    if (exact) return exact;
    if (fallbackUrl) {
      const hit = await caches.match(fallbackUrl);
      if (hit) return hit;
    }
    throw new Error("Offline and no cached response");
  }
}

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      const ct = (response.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("text/html")) {
        const cache = await caches.open(SHELL_CACHE);
        cache.put(new URL("./", SCOPE_URL).toString(), response.clone()).catch(() => {});
      }
    }
    return response;
  } catch {
    const cachedShell = await caches.match(new URL("./", SCOPE_URL).toString());
    if (cachedShell) return cachedShell;
    const offline = await caches.match(new URL("offline.html", SCOPE_URL).toString());
    if (offline) return offline;
    return new Response("Offline", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const fetchPromise = fetch(request)
    .then((response) => {
      if (response && response.ok && response.type === "basic") {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  const net = await fetchPromise;
  if (net) return net;
  return new Response("Offline", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === "basic") {
    const cache = await caches.open(cacheName);
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (shouldBypass(url, request)) return;
  const p = url.pathname;

  if (request.mode === "navigate") {
    if (!INDEX_PATHS.has(p)) return;
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (p === CATALOG_PATH) {
    event.respondWith(
      networkFirst(request, RUNTIME_CACHE, new URL("cams.json", SCOPE_URL).toString()).catch(
        () => new Response(JSON.stringify({ error: "offline" }), {
          status: 503,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        })
      )
    );
    return;
  }

  if (p === MANIFEST_PATH || p === OFFLINE_PATH) {
    event.respondWith(networkFirst(request, SHELL_CACHE, request.url));
    return;
  }

  if (CACHE_FIRST_PATHS.has(p) || p.startsWith(ICONS_PREFIX)) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
    return;
  }

  if (SWR_PATHS.has(p)) {
    event.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
  }
});
