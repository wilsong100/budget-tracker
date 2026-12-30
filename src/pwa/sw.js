// Lets the installed app open with no signal. It only ever holds the app's own files: the budget
// lives in IndexedDB and never passes through here. The origin is shared with the rest of the
// site, so every cache is prefixed and nothing outside /budget-planner/ is touched.
const PREFIX = 'budget-planner-';
const SHELL = PREFIX + '__VERSION__';
const FONTS = PREFIX + 'fonts';
const FILES = __FILES__;
const PAGE = FILES[0];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  // A new version waits until the app is closed, so a screen in use is never swapped under you.
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(PREFIX) && k !== SHELL && k !== FONTS)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(font(request));
  } else if (url.origin === self.location.origin) {
    const isPage = request.mode === 'navigate' && url.pathname === PAGE;
    if (isPage || FILES.includes(url.pathname)) {
      event.respondWith(shell(isPage ? PAGE : url.pathname, request));
    }
  }
});

async function shell(key, request) {
  const cache = await caches.open(SHELL);
  return (await cache.match(key, { ignoreVary: true })) ?? fetch(request);
}

async function font(request) {
  const cache = await caches.open(FONTS);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') await cache.put(request, response.clone());
  return response;
}
