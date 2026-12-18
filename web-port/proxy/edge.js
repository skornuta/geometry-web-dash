// Cloudflare's own cache in front of the relay's big answers: a song, a sound
// or a level is fetched from its source once, and every later player is
// answered from the cache. Kept apart from worker.js so it can be tested with
// a stand-in cache.

/** how long each kind is kept, in seconds (songs and sounds never change; a level's creator can update it) */
export const EDGE_TTL = { "/song": 30 * 86400, "/sfx": 30 * 86400, level: 86400 };
/** how long a player's browser keeps one before asking again */
const BROWSER_TTL = { "/song": 7 * 86400, "/sfx": 7 * 86400 };

const keyFor = (path, id) => new Request(`https://relay.cache${path}?id=${id}`);

/**
 * Answer a /song or /sfx request from the cache, else through `make` and keep
 * the answer. The kept copy carries no caller's headers: `withCors` puts the
 * asker's own on each answer. `undefined` when the request is not one of these.
 * @param {Request} request
 * @param {{ cache: any, make: () => Promise<Response>, withCors: (h: Headers) => void, later: (p: Promise<any>) => void }} o
 */
export async function edgeAudio(request, o) {
  const url = new URL(request.url), path = url.pathname, id = url.searchParams.get("id") ?? "";
  if (request.method !== "GET" || !(path in BROWSER_TTL) || !/^\d{1,12}$/.test(id)) return undefined;
  const key = keyFor(path, id);
  const range = request.headers.get("Range");
  let hit;
  try { hit = await o.cache.match(range ? new Request(key, { headers: { Range: range } }) : key); } catch { hit = undefined; }
  if (hit) {
    const headers = new Headers(hit.headers);
    o.withCors(headers);
    headers.set("Cache-Control", `public, max-age=${BROWSER_TTL[path]}`);
    headers.set("X-Relay-Cache", "hit");
    return new Response(hit.body, { status: hit.status, headers });
  }
  const res = await o.make();
  // (a part of a file is passed on as it is: only whole files are kept)
  if (res.status !== 200 || range) return res;
  const keep = new Headers();
  for (const h of ["Content-Type", "Content-Length"]) { const v = res.headers.get(h); if (v) keep.set(h, v); }
  keep.set("Cache-Control", `public, max-age=${EDGE_TTL[path]}`);
  const [a, b] = res.body.tee();
  o.later(o.cache.put(key, new Response(a, { status: 200, headers: keep })).catch(() => {}));
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", `public, max-age=${BROWSER_TTL[path]}`);
  headers.set("X-Relay-Cache", "miss");
  return new Response(b, { status: 200, headers });
}

/**
 * The level server's answers for level downloads, kept in the cache and not in
 * the database: wraps the way to the level server (`ask`).
 * @param {(endpoint: string, fields: Record<string,string>) => Promise<string>} ask
 * @param {{ cache: any, later: (p: Promise<any>) => void }} o
 */
export function edgeLevels(ask, o) {
  const load = async (endpoint, fields) => {
    if (endpoint !== "downloadGJLevel22.php" || !/^\d{1,12}$/.test(fields.levelID ?? "")) return ask(endpoint, fields);
    const key = keyFor("/level", fields.levelID);
    try { const hit = await o.cache.match(key); if (hit) return await hit.text(); } catch { /* ask */ }
    const body = await ask(endpoint, fields);
    // "-1" is the server's "nothing": not worth keeping
    if (body.trim() !== "-1" && body.length > 100) {
      o.later(o.cache.put(key, new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": `public, max-age=${EDGE_TTL.level}` } })).catch(() => {}));
    }
    return body;
  };
  return (endpoint, fields) => {
    if (!o.pending) return load(endpoint, fields);
    const key = JSON.stringify([endpoint, fields]);
    const active = o.pending.get(key);
    if (active) return active;
    const result = load(endpoint, fields).finally(() => o.pending.delete(key));
    o.pending.set(key, result);
    o.later(result.catch(() => {}));
    return result;
  };
}
