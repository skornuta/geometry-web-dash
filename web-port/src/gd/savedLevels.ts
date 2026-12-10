// Saved Levels: every online level that has been opened to play is kept, so it
// can be replayed from the Saved list with the level server unreachable.
//
// A level string runs to hundreds of kilobytes, far too much for the
// `gd-web-save` localStorage blob, so the copies live in IndexedDB, one record
// per level id. Progress stays where it was (`gd/onlineProgress.ts`).

import type { CustomLevel } from "./gmd.ts";
import type { OnlineLevel } from "./online.ts";

export interface SavedLevel {
  id: number;
  /** the search row it was opened from: name, author, difficulty, song */
  level: OnlineLevel;
  /** the download, as the play scene takes it */
  custom: CustomLevel;
  /** when it was last saved, ms since the epoch */
  savedAt: number;
}

/** where the records are kept; the browser's is IndexedDB */
export interface SavedBackend {
  put(rec: SavedLevel): Promise<void>;
  get(id: number): Promise<SavedLevel | undefined>;
  delete(id: number): Promise<void>;
  all(): Promise<SavedLevel[]>;
}

/** a backend that lives in memory: tests, and browsers that refuse IndexedDB */
export function memoryBackend(): SavedBackend {
  const m = new Map<number, SavedLevel>();
  return {
    put: async (rec) => { m.set(rec.id, rec); },
    get: async (id) => m.get(id),
    delete: async (id) => { m.delete(id); },
    all: async () => [...m.values()],
  };
}

const DB = "gd-web-saved", STORE = "levels";

function idbBackend(): SavedBackend {
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "id" }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  };
  return {
    put: async (rec) => { await run("readwrite", (s) => s.put(rec)); },
    get: (id) => run<SavedLevel | undefined>("readonly", (s) => s.get(id)),
    delete: async (id) => { await run("readwrite", (s) => s.delete(id)); },
    all: () => run<SavedLevel[]>("readonly", (s) => s.getAll()),
  };
}

let backend: SavedBackend | undefined;
/** swap the backend (tests) */
export function setSavedBackend(b: SavedBackend | undefined) { backend = b; }
const store = (): SavedBackend =>
  backend ??= typeof indexedDB === "undefined" ? memoryBackend() : idbBackend();

/** keep a level (again): the newest download replaces the old copy */
export async function saveLevel(level: OnlineLevel, custom: CustomLevel, now = Date.now()): Promise<void> {
  await store().put({ id: level.id, level, custom: { ...custom, name: level.name }, savedAt: now });
}

/** the saved levels, the most recently saved first */
export async function listSaved(): Promise<SavedLevel[]> {
  return (await store().all()).sort((a, b) => b.savedAt - a.savedAt || a.id - b.id);
}

export async function getSaved(id: number): Promise<SavedLevel | undefined> {
  return store().get(id);
}

export async function deleteSaved(id: number): Promise<void> {
  await store().delete(id);
}
