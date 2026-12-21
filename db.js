// Minimal IndexedDB storage: hotels and photos (photos as JPEG Blobs).
const DB = (() => {
  let dbp;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('mapa-hoteli', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('hotels')) d.createObjectStore('hotels', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      const r = fn(s);
      if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
    });
  }
  return {
    allHotels: () => tx('hotels', 'readonly', s => s.getAll()),
    putHotel: h => tx('hotels', 'readwrite', s => s.put(h)),
    delHotel: id => tx('hotels', 'readwrite', s => s.delete(id)),
    getPhoto: id => tx('photos', 'readonly', s => s.get(id)),
    putPhoto: p => tx('photos', 'readwrite', s => s.put(p)),
    delPhoto: id => tx('photos', 'readwrite', s => s.delete(id)),
  };
})();
