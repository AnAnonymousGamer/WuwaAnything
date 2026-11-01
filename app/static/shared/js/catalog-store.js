(() => {
  'use strict';

  function stored(key, value) {
    return new Promise(resolve => {
      let db;
      const finish = result => { db?.close(); resolve(result); };
      try {
        const open = indexedDB.open('wuwa.catalog', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('catalogs');
        open.onerror = open.onblocked = () => finish(null);
        open.onsuccess = () => {
          db = open.result;
          db.onversionchange = () => db.close();
          try {
            const transaction = db.transaction('catalogs', value === undefined ? 'readonly' : 'readwrite');
            const store = transaction.objectStore('catalogs');
            const operation = value === undefined ? store.get(key) : value === null
              ? (key === undefined ? store.clear() : store.delete(key)) : store.put(value, key);
            transaction.oncomplete = () => finish(value === undefined ? operation.result : true);
            transaction.onerror = transaction.onabort = () => finish(null);
          } catch { finish(null); }
        };
      } catch { finish(null); }
    });
  }

  const ready = document.querySelector('meta[name="reload-data"]')?.content === 'true'
    ? stored(undefined, null) : Promise.resolve();

  async function load(key, version, revision, fetchCatalog, hasContent) {
    await ready;
    const cached = await stored(key);
    if (cached && cached.version === version && cached.revision === revision && hasContent(cached)) return cached;
    const catalog = await fetchCatalog();
    await stored(key, hasContent(catalog) ? catalog : null);
    return catalog;
  }

  window.CatalogCache = {load};
})();
