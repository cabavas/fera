// db.js
const DB_NAME = 'treino-db';
const DB_VERSION = 1;

let dbPromise = null;

export function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains('exercises')) {
        const s = db.createObjectStore('exercises', { keyPath: 'id' });
        s.createIndex('nomeLower', 'nomeLower', { unique: true });
        s.createIndex('grupo', 'grupo');
        s.createIndex('criadoEm', 'criadoEm');
      }
      if (!db.objectStoreNames.contains('workouts')) {
        const s = db.createObjectStore('workouts', { keyPath: 'id' });
        s.createIndex('criadoEm', 'criadoEm');
      }
      if (!db.objectStoreNames.contains('sessions')) {
        const s = db.createObjectStore('sessions', { keyPath: 'id' });
        s.createIndex('data', 'data');
        s.createIndex('workoutId', 'workoutId');
      }
      if (!db.objectStoreNames.contains('bodyMetrics')) {
        const s = db.createObjectStore('bodyMetrics', { keyPath: 'id' });
        s.createIndex('data', 'data');
      }
      if (!db.objectStoreNames.contains('photos')) {
        const s = db.createObjectStore('photos', { keyPath: 'id' });
        s.createIndex('data', 'data');
        s.createIndex('pose', 'pose');
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

// Executa fn(store) dentro da MESMA transação (evita auto-commit prematuro)
async function tx(storeName, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    let req;
    try { req = fn(t.objectStore(storeName)); }
    catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const db = {
  getAll(storeName) { return tx(storeName, 'readonly', s => s.getAll()); },
  getById(storeName, id) { return tx(storeName, 'readonly', s => s.get(id)); },
  queryByIndex(storeName, indexName, value) {
    return tx(storeName, 'readonly', s => s.index(indexName).getAll(value));
  },
  count(storeName) { return tx(storeName, 'readonly', s => s.count()); },
  put(storeName, value) {
    if (!value || typeof value !== 'object') throw new Error('put: valor inválido');
    if (storeName !== 'settings' && !value.id) value.id = newId();
    return tx(storeName, 'readwrite', s => s.put(value));
  },
  del(storeName, id) { return tx(storeName, 'readwrite', s => s.delete(id)); },
  clear(storeName) { return tx(storeName, 'readwrite', s => s.clear()); },
};