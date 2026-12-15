// Jukebox: a player's own replacement songs, after the Geode mod of that name.
//
// A level asks for a song by id. The mod keeps, per id, a list of other audio
// files ("NONGs", not-on-Newgrounds songs) and plays the chosen one in the
// original's place, with an optional start offset. Here the files are ones the
// player picks from their own device; they stay in this browser (IndexedDB)
// and are never uploaded. The mod's ids: a custom song's own id, and minus the
// level number for one of the game's own tracks (Stereo Madness is -1).
//
// The mod's song index is Song File Hub's (`sfh-index.min.json`, 40,000 hosted
// songs keyed by a unique id, each naming the song ids it replaces and the
// levels it is verified for). A hosted song is downloaded once and then kept
// like a local one. The mod's second index lists YouTube videos, which the mod
// itself no longer downloads.

export interface Nong {
  id: number;
  /** the song id it replaces */
  song: number;
  name: string;
  artist: string;
  /** where in the file the level's music begins, ms */
  offsetMs: number;
  audio: Blob;
  /** the index it came from ("Song File Hub"); a local file has none */
  source?: string;
  /** its unique id in that index */
  indexId?: string;
  /** the levels the index lists it as verified for */
  verifiedLevels?: number[];
}

/** a song an index offers for a song id, not downloaded yet */
export interface HostedNong {
  key: string;
  song: number;
  name: string;
  artist: string;
  offsetMs: number;
  url: string;
  source: string;
  verifiedLevels: number[];
}

/** where the files are kept; the browser's is IndexedDB */
export interface JukeboxBackend {
  add(n: Omit<Nong, "id">): Promise<number>;
  get(id: number): Promise<Nong | undefined>;
  delete(id: number): Promise<void>;
  all(): Promise<Nong[]>;
}

export function memoryJukebox(): JukeboxBackend {
  const m = new Map<number, Nong>();
  let next = 1;
  return {
    add: async (n) => { const id = next++; m.set(id, { ...n, id }); return id; },
    get: async (id) => m.get(id),
    delete: async (id) => { m.delete(id); },
    all: async () => [...m.values()],
  };
}

const DB = "gd-web-jukebox", STORE = "nongs";

function idbJukebox(): JukeboxBackend {
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const req = f(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  };
  return {
    add: async (n) => Number(await run("readwrite", (s) => s.add(n))),
    get: (id) => run("readonly", (s) => s.get(id) as IDBRequest<Nong | undefined>),
    delete: async (id) => { await run("readwrite", (s) => s.delete(id)); },
    all: () => run("readonly", (s) => s.getAll() as IDBRequest<Nong[]>),
  };
}

let backend: JukeboxBackend | null = null;
const store = () => backend ??= typeof indexedDB === "undefined" ? memoryJukebox() : idbJukebox();
/** tests: use this store (and forget the chosen songs) */
export function setJukeboxBackend(b: JukeboxBackend | null) { backend = b; chosen = null; memChosen = {}; }

// which file plays for each song id: { "<song id>": nong id }
const ACTIVE_KEY = "gd-jukebox-active";
let chosen: Record<string, number> | null = null;
let memChosen: Record<string, number> = {};
function active(): Record<string, number> {
  if (chosen) return chosen;
  try { chosen = JSON.parse(globalThis.localStorage?.getItem(ACTIVE_KEY) ?? "null") ?? memChosen; }
  catch { chosen = memChosen; }
  return chosen!;
}
function keep() {
  memChosen = active();
  try { globalThis.localStorage?.setItem(ACTIVE_KEY, JSON.stringify(memChosen)); } catch { /* storage off */ }
}

/** the song id the mod files a level's music under */
export function jukeboxSongId(customSongId: number | undefined, officialLevel: number | undefined): number | null {
  if (customSongId) return customSongId;
  return officialLevel ? -officialLevel : null;
}

export async function nongsFor(song: number): Promise<Nong[]> {
  return (await store().all()).filter((n) => n.song === song).sort((a, b) => a.id - b.id);
}

export function activeNongId(song: number): number | null {
  return active()[String(song)] ?? null;
}

/** play this file for the song; `null` goes back to the original */
export function setActiveNong(song: number, id: number | null) {
  const a = active();
  if (id === null) delete a[String(song)]; else a[String(song)] = id;
  keep();
}

/** add a file to a song's list and make it the one that plays */
export async function addNong(n: Omit<Nong, "id">): Promise<number> {
  const id = await store().add({ ...n, name: n.name.trim() || "Untitled", artist: n.artist.trim(),
    offsetMs: Number.isFinite(n.offsetMs) ? n.offsetMs : 0 });
  setActiveNong(n.song, id);
  return id;
}

export async function removeNong(id: number): Promise<void> {
  const n = await store().get(id);
  await store().delete(id);
  if (n && activeNongId(n.song) === id) setActiveNong(n.song, null);
}

export interface NongPlay { url: string; offset: number; name: string }
const urls = new Map<number, string>();

