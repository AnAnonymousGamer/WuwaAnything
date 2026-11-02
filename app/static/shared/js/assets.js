(() => {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  const version = document.querySelector('meta[name="data-version"]').content;
  const revision = document.querySelector('meta[name="data-revision"]').content;
  const force = document.querySelector('meta[name="reload-data"]').content === 'true';
  (async () => {
    // A hard reload bypasses the worker, but does not clear its CacheStorage.
    if (force) {
      const prefix = 'wuwa.assets.' + (location.pathname.split('/')[1] || 'home') + '.';
      for (const key of await caches.keys()) if (key.startsWith(prefix)) await caches.delete(key);
    }
    let registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) registration = await navigator.serviceWorker.register('/cache-worker.js', {scope: '/', updateViaCache: 'none'});
    else if (force) await registration.update();
    const worker = registration.installing || registration.waiting;
    if (worker && worker.state !== 'activated' && worker.state !== 'redundant') {
      await new Promise(resolve => worker.addEventListener('statechange', () => {
        if (worker.state === 'activated' || worker.state === 'redundant') resolve();
      }));
    }
    registration = await navigator.serviceWorker.ready;
    registration.active.postMessage({type: 'data-version', version, revision});
  })().catch(() => {});
})();
