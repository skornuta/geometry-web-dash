// Jukebox's song index (see `gd/jukebox.ts`): the file's format, and fetching
// it. Kept apart so a worker can load and hold it — it is 10 MB of JSON, and
// parsing that on the page's own thread froze the popup for a moment.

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

export const SFH_INDEX = "https://raw.githubusercontent.com/FlafyDev/auto-nong-indexes/v2/sfh-index.min.json";

export interface IndexFile {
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

/**
 * The index, from the network or the browser's own copy of it: the copy is
 * reused for a day (the Cache API, where there is one), and an old one is
 * better than none when the network is down.
 */
export async function fetchIndex(): Promise<Map<number, HostedNong[]>> {
  const DAY = 86400000, AT = "x-fetched-at";
  const cache = await globalThis.caches?.open("gd-jukebox-index").catch(() => undefined);
  const old = await cache?.match(SFH_INDEX).catch(() => undefined);
  let res = old && Date.now() - Number(old.headers.get(AT)) < DAY ? old : undefined;
  if (!res) {
    try {
      const got = await fetch(SFH_INDEX);
      if (!got.ok) throw new Error(`index ${got.status}`);
      const text = await got.text();
      await cache?.put(SFH_INDEX, new Response(text, { headers: { [AT]: String(Date.now()) } })).catch(() => {});
      return parseIndex(JSON.parse(text) as IndexFile);
    } catch (e) {
      if (!old) throw e;
      res = old;
    }
  }
  return parseIndex(await res.json() as IndexFile);
}
