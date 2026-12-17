// The level server refuses every request that comes from Cloudflare, so a
// relay hosted there cannot ask it anything. This is the way round: a machine
// the server does accept (scripts/relay-host.mjs on a home connection) keeps
// one WebSocket open to this object, and the relay sends its questions down
// it. Answers are kept in the database, so what has been fetched once is still
// served while no host is connected.

/** the only questions the host is ever asked */
export const BRIDGE_ENDPOINTS = new Set(["getGJLevels21.php", "downloadGJLevel22.php", "getGJSongInfo.php"]);
const PART = 400_000; // characters a WebSocket message carries at most

export class Bridge {
  constructor(ctx) {
    this.ctx = ctx;
    this.waiting = new Map();
    this.n = 0;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  async fetch(request) {
    if (request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      for (const old of this.ctx.getWebSockets()) { try { old.close(1000, "replaced"); } catch { /* gone */ } }
      this.ctx.acceptWebSocket(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0], headers: { "Sec-WebSocket-Protocol": "gdbridge" } });
    }
    const socket = this.ctx.getWebSockets()[0];
    if (!socket) return new Response("no host", { status: 503 });
    const job = await request.json();
    const id = `${Date.now()}-${++this.n}`;
    const answer = new Promise((res, rej) => {
      const t = setTimeout(() => { this.waiting.delete(id); rej(new Error("the host did not answer")); }, 25000);
      this.waiting.set(id, { res, rej, t, parts: [] });
    });
    try {
      socket.send(JSON.stringify({ id, endpoint: job.endpoint, fields: job.fields }));
      return new Response(await answer);
    } catch (e) {
      return new Response(String(e.message ?? e), { status: 504 });
    }
  }
  webSocketMessage(_ws, message) {
    let m;
    try { m = JSON.parse(message); } catch { return; }
    const w = this.waiting.get(m.id);
    if (!w) return;
    if (m.error) { clearTimeout(w.t); this.waiting.delete(m.id); w.rej(new Error(m.error)); return; }
    w.parts.push(String(m.part ?? ""));
    if (m.last) { clearTimeout(w.t); this.waiting.delete(m.id); w.res(w.parts.join("")); }
  }
  webSocketClose() { /* the host reconnects by itself */ }
  webSocketError() { /* the host reconnects by itself */ }
}

/** how long an answer is served without asking again, in seconds */
const FRESH = { "getGJLevels21.php": 300, "downloadGJLevel22.php": 86400, "getGJSongInfo.php": 7 * 86400 };
const MAX_KEPT = 1_500_000; // a database row holds about 2 MB
/** how long a kept answer may serve as the fallback when the level server cannot be reached, in seconds */
const KEPT_FOR = { "getGJLevels21.php": 86400, "getGJSongInfo.php": 30 * 86400 };
/** level downloads are no longer kept here (edge.js keeps them): the old copies go, this many a clear-out */
const OLD_LEVELS_A_PRUNE = 150;
/** the pause before the one second try at the level server */
const RETRY_AFTER_MS = 500;
/** one save in this many clears out answers past their time */
const PRUNE_CHANCE = 1 / 40;
/** when the table is full, this many of the oldest answers go as well */
const PRUNE_OLDEST = 400;

/**
 * Drop kept answers past their time (`KEPT_FOR`); with `hard`, the oldest
 * `PRUNE_OLDEST` too. The table only ever held copies of the level server's answers.
 */
export async function prune(db, now, hard = false) {
  // key ranges ("x?" up to "x@") and the age come first, so the indexes are used, not the whole table
  for (const [endpoint, age] of Object.entries(KEPT_FOR)) {
    await db.prepare("DELETE FROM upstream WHERE fetched < ? AND key >= ? AND key < ?").bind(now - age, `${endpoint}?`, `${endpoint}@`).run();
  }
  await db.prepare("DELETE FROM upstream WHERE key IN (SELECT key FROM upstream WHERE key >= 'downloadGJLevel22.php?' AND key < 'downloadGJLevel22.php@' LIMIT ?)").bind(OLD_LEVELS_A_PRUNE).run();
  if (hard) {
    await db.prepare("DELETE FROM upstream WHERE key IN (SELECT key FROM upstream ORDER BY fetched LIMIT ?)").bind(PRUNE_OLDEST).run();
  }
}

