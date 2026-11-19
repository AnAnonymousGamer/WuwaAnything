'use strict';
const PREFIX = 'wuwa.assets.';
const PAGES = new Set(['/', '/trophy', '/endstate-matrix', '/resonator-convene/history', '/resonator-convene/countdown', '/resonator-convene/up-count']);
const active = new Map();
const scopeOf = url => new URL(url).pathname.split('/')[1] || 'home';

function useVersion(scope, version, revision, force = false) {
  if (!/^(?:\d+\.\d+)?$/.test(version) || !/^[a-f0-9]{64}$/.test(revision)) return Promise.resolve(null);
  const prefix = PREFIX + scope + '.';
  const name = prefix + (version || 'empty') + '.' + revision;
  const pending = (active.get(scope) || Promise.resolve()).then(async current => {
    if (force) await caches.delete(name);
    if (current === name && !force) return name;
    await caches.open(name);
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== name) await caches.delete(key);
    return name;
  }).catch(() => null);
  active.set(scope, pending);
  return pending;
}

function currentCache(scope) {
  if (!active.has(scope)) active.set(scope, caches.keys()
    .then(keys => keys.find(key => key.startsWith(PREFIX + scope + '.'))).catch(() => null));
  return active.get(scope);
}

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith(PREFIX)) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('message', event => {
  if (event.data?.type === 'data-version' && event.source?.url && PAGES.has(new URL(event.source.url).pathname)) {
    event.waitUntil(useVersion(scopeOf(event.source.url), event.data.version, event.data.revision));
  }
});

self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const response = await fetch(request);
      const version = response.headers.get('X-Data-Version');
      const revision = response.headers.get('X-Data-Revision');
      if (response.ok && !response.redirected && PAGES.has(url.pathname) && version !== null) {
        await useVersion(scopeOf(url.href), version, revision, response.headers.get('X-Reload-Data') === 'true');
      }
      return response;
    })());
    return;
  }
  if (!url.pathname.startsWith('/static/') && !url.pathname.startsWith('/images/')) return;
  event.respondWith((async () => {
    const client = await self.clients.get(event.clientId);
    if (!client || !PAGES.has(new URL(client.url).pathname)) return fetch(request);
    const name = await currentCache(scopeOf(client.url));
    if (!name) return fetch(request);
    let cache;
    try {
      cache = await caches.open(name);
      const cached = await cache.match(request);
      if (cached) return cached;
    } catch { return fetch(request); }
    const response = await fetch(request, {cache: 'no-store'});
    if (response.ok && !response.redirected) {
      try { await cache.put(request, response.clone()); } catch {}
    }
    return response;
  })());
});
