// The online-levels relay: the only server-side code this project has.
//
// The Geometry Dash level server answers form POSTs that carry the game's
// shared secret and an empty User-Agent, and it sends no CORS headers — so a
// web page cannot talk to it. This relay makes exactly three kinds of request
// on the page's behalf and passes the answer back unchanged:
//
//   GET /search?q=<text>&page=<n>[&type=<n>][&diff=..][&len=..][&star=1]  -> getGJLevels21.php
//   GET /level?id=<levelID>                   -> downloadGJLevel22.php
//   GET /song?id=<songID>                     -> the song's audio, streamed
//   GET /sfx?id=<sfxID>                       -> a sound effect of the SFX library
//
// It is deliberately not a general proxy: the upstream hosts are fixed, ids
// must be numbers, and a song is only ever fetched from the two hosts the game
// itself downloads music from.
//
// `handle(request, opts)` uses only `fetch`/`Request`/`Response`, so the same
// file runs as a Cloudflare Worker (worker.js) and inside the Vite dev server.

const SERVER = "https://www.boomlings.com/database/";
/** the game client's own shared secret for level requests (public knowledge) */
const SECRET = "Wmfd2893gb7";
const SONG_HOSTS = new Set(["audio.ngfiles.com", "geometrydashfiles.b-cdn.net", "geometrydashcontent.b-cdn.net"]);
/**
 * search types the page may ask for: 0 text, 1 downloads, 2 likes, 3 trending,
 * 4 recent, 5 one user's levels (q = the user id), 6 featured, 7 magic,
 * 11 awarded, 16 hall of fame, 27 sent
 */
const SEARCH_TYPES = new Set(["0", "1", "2", "3", "4", "5", "6", "7", "11", "16", "27"]);
/** `diff`: comma list of -3 auto, -2 demon, -1 N/A, 1 easy .. 5 insane; `len`: 0 tiny .. 5 platformer */
const listOf = (v, re) => typeof v === "string" && v.length <= 24 && v.split(",").every((x) => re.test(x));

/** ask the level server itself; only works from an address it accepts (it refuses Cloudflare's) */
export async function post(endpoint, fields) {
  const body = new URLSearchParams({ gameVersion: "22", binaryVersion: "42", ...fields, secret: SECRET });
  const res = await fetch(SERVER + endpoint, {
    method: "POST",
    // the server rejects any real browser or library User-Agent
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "" },
    body: body.toString(),
  });
  const answer = await res.text();
  // a refusal from the server's front door (Cloudflare "error code: 1005" with a
  // 403, say) is not an answer: report it, so it is neither parsed nor cached
  if (!res.ok) throw new Error(`the level server answered ${res.status}: ${answer.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300)}`);
  return answer;
}

/** the level server's download answer for one level (accounts: the trusted copy a run is checked against) */
export const fetchLevelText = (id) => post("downloadGJLevel22.php", { levelID: String(id) });

const digits = (v, max = 12) => typeof v === "string" && v.length <= max && /^\d+$/.test(v);

export function cors(origin, allowed) {
  const ok = allowed.includes("*") || (origin && allowed.includes(origin));
  return {
    "Access-Control-Allow-Origin": allowed.includes("*") ? "*" : ok ? origin : allowed[0] ?? "null",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Vary": "Origin",
  };
}

