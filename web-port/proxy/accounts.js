// Accounts and the leaderboard: the part of the relay that keeps data.
//
//   POST /account/register        { name, email, password }  -> { token, name }
//   POST /account/login           { name, password }         -> { token, name }
//   POST /account/logout          (Bearer token)
//   GET  /account/me              (Bearer token)             -> { name }
//   POST /account/reset/request   { name, email }            -> { ok } always
//   POST /account/reset/confirm   { token, password }        -> { ok }
//   POST /score                   (Bearer) { kind, id, events, steps } -> { percent, verified }
//   GET  /leaderboard                                        -> { players: [...] }
//   GET  /leaderboard/level?kind=main|online&id=<n>          -> { scores: [...] }
//   GET  /profile/search?q=<part of a name>                  -> { names: [...] }
//   GET  /admin/pending, POST /admin/verdict, POST /admin/ban, POST /admin/rename  (admin key)
//
// What is stored about a person: the name, a salted PBKDF2 hash of the
// password, and a keyed hash of the e-mail address. The address itself is
// never stored: a password reset asks for it again, and a mail is sent only if
// it hashes to the stored value. Session and reset tokens are stored hashed.
//
// A score is never taken on the player's word. The page sends the run's
// inputs; `deps.verify` replays them in the game's own simulation and the
// percentage it reaches is what is stored. Where no verifier runs inside the
// request (`deps.verify` absent), the run is kept as pending and an outside
// verifier settles it through the admin endpoints; pending runs are not shown.
//
// `db` is Cloudflare D1's interface: prepare(sql).bind(...).first()/all()/run().

