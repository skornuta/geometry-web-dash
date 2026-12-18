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
  /** a level's custom song, the audio file as downloaded */
  putSong(songId: number, audio: Blob): Promise<void>;
  getSong(songId: number): Promise<Blob | undefined>;
  deleteSong(songId: number): Promise<void>;
}

/** a backend that lives in memory: tests, and browsers that refuse IndexedDB */
export function memoryBackend(): SavedBackend {
  const m = new Map<number, SavedLevel>();
  const songs = new Map<number, Blob>();
  return {
    putSong: async (id, audio) => { songs.set(id, audio); },
    getSong: async (id) => songs.get(id),
    deleteSong: async (id) => { songs.delete(id); },
    put: async (rec) => { m.set(rec.id, rec); },
    get: async (id) => m.get(id),
    delete: async (id) => { m.delete(id); },
    all: async () => [...m.values()],
  };
}

const DB = "gd-web-saved", STORE = "levels", SONGS = "songs";

function idbBackend(): SavedBackend {
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(SONGS)) db.createObjectStore(SONGS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, name = STORE) => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(name, mode).objectStore(name));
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
    putSong: async (id, audio) => { await run("readwrite", (s) => s.put(audio, id), SONGS); },
    getSong: (id) => run<Blob | undefined>("readonly", (s) => s.get(id), SONGS),
    deleteSong: async (id) => { await run("readwrite", (s) => s.delete(id), SONGS); },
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

/** forget a level, and its song unless another saved level uses the same one */
export async function deleteSaved(id: number): Promise<void> {
  const rec = await store().get(id);
  await store().delete(id);
  const song = rec?.custom.customSongId;
  if (!song) return;
  const shared = (await store().all()).some((s) => s.custom.customSongId === song);
  if (!shared) await store().deleteSong(song);
}

/** the biggest song kept: a few are over 20 MB, and a browser's storage is not endless */
export const MAX_SONG_BYTES = 40 * 1024 * 1024;

const activeSongs = new Map<string, Promise<Blob>>();

async function downloadSong(url: string) {
  const active = activeSongs.get(url);
  if (active) return active;
  const song = fetch(url).then(res => {
    if (!res.ok) throw new Error(`song ${res.status}`);
    return res.blob();
  }).finally(() => activeSongs.delete(url));
  activeSongs.set(url, song);
  return song;
}

/**
 * A saved level's custom song, as something `<audio>` or `fetch` can read.
 * The kept copy is used when there is one; otherwise the song is downloaded
 * and — if the level is saved — kept for next time. `undefined` when there is
 * neither a kept copy nor a download.
 */
export async function savedSongUrl(
  songId: number, remote: string, levelId: number | undefined,
  fetchSong: (url: string) => Promise<Blob> = downloadSong,
): Promise<string | undefined> {
  const kept = await store().getSong(songId).catch(() => undefined);
  if (kept) return URL.createObjectURL(kept);
  let audio: Blob;
  try { audio = await fetchSong(remote); } catch { return undefined; }
  const saved = levelId !== undefined && !!(await store().get(levelId).catch(() => undefined));
  if (saved && audio.size <= MAX_SONG_BYTES) await store().putSong(songId, audio).catch(() => {});
  return URL.createObjectURL(audio);
}
