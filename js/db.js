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

// Sincronización: los cambios de estos almacenes llevan la hora en que se hicieron
// (_m) y los borrados dejan una marca, para combinar los datos entre dispositivos.
const SYNCED = new Set(['routines', 'sessions', 'weights', 'exercises']);
const NEW_IDS = new Set(['routines', 'sessions']);
// Identificador único entre dispositivos (número, para no cambiar el resto de la app).
const uid = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);

function stamp(store, value, key) {
  const synced = SYNCED.has(store) || (store === 'kv' && key === 'settings');
  if (!synced || !value || typeof value !== 'object') return false;
  if (NEW_IDS.has(store) && value.id == null) value.id = uid();
  value._m = Date.now();
  return true;
}

async function addTombs(store, keys) {
  if (!keys.length) return;
  const d = await openDB();
  const tx = d.transaction('kv', 'readwrite');
  const finished = done(tx);
  const os = tx.objectStore('kv');
  const tomb = (await asPromise(os.get('tomb'))) || {};
  const now = Date.now();
  for (const k of keys) tomb[`${store}:${k}`] = now;
  os.put(tomb, 'tomb');
  await finished;
}

const changed = () => {
  if (typeof db.onChange === 'function') db.onChange();
};

export const db = {
  onChange: null,

  async get(store, key) {
    const d = await openDB();
    return asPromise(d.transaction(store).objectStore(store).get(key));
  },

  async all(store) {
    const d = await openDB();
    return asPromise(d.transaction(store).objectStore(store).getAll());
  },

  async put(store, value, key) {
    const synced = stamp(store, value, key);
    const d = await openDB();
    const tx = d.transaction(store, 'readwrite');
    const finished = done(tx);
    const os = tx.objectStore(store);
    const id = await asPromise(key === undefined ? os.put(value) : os.put(value, key));
    await finished;
    if (synced) changed();
    return id;
  },

  async del(store, key) {
    const d = await openDB();
    const tx = d.transaction(store, 'readwrite');
    const finished = done(tx);
    tx.objectStore(store).delete(key);
    await finished;
    if (SYNCED.has(store)) {
      await addTombs(store, [key]);
      changed();
    }
  },

  async clear(store) {
    const d = await openDB();
    const keys = SYNCED.has(store) ? await asPromise(d.transaction(store).objectStore(store).getAllKeys()) : [];
    const tx = d.transaction(store, 'readwrite');
    const finished = done(tx);
    tx.objectStore(store).clear();
    await finished;
    if (SYNCED.has(store)) {
      await addTombs(store, keys);
      changed();
    }
  },

  async bulkPut(store, values) {
    let synced = false;
    for (const v of values) synced = stamp(store, v) || synced;
    const d = await openDB();
    const tx = d.transaction(store, 'readwrite');
    const finished = done(tx);
    const os = tx.objectStore(store);
    for (const v of values) os.put(v);
    await finished;
    if (synced) changed();
  },

  // Para la sincronización: guarda tal cual, sin marcas nuevas.
  async rawPut(store, value, key) {
    const d = await openDB();
    const tx = d.transaction(store, 'readwrite');
    const finished = done(tx);
    const os = tx.objectStore(store);
    if (key === undefined) os.put(value);
    else os.put(value, key);
    await finished;
  },

  // Para la sincronización: escribe y borra tal cual, sin marcas nuevas.
  async apply(store, puts, dels, { clearFirst = false } = {}) {
    const d = await openDB();
    const tx = d.transaction(store, 'readwrite');
    const finished = done(tx);
    const os = tx.objectStore(store);
    if (clearFirst) os.clear();
    for (const k of dels) os.delete(k);
    for (const v of puts) os.put(v);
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
    const prev = new Map(current.map((e) => [e.id, e]));
    for (const e of current) {
      if (e.source !== 'custom' && !keep.has(e.id)) os.delete(e.id);
    }
    for (const e of newList) {
      const old = prev.get(e.id);
      if (old) {
        if (old.userImage) e.userImage = old.userImage; // conservar tus fotos
        if (old._m) e._m = old._m;
        if (old.load) e.load = old.load; // con peso o solo repeticiones
        if (old.descEs && old.description === e.description) e.descEs = old.descEs; // traducción ya hecha
        if (old.nameTr) {
          e.nameTr = true;
          if (old.nameEn && old.nameEn === (e.nameEn || e.name)) e.name = old.name;
        }
        if (old.nameEsPlan) {
          e.name = old.nameEsPlan; // conservar el nombre en español del plan
          e.nameEsPlan = old.nameEsPlan;
        }
      }
      os.put(e);
    }
    await finished;
  },
};