import { nameKey, nameProblem } from "./names.js";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  email_hash TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  created INTEGER NOT NULL,
  banned INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS resets (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS scores (
  user_id INTEGER NOT NULL,
  level_key TEXT NOT NULL,
  percent INTEGER NOT NULL,
  verified INTEGER NOT NULL,
  stars INTEGER NOT NULL DEFAULT 0,
  rank INTEGER NOT NULL DEFAULT 0,
  level_name TEXT NOT NULL DEFAULT '',
  coins INTEGER NOT NULL DEFAULT 0,
  run TEXT,
  updated INTEGER NOT NULL,
  PRIMARY KEY (user_id, level_key)
);
CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, win INTEGER NOT NULL, count INTEGER NOT NULL);
-- what a profile shows that is not earned on the board: the player's icons
CREATE TABLE IF NOT EXISTS profiles (user_id INTEGER PRIMARY KEY, icons TEXT NOT NULL, updated INTEGER NOT NULL);
-- the account's backed-up save data (AccountLayer's Save and Load)
CREATE TABLE IF NOT EXISTS cloud (user_id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
-- the level server's answers, kept so they are served while no host is connected (bridge.js)
CREATE TABLE IF NOT EXISTS upstream (key TEXT PRIMARY KEY, body TEXT NOT NULL, fetched INTEGER NOT NULL);
-- indexes, so the board, a level's board, the waiting runs and the clear-out read only the rows they need
CREATE INDEX IF NOT EXISTS scores_done ON scores (user_id, rank, stars) WHERE verified = 1 AND percent = 100;
CREATE INDEX IF NOT EXISTS scores_level ON scores (level_key, verified, percent DESC);
CREATE INDEX IF NOT EXISTS scores_waiting ON scores (updated) WHERE verified = 0;
CREATE INDEX IF NOT EXISTS upstream_fetched ON upstream (fetched);
`;

/** changes to a database made before the table above had them; each may fail once it is applied */
export const MIGRATIONS = ["ALTER TABLE scores ADD COLUMN coins INTEGER NOT NULL DEFAULT 0"];

const SESSION_MS = 90 * 24 * 3600 * 1000;
const RESET_MS = 3600 * 1000;
const PBKDF2_ROUNDS = 100000; // the most a Worker's WebCrypto allows
/** per address, per ten minutes */
const LIMITS = { register: 5, login: 20, reset: 6, score: 120, cloud: 20 };
/** the most a cloud save may hold */
const MAX_CLOUD = 512 * 1024;
const MAX_BODY = 600 * 1024;
export const MAX_EVENTS = 40000;
/** ten minutes of play at 240 steps a second */
export const MAX_STEPS = 240 * 600;
/** how long one reading of the leaderboard is served */
const BOARD_MS = 60 * 1000;
/** each database's last reading of the board */
const boards = new WeakMap();

async function cachedBoard(db, key, now, load) {
  let entries = boards.get(db);
  if (!entries) boards.set(db, entries = new Map());
  const hit = entries.get(key);
  if (hit && now - hit.at < BOARD_MS) return hit.out;
  entries.delete(key);
  if (entries.size >= 64) entries.delete(entries.keys().next().value);
  const entry = { at: now, out: loadBoard(key, load) };
  entries.set(key, entry);
  try {
    entry.out = await entry.out;
    return entry.out;
  } catch (e) {
    if (entries.get(key) === entry) entries.delete(key);
    throw e;
  }
}

async function loadBoard(key, load) {
  const cache = globalThis.caches?.default;
  const url = "https://leaderboard.cache/" + key;
  const hit = cache ? await cache.match(url).catch(() => null) : null;
  if (hit) return hit.json();
  const out = await load();
  if (cache) await cache.put(url, new Response(JSON.stringify(out), { headers: { "Cache-Control": "max-age=60" } })).catch(() => {});
  return out;
}

async function readBoard(db) {
  const { results } = await db.prepare(
    `WITH leaders AS (
       SELECT u.id, u.name, SUM(s.stars) AS stars, MAX(s.rank) AS rank, COUNT(*) AS completed,
              SUM(CASE WHEN s.rank >= 10 THEN 1 ELSE 0 END) AS demons
       FROM scores s JOIN users u ON u.id = s.user_id
       WHERE s.verified = 1 AND s.percent = 100 AND u.banned = 0
       GROUP BY u.id ORDER BY stars DESC, rank DESC, completed DESC, u.id ASC LIMIT 100
     )
     SELECT l.*, p.icons,
       (SELECT level_name FROM scores WHERE user_id = l.id AND verified = 1 AND percent = 100
        ORDER BY rank DESC, stars DESC, updated ASC LIMIT 1) AS hardest,
       CASE WHEN l.rank >= 10 THEN (
         SELECT json_group_array(json_object('key', level_key, 'name', level_name)) FROM (
           SELECT level_key, level_name FROM scores
           WHERE user_id = l.id AND verified = 1 AND percent = 100 AND rank = l.rank
           ORDER BY updated ASC LIMIT 40
         )
       ) END AS tops
     FROM leaders l LEFT JOIN profiles p ON p.user_id = l.id
     ORDER BY l.stars DESC, l.rank DESC, l.completed DESC, l.id ASC`,
  ).bind().all();
  const players = results.map(r => {
    let icon = null;
    try {
      const k = r.icons ? JSON.parse(r.icons) : null;
      if (k) icon = { cube: k.cube, col1: k.col1, col2: k.col2, glow: k.glow === true };
    } catch {}
    return { name: r.name, stars: r.stars, completed: r.completed, demons: r.demons, hardest: r.hardest ?? "",
      hardestRank: RANK_NAMES[r.rank] ?? "", topDemons: r.tops ? JSON.parse(r.tops) : [], icon };
  });
  return { players };
}

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));

async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const salt = Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ROUNDS }, key, 256));
}
async function emailHash(email, pepper) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(email.trim().toLowerCase())));
}
/** compares every character whatever the first difference is */
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const emailOk = (e) => typeof e === "string" && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
// the game's own rule: 6 to 20 characters (AccountRegisterLayer: "Minimum 6", field limit 20)
const passwordProblem = (p) =>
  typeof p !== "string" || p.length < 6 ? "Passwords are at least 6 characters" : p.length > 20 ? "Passwords are at most 20 characters" : null;

class Refusal extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
/**
 * `code`, where there is one, is the game's own error number for the case, so
 * the page can show the game's message for it (`AccountRegisterLayer::updateLabel`,
 * `AccountLoginLayer::updateLabel`)
 */
const refuse = (status, message, code) => { throw new Refusal(status, message, code); };

function corsHeaders(request, allowed) {
  const origin = request.headers.get("Origin");
  const any = !allowed.length || allowed.includes("*");
  return {
    "Access-Control-Allow-Origin": any ? "*" : origin && allowed.includes(origin) ? origin : allowed[0],
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

async function readJson(request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) refuse(413, "That is too much data");
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === "object") return v;
  } catch { /* fall through */ }
  return refuse(400, "The request was not understood");
}

async function limit(db, action, request, now) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const key = `${action}:${ip}`, win = Math.floor(now / 600000);
  const row = await db.prepare("SELECT win, count FROM limits WHERE key = ?").bind(key).first();
  const count = row && row.win === win ? row.count + 1 : 1;
  if (count > LIMITS[action]) refuse(429, "Too many tries. Wait a few minutes");
  await db.prepare("INSERT INTO limits (key, win, count) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET win = excluded.win, count = excluded.count")
    .bind(key, win, count).run();
}

async function newSession(db, userId, now) {
  const token = randomHex(32);
  await db.prepare("INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)").bind(await sha256(token), userId, now + SESSION_MS).run();
  return token;
}

const bearer = (request) => {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("Authorization") ?? "");
  return m ? m[1] : null;
};
async function currentUser(db, request, now) {
  const token = bearer(request);
  if (!token) refuse(401, "Log in first");
  const row = await db.prepare(
    "SELECT u.id, u.name, u.banned, s.expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?",
  ).bind(await sha256(token)).first();
  if (!row || row.expires < now) refuse(401, "Log in again");
  if (row.banned) refuse(403, "This account is banned");
  return row;
}

function requireAdmin(request, env) {
  const key = request.headers.get("X-Admin-Key") ?? "";
  if (!env.ADMIN_KEY || !same(key, env.ADMIN_KEY)) refuse(403, "Not allowed");
}

/** hardest level beaten, as a word */
export const RANK_NAMES = ["", "Auto", "Easy", "Normal", "Hard", "Hard", "Harder", "Harder", "Insane", "Insane",
  "Easy Demon", "Medium Demon", "Hard Demon", "Insane Demon", "Extreme Demon"];

const levelKey = (kind, id) => `${kind === "main" ? "m" : "o"}${id}`;

/** keep the better of the stored score and this one */
async function storeScore(db, userId, key, s, now) {
  if (s.verified) boards.delete(db);
  const old = await db.prepare("SELECT percent, verified, coins FROM scores WHERE user_id = ? AND level_key = ?").bind(userId, key).first();
  // a later verified completion can add coins without beating the percentage
  if (old && old.verified && s.verified && (s.coins ?? 0) > old.coins) {
    await db.prepare("UPDATE scores SET coins = ? WHERE user_id = ? AND level_key = ?").bind(s.coins, userId, key).run();
  }
  // a verified score is only replaced by a better verified one; a pending one by any better run
  if (old && old.percent >= s.percent && (old.verified || !s.verified)) return;
  if (old && old.verified && !s.verified) {
    await db.prepare("UPDATE scores SET run = ? WHERE user_id = ? AND level_key = ? AND (run IS NULL OR COALESCE(json_extract(run, '$.percent'), 0) < ?)").bind(s.run ?? null, userId, key, s.percent).run();
    return;
  }
  const coins = Math.max(s.coins ?? 0, old?.verified ? old.coins : 0);
  await db.prepare(
    `INSERT INTO scores (user_id, level_key, percent, verified, stars, rank, level_name, coins, run, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, level_key) DO UPDATE SET percent = excluded.percent, verified = excluded.verified, stars = excluded.stars,
       rank = excluded.rank, level_name = excluded.level_name, coins = excluded.coins, run = excluded.run, updated = excluded.updated`,
  ).bind(userId, key, s.percent, s.verified ? 1 : 0, s.stars, s.rank, s.name, coins, s.run ?? null, now).run();
}

function cleanEvents(events) {
  if (!Array.isArray(events) || events.length > MAX_EVENTS) refuse(400, "That run cannot be read");
  let last = 0;
  return events.map((e) => {
    const step = e?.step;
    if (!Number.isInteger(step) || step < last || step > MAX_STEPS) refuse(400, "That run cannot be read");
    last = step;
    if (e.press === true) return { step, press: true };
    if (typeof e.hold === "boolean") return { step, hold: e.hold };
    return refuse(400, "That run cannot be read");
  });
}

const routes = {
  "POST /account/register": async ({ db, env, deps, request, now }) => {
    const { name, email, password } = await readJson(request);
    const nameBad = nameProblem(name);
    if (nameBad) refuse(400, nameBad, -4);
    const passBad = passwordProblem(password);
    if (passBad) refuse(400, passBad, -5);
    if (!emailOk(email)) refuse(400, "That e-mail address does not look right", -6);
    // counted once the form is valid: a typo does not use up a try
    await limit(db, "register", request, now);
    const key = nameKey(name);
    if (await db.prepare("SELECT 1 FROM users WHERE name_key = ?").bind(key).first()) refuse(409, "That name is taken", -2);
    const salt = randomHex(16);
    const r = await db.prepare("INSERT INTO users (name, name_key, email_hash, pass_hash, pass_salt, created) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(name, key, await emailHash(email, env.PEPPER ?? ""), await hashPassword(password, salt), salt, now).run();
    return { token: await newSession(db, r.meta.last_row_id, now), name };
  },

  "POST /account/login": async ({ db, request, now }) => {
    await limit(db, "login", request, now);
    const { name, password } = await readJson(request);
    const row = typeof name === "string" && typeof password === "string" && password.length <= 72
      ? await db.prepare("SELECT id, name, pass_hash, pass_salt, banned FROM users WHERE name_key = ?").bind(nameKey(name)).first() : null;
    // the hash is worked out either way, so a missing name takes as long as a wrong password
    const got = await hashPassword(typeof password === "string" ? password.slice(0, 72) : "", row?.pass_salt ?? "00".repeat(16));
    if (!row || !same(got, row.pass_hash)) refuse(401, "Wrong name or password", -1);
    if (row.banned) refuse(403, "This account is banned", -12);
    return { token: await newSession(db, row.id, now), name: row.name };
  },

  "POST /account/logout": async ({ db, request }) => {
    const token = bearer(request);
    if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
    return { ok: true };
  },

  "GET /account/me": async ({ db, request, now }) => {
    const u = await currentUser(db, request, now);
    return { name: u.name };
  },

  "POST /account/reset/request": async ({ db, env, deps, request, now }) => {
    await limit(db, "reset", request, now);
    const { name, email } = await readJson(request);
    // the answer is the same whether or not the account exists or the address matches
    if (typeof name === "string" && emailOk(email)) {
      const row = await db.prepare("SELECT id, name, email_hash FROM users WHERE name_key = ?").bind(nameKey(name)).first();
      if (row && same(row.email_hash, await emailHash(email, env.PEPPER ?? ""))) {
        const token = randomHex(32);
        await db.prepare("DELETE FROM resets WHERE user_id = ?").bind(row.id).run();
        await db.prepare("INSERT INTO resets (token_hash, user_id, expires) VALUES (?, ?, ?)").bind(await sha256(token), row.id, now + RESET_MS).run();
        const site = (env.SITE_URL ?? "https://geometryweb.me").replace(/\/+$/, "");
        await deps.sendEmail?.({
          to: email.trim(),
          subject: "Reset your password",
          text: `Someone asked to reset the password of the account "${row.name}".\n\n`
            + `Open this link within an hour to choose a new one:\n${site}/?reset=${token}\n\n`
            + "If that was not you, ignore this message: nothing changes.",
        });
      }
    }
    return { ok: true };
  },

  "POST /account/reset/confirm": async ({ db, request, now }) => {
    await limit(db, "reset", request, now);
    const { token, password } = await readJson(request);
    const bad = passwordProblem(password);
    if (bad) refuse(400, bad);
    const row = typeof token === "string" && /^[0-9a-f]{64}$/.test(token)
      ? await db.prepare("SELECT user_id, expires FROM resets WHERE token_hash = ?").bind(await sha256(token)).first() : null;
    if (!row || row.expires < now) refuse(400, "That reset link has expired");
    const salt = randomHex(16);
    await db.prepare("UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?").bind(await hashPassword(password, salt), salt, row.user_id).run();
    // the link works once, and every device has to log in again
    await db.prepare("DELETE FROM resets WHERE user_id = ?").bind(row.user_id).run();
    await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(row.user_id).run();
    return { ok: true };
  },

  "POST /score": async ({ db, deps, request, now }) => {
    const user = await currentUser(db, request, now);
    await limit(db, "score", request, now);
    const body = await readJson(request);
    const kind = body.kind === "main" ? "main" : body.kind === "online" ? "online" : refuse(400, "That run cannot be read");
    const id = body.id;
    if (!Number.isInteger(id) || id < 1 || id > 2 ** 31) refuse(400, "That run cannot be read");
    const steps = body.steps;
    if (!Number.isInteger(steps) || steps < 1 || steps > MAX_STEPS) refuse(400, "That run cannot be read");
    const events = cleanEvents(body.events);
    const seed = Number.isInteger(body.seed) && Math.abs(body.seed) <= 2 ** 31 ? body.seed : undefined;
    // the level's stars and difficulty come from the server's own copy, never from the page
    // (a relay that only stores runs may not be able to reach the level server
    // at all; the outside verifier then supplies them with its verdict)
    let meta = null;
    if (deps.verify || kind === "main") meta = await deps.levelMeta(kind, id);
    else meta = { stars: 0, rank: 0, name: "" };
    if (!meta) refuse(404, "That level could not be found");
    const key = levelKey(kind, id);
    // a checker that cannot be reached leaves the run waiting, not lost
    const result = deps.verify ? await deps.verify(meta, events, steps, undefined, seed).catch(() => null) : null;
    if (result) {
      const percent = Math.max(0, Math.min(100, Math.floor(result.percent)));
      await storeScore(db, user.id, key, { percent, verified: true, stars: meta.stars, rank: meta.rank, name: meta.name, coins: result.coins ?? 0 }, now);
      return { percent, verified: true };
    }
    const claimed = Math.max(0, Math.min(100, Math.floor(Number(body.percent) || 0)));
    await storeScore(db, user.id, key, {
      percent: claimed, verified: false, stars: meta.stars, rank: meta.rank, name: meta.name,
      run: JSON.stringify({ kind, id, events, steps, seed, percent: claimed }),
    }, now);
    return { percent: claimed, verified: false };
  },

  "GET /leaderboard": async ({ db, now }) => {
    // the board is the same for everyone: one reading serves a minute of visitors
    return cachedBoard(db, "v1", now, () => readBoard(db));
  },

  "GET /leaderboard/level": async ({ db, url, now }) => {
    const kind = url.searchParams.get("kind") === "main" ? "main" : "online";
    const id = Number(url.searchParams.get("id"));
    if (!Number.isInteger(id) || id < 1) refuse(400, "Which level?");
    const key = levelKey(kind, id);
    return cachedBoard(db, "level/" + key, now, async () => {
      const { results } = await db.prepare(
        `SELECT u.name AS name, s.percent AS percent FROM scores s JOIN users u ON u.id = s.user_id
         WHERE s.level_key = ? AND s.verified = 1 AND u.banned = 0 ORDER BY s.percent DESC, s.updated ASC LIMIT 100`,
      ).bind(key).all();
      return { scores: results };
    });
  },

  // ---- for the site's owner and the outside verifier ----
  "POST /account/save": async ({ db, request, now }) => {
    const user = await currentUser(db, request, now);
    await limit(db, "cloud", request, now);
    const { data } = await readJson(request);
    if (typeof data !== "string" || data.length > MAX_CLOUD) refuse(400, "That save cannot be stored");
    await db.prepare("INSERT INTO cloud (user_id, data, updated) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated = excluded.updated")
      .bind(user.id, data, now).run();
    return { ok: true };
  },
  "GET /account/save": async ({ db, request, now }) => {
    const user = await currentUser(db, request, now);
    await limit(db, "cloud", request, now);
    const row = await db.prepare("SELECT data, updated FROM cloud WHERE user_id = ?").bind(user.id).first();
    if (!row) refuse(404, "Nothing has been saved yet");
    return { data: row.data, updated: row.updated };
  },

  "GET /profile": async ({ db, request }) => {
    const name = new URL(request.url).searchParams.get("name") ?? "";
    const u = await db.prepare("SELECT id, name FROM users WHERE name_key = ? AND banned = 0").bind(nameKey(name)).first();
    if (!u) refuse(404, "That player could not be found");
    const t = await db.prepare(
      `SELECT COALESCE(SUM(CASE WHEN percent = 100 THEN stars END), 0) AS stars,
              COALESCE(SUM(CASE WHEN percent = 100 AND rank >= 10 THEN 1 END), 0) AS demons,
              COALESCE(SUM(CASE WHEN level_key LIKE 'm%' THEN coins END), 0) AS coins,
              COALESCE(SUM(CASE WHEN level_key LIKE 'o%' THEN coins END), 0) AS userCoins
       FROM scores WHERE user_id = ? AND verified = 1`,
    ).bind(u.id).first();
    // the global rank: the hardest level beaten first, then stars, then levels
    // completed; no place without a completed level
    const place = await db.prepare(
      `SELECT pos FROM (
         SELECT s.user_id AS id, ROW_NUMBER() OVER (ORDER BY MAX(s.rank) DESC, SUM(s.stars) DESC, COUNT(*) DESC, s.user_id ASC) AS pos
         FROM scores s JOIN users u ON u.id = s.user_id
         WHERE s.verified = 1 AND s.percent = 100 AND u.banned = 0 GROUP BY s.user_id
       ) WHERE id = ?`,
    ).bind(u.id).first();
    const p = await db.prepare("SELECT icons FROM profiles WHERE user_id = ?").bind(u.id).first();
    let icons = null;
    try { icons = p ? JSON.parse(p.icons) : null; } catch { icons = null; }
    // what the player has beaten, hardest first
    const { results: beaten } = await db.prepare(
      `SELECT level_key AS key, level_name AS name, stars, rank, coins FROM scores
       WHERE user_id = ? AND verified = 1 AND percent = 100 ORDER BY rank DESC, stars DESC, updated DESC LIMIT 200`,
    ).bind(u.id).all();
    const levels = beaten.map((b) => ({ key: b.key, name: b.name, stars: b.stars, difficulty: RANK_NAMES[b.rank] ?? "", coins: b.coins }));
    return { name: u.name, rank: place?.pos ?? 0, stars: t.stars, moons: 0, coins: t.coins, userCoins: t.userCoins, demons: t.demons, icons,
      completed: beaten.length, levels };
  },
  // players whose name starts with (then contains) what was typed
  "GET /profile/search": async ({ db, request }) => {
    const q = nameKey((new URL(request.url).searchParams.get("q") ?? "").slice(0, 20)).replace(/[\\%_]/g, "");
    if (!q) return { names: [] };
    const { results } = await db.prepare(
      `SELECT name FROM users WHERE banned = 0 AND name_key LIKE ?
       ORDER BY CASE WHEN name_key = ? THEN 0 WHEN name_key LIKE ? THEN 1 ELSE 2 END, name_key ASC LIMIT 20`,
    ).bind(`%${q}%`, q, `${q}%`).all();
    return { names: results.map((r) => r.name) };
  },
  "POST /profile/icons": async ({ db, request, now }) => {
    const user = await currentUser(db, request, now);
    const body = await readJson(request);
    // only small whole numbers and a flag: what the garage can choose
    const out = {};
    for (const k of ["cube", "ship", "ball", "ufo", "wave", "robot", "spider", "swing", "jetpack", "col1", "col2"]) {
      const v = body?.[k];
      if (!Number.isInteger(v) || v < 0 || v > 999) refuse(400, "Those icons cannot be read");
      out[k] = v;
    }
    out.glow = body.glow === true;
    await db.prepare("INSERT INTO profiles (user_id, icons, updated) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET icons = excluded.icons, updated = excluded.updated")
      .bind(user.id, JSON.stringify(out), now).run();
    boards.get(db)?.delete("v1");
    return { ok: true };
  },

  "GET /admin/pending": async ({ db, env, request }) => {
    requireAdmin(request, env);
    const { results } = await db.prepare("SELECT user_id, level_key, percent, run FROM scores WHERE run IS NOT NULL ORDER BY updated ASC LIMIT 50 OFFSET ?").bind(Math.max(0, parseInt(new URL(request.url).searchParams.get("skip") ?? "0", 10) || 0)).all();
    return { runs: results.map((r) => ({ user: r.user_id, level: r.level_key, claimed: r.percent, run: JSON.parse(r.run) })) };
  },
  "POST /admin/verdict": async ({ db, env, request, now }) => {
    requireAdmin(request, env);
    boards.delete(db);
    const { user, level, percent, meta, coins } = await readJson(request);
    const parked = await db.prepare("SELECT 1 FROM scores WHERE user_id = ? AND level_key = ? AND verified = 1 AND run IS NOT NULL").bind(user, level).first();
    if (parked) {
      const reached = percent === null || percent === undefined ? -1 : Math.max(0, Math.min(100, Math.floor(percent)));
      await db.prepare("UPDATE scores SET coins = MAX(coins, ?), run = NULL WHERE user_id = ? AND level_key = ?")
        .bind(reached < 0 ? 0 : Math.max(0, Math.min(3, Math.floor(Number(coins) || 0))), user, level).run();
      if (reached >= 0) await db.prepare("UPDATE scores SET percent = ?, updated = ? WHERE user_id = ? AND level_key = ? AND percent < ?").bind(reached, now, user, level, reached).run();
      return { ok: true };
    }
    const kept = await db.prepare("SELECT coins FROM scores WHERE user_id = ? AND level_key = ? AND verified = 0").bind(user, level).first();
    // the verifier's own reading of the level, for a run stored without one
    if (meta && percent !== null && percent !== undefined) {
      await db.prepare("UPDATE scores SET stars = ?, rank = ?, level_name = ? WHERE user_id = ? AND level_key = ? AND verified = 0")
        .bind(Math.max(0, Math.min(10, Math.floor(Number(meta.stars) || 0))), Math.max(0, Math.min(14, Math.floor(Number(meta.rank) || 0))),
          String(meta.name ?? "").slice(0, 40), user, level).run();
    }
    // `percent` is what the replay reached; null throws the run away
    if (percent === null || percent === undefined) await db.prepare("DELETE FROM scores WHERE user_id = ? AND level_key = ? AND verified = 0").bind(user, level).run();
    else if (kept) await db.prepare("UPDATE scores SET percent = ?, coins = ?, verified = 1, run = NULL, updated = ? WHERE user_id = ? AND level_key = ? AND verified = 0")
      .bind(Math.max(0, Math.min(100, Math.floor(percent))), Math.max(0, Math.min(3, Math.floor(Number(coins) || 0))), now, user, level).run();
    return { ok: true };
  },
  "POST /admin/ban": async ({ db, env, request }) => {
    requireAdmin(request, env);
    boards.delete(db);
    const { name, banned } = await readJson(request);
    const r = await db.prepare("UPDATE users SET banned = ? WHERE name_key = ?").bind(banned === false ? 0 : 1, nameKey(String(name))).run();
    if (banned !== false) await db.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE name_key = ?)").bind(nameKey(String(name))).run();
    return { ok: true, changed: r.meta.changes };
  },
  "POST /admin/rename": async ({ db, env, request }) => {
    requireAdmin(request, env);
    boards.delete(db);
    const { name, to } = await readJson(request);
    const bad = nameProblem(to);
    if (bad) refuse(400, bad);
    if (await db.prepare("SELECT 1 FROM users WHERE name_key = ?").bind(nameKey(to)).first()) refuse(409, "That name is taken");
    const r = await db.prepare("UPDATE users SET name = ?, name_key = ? WHERE name_key = ?").bind(to, nameKey(to), nameKey(String(name))).run();
    return { ok: true, changed: r.meta.changes };
  },
};

/**
 * Answer an account or leaderboard request, or return null when the path is
 * not one of them (the relay's own routes are tried next).
 * `deps`: { now?, sendEmail?, levelMeta, verify? }
 */
export async function handleAccounts(request, env, deps = {}) {
  const url = new URL(request.url);
  const known = Object.keys(routes).some((k) => k.endsWith(` ${url.pathname}`));
  if (!known) return null;
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const headers = { ...corsHeaders(request, allowed), "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const route = routes[`${request.method} ${url.pathname}`];
  if (!route) return new Response(JSON.stringify({ error: "Not allowed" }), { status: 405, headers });
  if (!env.DB) return new Response(JSON.stringify({ error: "Accounts are not set up on this server" }), { status: 503, headers });
  try {
    const body = await route({ db: env.DB, env, deps, request, url, now: deps.now?.() ?? Date.now() });
    if (url.pathname === "/leaderboard" || url.pathname === "/leaderboard/level") headers["Cache-Control"] = "private, max-age=60";
    return new Response(JSON.stringify(body), { status: 200, headers });
  } catch (e) {
    if (e instanceof Refusal) return new Response(JSON.stringify(e.code === undefined ? { error: e.message } : { error: e.message, code: e.code }), { status: e.status, headers });
    console.error("accounts:", e);
    return new Response(JSON.stringify({ error: "Something went wrong" }), { status: 500, headers });
  }
}
