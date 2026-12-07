// Pequeño envoltorio sobre IndexedDB (la base de datos del navegador).
// Todo lo que guarda la app vive aquí, dentro del celular.

const DB_NAME = 'serie';
const DB_VERSION = 2;
let dbPromise;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      const make = (name, opts) => {
        if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, opts);
      };
      make('exercises', { keyPath: 'id' });
      make('routines', { keyPath: 'id', autoIncrement: true });
      make('sessions', { keyPath: 'id', autoIncrement: true });
      make('kv'); // ajustes, entrenamiento en curso, etc.
      make('weights', { keyPath: 'date' }); // peso corporal, uno por día (versión 2)
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const asPromise = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const done = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

export const db = {
  async get(store, key) {
    const d = await openDB();
    return asPromise(d.transaction(store).objectStore(store).get(key));
  },

  async all(store) {
    const d = await openDB();
    return asPromise(d.transaction(store).objectStore(store).getAll());
  },

  async put(store, value, key) {
    const d = await openDB();
    const tx = d.transaction(store, 'readwrite');
    const finished = done(tx);
    const os = tx.objectStore(store);
    const id = await asPromise(key === undefined ? os.put(value) : os.put(value, key));
    await finished;
    return id;
  },

  async del(store, key) {
    const d = await openDB();
    const tx = d.transaction(store, 'readwrite');
    const finished = done(tx);
    tx.objectStore(store).delete(key);
    await finished;
  },

  async clear(store) {
    const d = await openDB();
    const tx = d.transaction(store, 'readwrite');
    const finished = done(tx);
    tx.objectStore(store).clear();
    await finished;
  },

  async bulkPut(store, values) {
    const d = await openDB();
    const tx = d.transaction(store, 'readwrite');
    const finished = done(tx);
    const os = tx.objectStore(store);
    for (const v of values) os.put(v);
    await finished;
  },

  // Reemplaza el catálogo descargado sin tocar los ejercicios propios del usuario.
  async syncWgerExercises(newList) {
    const d = await openDB();
    const tx = d.transaction('exercises', 'readwrite');
    const finished = done(tx);
    const os = tx.objectStore('exercises');
    const current = await asPromise(os.getAll());
    const keep = new Set(newList.map((e) => e.id));
    const photos = new Map(current.filter((e) => e.userImage).map((e) => [e.id, e.userImage]));
    const esNames = new Map(current.filter((e) => e.nameEsPlan).map((e) => [e.id, e.nameEsPlan]));
    for (const e of current) {
      if (e.source !== 'custom' && !keep.has(e.id)) os.delete(e.id);
    }
    for (const e of newList) {
      if (photos.has(e.id)) e.userImage = photos.get(e.id); // conservar tus fotos
      if (esNames.has(e.id) && e.name === e.nameEn) {
        e.name = esNames.get(e.id); // conservar el nombre en español del plan
        e.nameEsPlan = e.name;
      }
      os.put(e);
    }
    await finished;
  },
};