/** the chosen file for a song, as something the audio engine can load */
export async function activeNong(song: number | null): Promise<NongPlay | null> {
  if (song === null) return null;
  const id = activeNongId(song);
  if (id === null) return null;
  const n = await store().get(id).catch(() => undefined);
  if (!n || n.song !== song) return null;
  let url = urls.get(id);
  if (!url) urls.set(id, url = URL.createObjectURL(n.audio));
  return { url, offset: n.offsetMs / 1000, name: n.name };
}

/** every song id with a chosen file, for a level's Song triggers */
export async function activeNongs(): Promise<Map<number, NongPlay>> {
  const out = new Map<number, NongPlay>();
  for (const k of Object.keys(active())) {
    const p = await activeNong(Number(k));
    if (p) out.set(Number(k), p);
  }
  return out;
}

/** how many song ids have a stored song (the popup's footer) */
export async function storedSongCount(): Promise<number> {
  return new Set((await store().all()).map((n) => n.song)).size;
}

// --- the hosted index ---
export const SFH_INDEX = "https://raw.githubusercontent.com/FlafyDev/auto-nong-indexes/v2/sfh-index.min.json";

interface IndexFile {
  name?: string;
  nongs?: { hosted?: Record<string, {
    name?: string; artist?: string; startOffset?: number; url?: string; songs?: number[]; verifiedLevelIDs?: number[];
  }> };
}

/** an index file's hosted songs, by the song id each replaces */
export function parseIndex(file: IndexFile): Map<number, HostedNong[]> {
  const out = new Map<number, HostedNong[]>();
  const source = file.name || "Index";
  for (const [key, e] of Object.entries(file.nongs?.hosted ?? {})) {
    if (!e || typeof e.url !== "string" || !/^https:\/\//.test(e.url)) continue;
    for (const song of e.songs ?? []) {
      const h: HostedNong = {
        key, song, name: e.name || "Untitled", artist: e.artist ?? "", offsetMs: Number(e.startOffset) || 0,
        url: e.url, source, verifiedLevels: Array.isArray(e.verifiedLevelIDs) ? e.verifiedLevelIDs : [],
      };
      const list = out.get(song);
      if (list) list.push(h); else out.set(song, [h]);
    }
  }
  return out;
}

let index: Promise<Map<number, HostedNong[]>> | null = null;
/** tests: use this index in the network one's place */
export function setJukeboxIndex(m: Map<number, HostedNong[]> | null) { index = m ? Promise.resolve(m) : null; }

/**
 * The index, fetched once a visit. It is 10 MB, so the browser's own copy is
 * reused for a day (the Cache API, where there is one).
 */
function loadIndex(): Promise<Map<number, HostedNong[]>> {
  return index ??= (async () => {
    const DAY = 86400000, STAMP = "gd-jukebox-index-at";
    const cache = await globalThis.caches?.open("gd-jukebox-index").catch(() => undefined);
    let at = 0;
    try { at = Number(globalThis.localStorage?.getItem(STAMP)) || 0; } catch { /* storage off */ }
    let res = Date.now() - at < DAY ? await cache?.match(SFH_INDEX) : undefined;
    if (!res) {
      try {
        res = await fetch(SFH_INDEX);
        if (!res.ok) throw new Error(`index ${res.status}`);
        await cache?.put(SFH_INDEX, res.clone()).catch(() => {});
        try { globalThis.localStorage?.setItem(STAMP, String(Date.now())); } catch { /* storage off */ }
      } catch (e) {
        // offline: an old copy is better than none
        res = await cache?.match(SFH_INDEX);
        if (!res) throw e;
      }
    }
    return parseIndex(await res.json() as IndexFile);
  })().catch((e) => { index = null; throw e; });
}

/** the index's songs for a song id: the ones verified for a level first, then by name (the mod's order) */
export async function hostedNongs(song: number, levelId?: number): Promise<HostedNong[]> {
  const list = [...((await loadIndex()).get(song) ?? [])];
  const v = (h: HostedNong) => (levelId !== undefined && h.verifiedLevels.includes(levelId) ? 0 : 1);
  return list.sort((a, b) => v(a) - v(b) || a.name.localeCompare(b.name));
}

/** download a hosted song, keep it, and make it the one that plays (as the mod does) */
export async function downloadHosted(
  h: HostedNong,
  fetchAudio: (url: string) => Promise<Blob> = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`song ${res.status}`);
    return res.blob();
  },
): Promise<number> {
  const had = (await store().all()).find((n) => n.indexId === h.key && n.song === h.song);
  if (had) { setActiveNong(h.song, had.id); return had.id; }
  const audio = await fetchAudio(h.url);
  return addNong({ song: h.song, name: h.name, artist: h.artist, offsetMs: h.offsetMs, audio,
    source: h.source, indexId: h.key, verifiedLevels: h.verifiedLevels });
}

/** the chosen song's name, artist and size in megabytes, for the song panel's labels */
export async function activeNongInfo(song: number): Promise<{ name: string; artist: string; mb: number } | null> {
  const id = activeNongId(song);
  if (id === null) return null;
  const n = await store().get(id).catch(() => undefined);
  return n && n.song === song ? { name: n.name, artist: n.artist, mb: n.audio.size / 1048576 } : null;
}
