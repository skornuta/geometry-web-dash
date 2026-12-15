// Songs and sounds fetched through the relay are kept on the device (the
// browser's Cache Storage), so each is downloaded once per player and not once
// per visit. Only the relay's /song and /sfx answers are kept: the game's own
// files are the HTTP cache's business.

const NAME = "gw-audio-v1";
/** localStorage: url -> [last used (ms), bytes] */
const INDEX = "gw-audio-index";
/** what is kept in all; the least recently used go first */
export const MAX_KEPT_BYTES = 600 * 1024 * 1024;
const KEPT = /\/(song|sfx)\?id=\d+$/;

type Index = Record<string, [number, number]>;
const readIndex = (): Index => { try { return JSON.parse(localStorage.getItem(INDEX) ?? "{}") as Index; } catch { return {}; } };
const writeIndex = (ix: Index) => { try { localStorage.setItem(INDEX, JSON.stringify(ix)); } catch { /* not kept track of */ } };

/** which urls to drop so the rest fit in `max` bytes: the least recently used first */
export function overBudget(ix: Index, max: number): string[] {
  let total = Object.values(ix).reduce((n, v) => n + v[1], 0);
  const out: string[] = [];
  for (const [url, v] of Object.entries(ix).sort((a, b) => a[1][0] - b[1][0])) {
    if (total <= max) break;
    total -= v[1]; out.push(url);
  }
  return out;
}

/** `fetch`, answered from the device for a relay song or sound that was fetched before */
export async function keptFetch(url: string): Promise<Response> {
  if (!KEPT.test(url) || typeof caches === "undefined") return fetch(url);
  let store: Cache;
  try { store = await caches.open(NAME); } catch { return fetch(url); }
  const hit = await store.match(url).catch(() => undefined);
  if (hit) {
    const ix = readIndex();
    if (ix[url]) { ix[url][0] = Date.now(); writeIndex(ix); }
    return hit;
  }
  const res = await fetch(url);
  if (res.status === 200 && /audio|octet-stream|ogg|mpeg/.test(res.headers.get("Content-Type") ?? "")) {
    const copy = res.clone();
    // (kept once the whole file is in; a failure here only means it is fetched again next time)
    void (async () => {
      try {
        const body = await copy.blob();
        await store.put(url, new Response(body, { headers: { "Content-Type": copy.headers.get("Content-Type") ?? "audio/mpeg" } }));
        const ix = readIndex();
        ix[url] = [Date.now(), body.size];
        for (const old of overBudget(ix, MAX_KEPT_BYTES)) { delete ix[old]; await store.delete(old); }
        writeIndex(ix);
      } catch {
        // out of room: make some, for the next one
        try { const ix = readIndex(); for (const old of overBudget(ix, MAX_KEPT_BYTES / 2)) { delete ix[old]; await store.delete(old); } writeIndex(ix); } catch { /* nothing kept */ }
      }
    })();
  }
  return res;
}
