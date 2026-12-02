/* Rearview: IndexedDB checkpoint storage for resumable Gmail imports.
 *
 * Database: "rearview-sync-v1", object store: "state".
 * All operations degrade gracefully (returning null/false) when IndexedDB
 * is unavailable, blocked, or running in private/incognito storage mode.
 */

const DB_NAME = "rearview-sync-v1";
const DB_VERSION = 1;
const STORE_NAME = "state";
const CHECKPOINT_KEY = "gmail-import";

function openDb() {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined" || !indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        } catch {
          // Handled by onerror / subsequent transaction guard.
        }
      };
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function closeQuietly(db) {
  try {
    db.close();
  } catch {
    // Ignore close errors.
  }
}

/**
 * Persist an import checkpoint object in IndexedDB.
 * @param {object} state
 * @returns {Promise<boolean>}
 */
export async function saveCheckpoint(state) {
  if (!state || typeof state !== "object") return false;
  const db = await openDb();
  if (!db) return false;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      closeQuietly(db);
      resolve(ok);
    };
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const record = { ...state, savedAt: Date.now() };
      store.put(record, CHECKPOINT_KEY);
      tx.oncomplete = () => finish(true);
      tx.onerror = () => finish(false);
      tx.onabort = () => finish(false);
    } catch {
      finish(false);
    }
  });
}

/**
 * Load the previously saved Gmail import checkpoint, or null if none exists.
 * @returns {Promise<object | null>}
 */
async function readCheckpoint() {
  const db = await openDb();
  if (!db) return null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      closeQuietly(db);
      resolve(val);
    };
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(CHECKPOINT_KEY);
      req.onsuccess = () => finish(req.result || null);
      req.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

const MAX_AGE_MS = 48 * 60 * 60 * 1000;

/**
 * Read the saved checkpoint, deleting it instead when it is older than 48 hours.
 * @returns {Promise<object | null>}
 */
export async function loadCheckpoint() {
  const cp = await readCheckpoint();
  if (!cp) return null;
  if (!(Number(cp.savedAt) > 0) || Date.now() - Number(cp.savedAt) > MAX_AGE_MS) {
    await clearCheckpoint();
    return null;
  }
  return cp;
}

/**
 * Remove any stored Gmail import checkpoint from IndexedDB.
 * @returns {Promise<boolean>}
 */
export async function clearCheckpoint() {
  const db = await openDb();
  if (!db) return false;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      closeQuietly(db);
      resolve(ok);
    };
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.delete(CHECKPOINT_KEY);
      tx.oncomplete = () => finish(true);
      tx.onerror = () => finish(false);
      tx.onabort = () => finish(false);
    } catch {
      finish(false);
    }
  });
}