const text = (body, status, headers, maxAge = 0) => new Response(body, {
  status,
  headers: { ...headers, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": maxAge ? `public, max-age=${maxAge}` : "no-store" },
});

/**
 * @param {Request} request
 * @param {{ allowedOrigins?: string[], prefix?: string, upstream?: (endpoint: string, fields: Record<string,string>) => Promise<string> }} [opts]
 *   upstream: how to reach the level server when this code cannot do it directly.
 *   allowedOrigins: who may call (default everyone). prefix: a path prefix to strip ("/gdproxy").
 * @returns {Promise<Response>}
 */
export async function handle(request, opts = {}) {
  const allowed = opts.allowedOrigins?.length ? opts.allowedOrigins : ["*"];
  const headers = cors(request.headers.get("Origin"), allowed);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "GET") return text("method not allowed", 405, headers);
  const origin = request.headers.get("Origin");
  if (!allowed.includes("*") && origin && !allowed.includes(origin)) return text("origin not allowed", 403, headers);

  const url = new URL(request.url);
  let path = url.pathname;
  if (opts.prefix && path.startsWith(opts.prefix)) path = path.slice(opts.prefix.length);
  const q = url.searchParams;

  const ask = opts.upstream ?? post;
  try {
    if (path === "/search") {
      const str = (q.get("q") ?? "").slice(0, 60);
      const page = q.get("page") ?? "0";
      const type = q.get("type") ?? "0";
      const diff = q.get("diff") || "-", len = q.get("len") || "-";
      const star = q.get("star") === "1" ? "1" : "0";
      if (!digits(page, 5) || !SEARCH_TYPES.has(type)
        || (diff !== "-" && !listOf(diff, /^(-[123]|[1-5])$/)) || (len !== "-" && !listOf(len, /^[0-5]$/))
        || (type === "5" && !digits(str))) return text("bad request", 400, headers);
      const form = {
        type, str, page, total: "0", diff, len, uncompleted: "0", onlyCompleted: "0",
        featured: "0", original: "0", twoPlayer: "0", coins: "0", epic: "0",
      };
      if (star === "1") form.star = "1";
      const body = await ask("getGJLevels21.php", form);
      return text(body, 200, headers, 300);
    }
    if (path === "/level") {
      const id = q.get("id");
      if (!digits(id)) return text("bad request", 400, headers);
      const body = await ask("downloadGJLevel22.php", { levelID: id });
      return text(body, 200, headers, 300);
    }
    if (path === "/song") {
      const id = q.get("id");
      if (!digits(id)) return text("bad request", 400, headers);
      // a failed lookup still leaves the library CDN to try
      const info = Number(id) > 10000000 ? "" : await ask("getGJSongInfo.php", { songID: id }).catch(() => "");
      const parts = info.split("~|~");
      const at = parts.indexOf("10");
      let link = at >= 0 && at % 2 === 0 ? decodeURIComponent(parts[at + 1] ?? "") : "";
      // library songs carry no link of their own: the game fetches them from its CDN by id
      if (!link) link = `https://geometrydashfiles.b-cdn.net/music/${id}.ogg`;
      let target;
      try { target = new URL(link); } catch { return text("song not found", 404, headers); }
      // older songs are listed with a plain-http link to the same host, which answers on https too
      if (target.protocol === "http:" && SONG_HOSTS.has(target.hostname)) target.protocol = "https:";
      if (target.protocol !== "https:" || !SONG_HOSTS.has(target.hostname)) return text("song host not allowed", 502, headers);
      const range = request.headers.get("Range");
      const audio = await fetch(target, { headers: range ? { Range: range } : {} });
      if (!audio.ok && audio.status !== 206) return text("song not found", 404, headers);
      const out = new Headers(headers);
      for (const h of ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"]) {
        const v = audio.headers.get(h);
        if (v) out.set(h, v);
      }
      out.set("Cache-Control", "public, max-age=86400");
      return new Response(audio.body, { status: audio.status, headers: out });
    }
    if (path === "/sfx") {
      // a sound effect of the game's SFX library, which it fetches from its CDN by id
      const id = q.get("id");
      if (!digits(id)) return text("bad request", 400, headers);
      const audio = await fetch(`https://geometrydashfiles.b-cdn.net/sfx/s${id}.ogg`);
      if (!audio.ok) return text("sound not found", 404, headers);
      const out = new Headers(headers);
      for (const h of ["Content-Type", "Content-Length"]) {
        const v = audio.headers.get(h);
        if (v) out.set(h, v);
      }
      out.set("Cache-Control", "public, max-age=86400");
      return new Response(audio.body, { status: 200, headers: out });
    }
  } catch (e) {
    return text(`relay error: ${String(e && e.message ? e.message : e)}`, 502, headers);
  }
  return text("not found", 404, headers);
}