/**
 * The relay's way to the level server on Cloudflare: a kept answer while it is
 * fresh, else the host, else the kept answer however old, else a refusal.
 * `skip` names questions whose answers are not kept here (they are kept elsewhere).
 * @param {{ db: any, bridge: { fetch: (r: Request) => Promise<Response> }, now?: () => number, skip?: Set<string>, wait?: (ms: number) => Promise<void>, random?: () => number }} o
 */
export function bridgedUpstream(o) {
  const now = o.now ?? (() => Math.floor(Date.now() / 1000));
  return async (endpoint, fields) => {
    if (!BRIDGE_ENDPOINTS.has(endpoint)) throw new Error("unknown question");
    const key = `${endpoint}?${new URLSearchParams(Object.entries(fields).sort()).toString()}`;
    const unkept = o.skip?.has(endpoint) ?? false;
    // a database that refuses (over its daily reads) leaves the level server still asked
    const kept = unkept ? null : await o.db.prepare("SELECT body, fetched FROM upstream WHERE key = ?").bind(key).first().catch(() => null);
    if (kept && now() - kept.fetched < FRESH[endpoint]) return kept.body;
    let problem = "";
    try {
      const askOnce = () => o.bridge.fetch(new Request("https://bridge/ask", { method: "POST", body: JSON.stringify({ endpoint, fields }) }));
      let res = await askOnce().catch((e) => new Response(String(e.message ?? e), { status: 599 }));
      // One bad answer is often a passing one (the level server turning a
      // request away, the way to it dropping): ask once more after a pause
      // before the player is told. "No host" is not worth a second try.
      if (!res.ok && res.status !== 503) {
        await (o.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(RETRY_AFTER_MS);
        res = await askOnce();
      }
      if (res.ok) {
        const body = await res.text();
        // "-1" is the server's "nothing": not worth keeping in place of a real answer
        if (!unkept && body.length <= MAX_KEPT && body.trim() !== "-1") {
          const keep = () => o.db.prepare("INSERT INTO upstream (key, body, fetched) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET body = excluded.body, fetched = excluded.fetched")
            .bind(key, body, now()).run();
          // Keeping the answer is a convenience: the person still gets it when the
          // table is full. A full table is cleared of its oldest answers and the
          // save tried once more; every so often old answers go anyway.
          try {
            if ((o.random ?? Math.random)() < PRUNE_CHANCE) await prune(o.db, now());
            await keep();
          } catch {
            try { await prune(o.db, now(), true); await keep(); } catch { /* served unkept */ }
          }
        }
        return body;
      }
      problem = res.status === 503 ? "online levels are offline right now" : await res.text();
    } catch (e) { problem = String(e.message ?? e); }
    if (kept) return kept.body;
    throw new Error(problem);
  };
}

/** does this request carry the admin key as its second WebSocket protocol? */
export function bridgeKeyOk(request, key) {
  const offered = (request.headers.get("Sec-WebSocket-Protocol") ?? "").split(",").map((s) => s.trim());
  const given = offered[1] ?? "";
  if (!key || offered[0] !== "gdbridge" || given.length !== key.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= given.charCodeAt(i) ^ key.charCodeAt(i);
  return diff === 0;
}

/** split an answer into the messages the host sends back */
export function answerParts(id, body) {
  const out = [];
  for (let i = 0; i === 0 || i < body.length; i += PART) out.push({ id, part: body.slice(i, i + PART), last: i + PART >= body.length });
  return out;
}
