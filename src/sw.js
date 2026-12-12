/*
 * Forgecraft tools - offline support.
 * Pages: use the network if it answers within 3 s, otherwise the saved copy, so slow classroom
 *        Wi-Fi never holds a page up (the fresh copy is still saved for next time).
 * Only the slicer is saved up front; each other tool is saved the first time it is opened.
 * Libraries and fonts from CDNs: saved copy first (their URLs are versioned), network if missing.
 */
var CACHE = 'forgecraft-__VERSION__';
var SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-maskable-512.png'];
var PAGE_TIMEOUT = 3000;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    // keep the old cache's tool pages and libraries: copy what the new cache lacks, then drop the old ones
    var old = keys.filter(function (k) { return k.indexOf('forgecraft-') === 0 && k !== CACHE; });
    return Promise.all(old.map(function (k) {
      return caches.open(k).then(function (oc) {
        return oc.keys().then(function (reqs) {
          return caches.open(CACHE).then(function (nc) {
            return Promise.all(reqs.map(function (r) {
              return nc.match(r).then(function (have) { return have ? null : oc.match(r).then(function (res) { return res && nc.put(r, res); }); });
            }));
          });
        });
      }).then(function () { return caches.delete(k); });
    }));
  }).then(function () { return self.clients.claim(); }));
});

function save(req, res) {
  if (res && (res.ok || res.type === 'opaque')) {
    var copy = res.clone();
    caches.open(CACHE).then(function (c) { c.put(req, copy); });
  }
  return res;
}
function saved(req) { return caches.match(req, { ignoreVary: true }); }

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || !/^https?:/.test(req.url)) return;
  var sameSite = new URL(req.url).origin === self.location.origin;

  if (!sameSite) {
    // CDN libraries and fonts: saved copy first, network otherwise
    e.respondWith(saved(req).then(function (hit) {
      return hit || fetch(req).then(function (res) { return save(req, res); });
    }));
    return;
  }

  var fromNet = fetch(req).then(function (res) { return save(req, res); });
  e.waitUntil(fromNet.catch(function () {}));   // let a slow download finish and be saved

  if (req.mode !== 'navigate') {
    e.respondWith(fromNet.catch(function () { return saved(req).then(function (hit) { return hit || Response.error(); }); }));
    return;
  }

  // pages: network, but give up waiting after PAGE_TIMEOUT if there is a saved copy
  e.respondWith(new Promise(function (resolve) {
    var done = false;
    function finish(res) { if (!done && res) { done = true; resolve(res); } }
    var timer = setTimeout(function () { saved(req).then(finish); }, PAGE_TIMEOUT);
    fromNet.then(function (res) { clearTimeout(timer); finish(res); }, function () {
      clearTimeout(timer);
      saved(req).then(function (hit) { return hit || caches.match('./index.html'); }).then(function (res) { finish(res || Response.error()); });
    });
  }));
});
