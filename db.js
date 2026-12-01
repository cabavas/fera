// db.js
const DB_NAME = 'treino-db';
const DB_VERSION = 1;

export const STORES = ['exercises', 'workouts', 'sessions', 'bodyMetrics', 'photos', 'settings'];

/** Converte erros do IndexedDB em mensagens legíveis (usadas pelo toast global). */
export function friendlyDbError(err) {
  const name = err?.name || '';
  if (name === 'QuotaExceededError') return 'Armazenamento cheio. Exclua fotos antigas ou exporte e limpe os dados.';
  if (name === 'ConstraintError') return 'Já existe um registro com esse valor.';
  if (name === 'VersionError') return 'Versão do banco incompatível. Recarregue o app.';
  if (name === 'InvalidStateError') return 'Banco de dados indisponível. Recarregue o app.';
  return 'Erro ao acessar os dados do dispositivo.';
}

function tagDbError(err) {
  const e = err instanceof Error ? err : new Error(String(err?.message || err || 'IndexedDB'));
  if (err?.name && !e.name) e.name = err.name;
  e.isDbError = true;
  e.userMessage = friendlyDbError(err);
  console.error('[db]', err);
  return e;
}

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
    req.onerror = () => { dbPromise = null; reject(tagDbError(req.error)); };
    req.onblocked = () => console.warn('[db] abertura bloqueada por outra aba');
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
    catch (e) { reject(tagDbError(e)); return; }
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(tagDbError(t.error));
    t.onabort = () => reject(tagDbError(t.error));
  });
}

/** Transação única sobre várias stores (tudo ou nada). */
async function multiTx(storeNames, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeNames, mode);
    try { fn(name => t.objectStore(name)); }
    catch (e) { try { t.abort(); } catch {} reject(tagDbError(e)); return; }
    t.oncomplete = () => resolve();
    t.onerror = () => reject(tagDbError(t.error));
    t.onabort = () => reject(tagDbError(t.error));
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

  /** Lê todas as stores: { exercises: [...], ... }. */
  async dumpAll() {
    const out = {};
    for (const name of STORES) out[name] = await db.getAll(name);
    return out;
  },
  /** Substitui o conteúdo de todas as stores informadas, atomicamente. */
  replaceAll(data) {
    return multiTx(STORES, 'readwrite', get => {
      for (const name of STORES) {
        const s = get(name);
        s.clear();
        for (const row of data[name] || []) s.put(row);
      }
    });
  },
  /** Apaga tudo (mantém o schema). */
  clearAll() {
    return multiTx(STORES, 'readwrite', get => { for (const n of STORES) get(n).clear(); });
  },
};