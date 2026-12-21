// Accounts and the leaderboard (proxy/accounts.js), against an in-memory SQLite
// behind D1's interface.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
// @ts-expect-error plain JS module
import { SCHEMA, handleAccounts } from "../proxy/accounts.js";

function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  return {
    prepare: (sql: string) => ({
      bind: (...a: unknown[]) => {
        const st = db.prepare(sql);
        return {
          first: async () => st.get(...(a as never[])) ?? null,
          all: async () => ({ results: st.all(...(a as never[])) }),
          run: async () => { const r = st.run(...(a as never[])); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
        };
      },
    }),
  };
}

type Deps = Record<string, unknown>;
function server(deps: Deps = {}) {
  const env = { DB: d1(), PEPPER: "pepper", ADMIN_KEY: "admin-key", SITE_URL: "https://example.test" };
  const mails: { to: string; text: string }[] = [];
  let clock = 1_000_000;
  const all = {
    now: () => clock,
    sendEmail: async (m: { to: string; text: string }) => { mails.push(m); },
    levelMeta: async (_k: string, id: number) => ({ stars: id === 2 ? 10 : 3, rank: id === 2 ? 12 : 3, name: `Level ${id}`, data: "" }),
    ...deps,
  };
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await handleAccounts(new Request(`https://relay.test${path}`, {
      method, headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
    }), env, all);
    return { status: res.status, body: await res.json() };
  };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  return { call, auth, mails, advance: (ms: number) => { clock += ms; }, env };
}
const ACCOUNT = { name: "Dasher", email: "dasher@example.test", password: "correct horse" };

test("register, log in on another device, and log out", async () => {
  const s = server();
  const reg = await s.call("POST", "/account/register", ACCOUNT);
  assert.equal(reg.status, 200);
  assert.equal((await s.call("GET", "/account/me", undefined, s.auth(reg.body.token))).body.name, "Dasher");
  const login = await s.call("POST", "/account/login", { name: "dasher", password: ACCOUNT.password });
  assert.equal(login.status, 200);
  assert.notEqual(login.body.token, reg.body.token);
  assert.equal((await s.call("POST", "/account/login", { name: "Dasher", password: "wrong password" })).status, 401);
  assert.equal((await s.call("POST", "/account/login", { name: "Nobody", password: "wrong password" })).body.error, "Wrong name or password");
  await s.call("POST", "/account/logout", undefined, s.auth(reg.body.token));
  assert.equal((await s.call("GET", "/account/me", undefined, s.auth(reg.body.token))).status, 401);
  assert.equal((await s.call("GET", "/account/me", undefined, s.auth(login.body.token))).status, 200);
});

test("nothing readable is stored: no password, no e-mail address, no token", async () => {
  const s = server();
  const reg = await s.call("POST", "/account/register", ACCOUNT);
  const dump = JSON.stringify([
    (await s.env.DB.prepare("SELECT * FROM users").bind().all()).results,
    (await s.env.DB.prepare("SELECT * FROM sessions").bind().all()).results,
  ]);
  assert.ok(!dump.includes(ACCOUNT.password));
  assert.ok(!dump.includes("dasher@example.test"));
  assert.ok(!dump.includes(reg.body.token));
});

test("registration refuses bad names, weak passwords, bad addresses and look-alike duplicates", async () => {
  const s = server();
  assert.equal((await s.call("POST", "/account/register", { ...ACCOUNT, name: "ab" })).status, 400);
  assert.equal((await s.call("POST", "/account/register", { ...ACCOUNT, name: "Admin" })).body.error, "That name is reserved");
  assert.equal((await s.call("POST", "/account/register", { ...ACCOUNT, password: "short" })).status, 400);
  assert.equal((await s.call("POST", "/account/register", { ...ACCOUNT, email: "not an address" })).status, 400);
  assert.equal((await s.call("POST", "/account/register", ACCOUNT)).status, 200);
  assert.equal((await s.call("POST", "/account/register", { ...ACCOUNT, name: "D4sh3r" })).body.error, "That name is taken");
});

test("password reset: mail only for the right address, the link works once and logs every device out", async () => {
  const s = server();
  const reg = await s.call("POST", "/account/register", ACCOUNT);
  assert.equal(s.mails.length, 0, "registering sends nothing");
  assert.deepEqual((await s.call("POST", "/account/reset/request", { name: "Dasher", email: "other@example.test" })).body, { ok: true });
  assert.deepEqual((await s.call("POST", "/account/reset/request", { name: "Nobody", email: ACCOUNT.email })).body, { ok: true });
  assert.equal(s.mails.length, 0);
  await s.call("POST", "/account/reset/request", { name: "dasher", email: "Dasher@Example.test" });
  assert.equal(s.mails.length, 1);
  const token = /reset=([0-9a-f]{64})/.exec(s.mails[0].text)![1];
  assert.equal((await s.call("POST", "/account/reset/confirm", { token, password: "a brand new one" })).status, 200);
  assert.equal((await s.call("POST", "/account/reset/confirm", { token, password: "and another one" })).status, 400);
  assert.equal((await s.call("GET", "/account/me", undefined, s.auth(reg.body.token))).status, 401);
  assert.equal((await s.call("POST", "/account/login", { name: "Dasher", password: ACCOUNT.password })).status, 401);
  assert.equal((await s.call("POST", "/account/login", { name: "Dasher", password: "a brand new one" })).status, 200);
});

test("a reset link expires after an hour", async () => {
  const s = server();
  await s.call("POST", "/account/register", ACCOUNT);
  await s.call("POST", "/account/reset/request", { name: "Dasher", email: ACCOUNT.email });
  const token = /reset=([0-9a-f]{64})/.exec(s.mails[0].text)![1];
  s.advance(3600 * 1000 + 1);
  assert.equal((await s.call("POST", "/account/reset/confirm", { token, password: "a brand new one" })).status, 400);
});

test("a score is what the replay reaches, not what the page says", async () => {
  const s = server({ verify: async (_m: unknown, events: unknown[]) => ({ percent: events.length ? 100 : 37 }) });
  const { token } = (await s.call("POST", "/account/register", ACCOUNT)).body;
  const run = (id: number, events: unknown[]) => s.call("POST", "/score", { kind: "online", id, steps: 1000, percent: 100, events }, s.auth(token));
  assert.deepEqual((await run(1, [])).body, { percent: 37, verified: true });
  assert.equal((await s.call("GET", "/leaderboard")).body.players.length, 0, "an unfinished level is not on the board");
  await run(1, [{ step: 5, press: true }]);
  await run(2, [{ step: 5, hold: true }]);
  await run(2, []); // a worse run later does not lower the score
  const board = (await s.call("GET", "/leaderboard")).body.players;
  assert.deepEqual(board, [{ name: "Dasher", stars: 13, completed: 2, demons: 1, hardest: "Level 2", hardestRank: "Hard Demon", topDemons: [{ key: "o2", name: "Level 2" }], icon: null }]);
  // the profile lists what was beaten, hardest first, and a name can be searched by a part of it
  const prof = (await s.call("GET", "/profile?name=dasher")).body;
  assert.equal(prof.completed, 2);
  assert.deepEqual(prof.levels.map((l: { key: string; difficulty: string }) => [l.key, l.difficulty]), [["o2", "Hard Demon"], ["o1", "Normal"]]);
  assert.deepEqual((await s.call("GET", "/profile/search?q=ASH")).body.names, ["Dasher"]);
  assert.deepEqual((await s.call("GET", "/profile/search?q=%25")).body.names, []);
  assert.deepEqual((await s.call("GET", "/profile/search?q=zz")).body.names, []);
  assert.deepEqual((await s.call("GET", "/leaderboard/level?kind=online&id=2")).body.scores, [{ name: "Dasher", percent: 100 }]);
  assert.equal((await s.call("POST", "/score", { kind: "online", id: 1, steps: 10, events: [] })).status, 401, "no account, no score");
  assert.equal((await run(1, [{ step: 9 }])).status, 400, "an event that is neither a press nor a hold");
  assert.equal((await run(1, [{ step: 9, press: true }, { step: 3, press: true }])).status, 400, "events out of order");
});

test("without a verifier in the request a run waits, unseen, for the outside verifier", async () => {
  const s = server();
  const { token } = (await s.call("POST", "/account/register", ACCOUNT)).body;
  const sent = await s.call("POST", "/score", { kind: "main", id: 2, steps: 500, percent: 100, events: [{ step: 1, press: true }] }, s.auth(token));
  assert.deepEqual(sent.body, { percent: 100, verified: false });
  assert.equal((await s.call("GET", "/leaderboard")).body.players.length, 0);
  assert.equal((await s.call("GET", "/admin/pending")).status, 403);
  const admin = { "X-Admin-Key": "admin-key" };
  const pending = (await s.call("GET", "/admin/pending", undefined, admin)).body.runs;
  assert.equal((await s.call("GET", "/admin/pending?skip=1", undefined, admin)).body.runs.length, pending.length - 1);
  assert.equal(pending.length, 1);
  assert.deepEqual(pending[0].run.events, [{ step: 1, press: true }]);
  await s.call("POST", "/admin/verdict", { user: pending[0].user, level: pending[0].level, percent: 100 }, admin);
  assert.equal((await s.call("GET", "/leaderboard")).body.players[0].stars, 10);
  assert.equal((await s.call("GET", "/admin/pending", undefined, admin)).body.runs.length, 0);
});

test("a pending run that beats a checked score waits beside it and replaces it once checked", async () => {
  const s = server();
  const { token } = (await s.call("POST", "/account/register", ACCOUNT)).body;
  const admin = { "X-Admin-Key": "admin-key" };
  const send = (percent: number) => s.call("POST", "/score", { kind: "main", id: 2, steps: 500, percent, events: [{ step: 1, press: true }] }, s.auth(token));
  const settle = async (percent: number | null) => {
    const [r] = (await s.call("GET", "/admin/pending", undefined, admin)).body.runs;
    await s.call("POST", "/admin/verdict", { user: r.user, level: r.level, percent }, admin);
  };
  const best = async () => (await s.call("GET", "/leaderboard/level?kind=main&id=2")).body.scores;
  await send(13);
  await settle(13);
  await send(100);
  assert.equal((await s.call("GET", "/admin/pending", undefined, admin)).body.runs.length, 1);
  await settle(null);
  assert.deepEqual(await best(), [{ name: "Dasher", percent: 13 }], "a run thrown away leaves the checked score");
  await send(100);
  await send(40);
  assert.equal((await s.call("GET", "/admin/pending", undefined, admin)).body.runs[0].run.percent, 100, "a weaker run does not replace the waiting one");
  await settle(100);
  assert.equal((await s.call("GET", "/admin/pending", undefined, admin)).body.runs.length, 0);
  assert.equal((await s.call("GET", "/leaderboard")).body.players[0].stars, 10);
});

test("a banned account is logged out, cannot log in and leaves the board", async () => {
  const s = server({ verify: async () => ({ percent: 100 }) });
  const { token } = (await s.call("POST", "/account/register", ACCOUNT)).body;
  await s.call("POST", "/score", { kind: "online", id: 1, steps: 10, events: [] }, s.auth(token));
  assert.equal((await s.call("GET", "/leaderboard")).body.players.length, 1);
  await s.call("POST", "/admin/ban", { name: "Dasher" }, { "X-Admin-Key": "admin-key" });
  assert.equal((await s.call("GET", "/leaderboard")).body.players.length, 0);
  assert.equal((await s.call("GET", "/account/me", undefined, s.auth(token))).status, 401);
  assert.equal((await s.call("POST", "/account/login", { name: "Dasher", password: ACCOUNT.password })).status, 403);
});

test("too many tries from one address are slowed down, and other paths fall through", async () => {
  const s = server();
  let last = 200;
  for (let i = 0; i < 6; i++) last = (await s.call("POST", "/account/register", { ...ACCOUNT, name: `Player_${"abcdefg"[i]}` })).status;
  assert.equal(last, 429);
  assert.equal(await handleAccounts(new Request("https://relay.test/search?q=x"), s.env, {}), null);
});

test("a relay that cannot reach the level server still keeps an online run, and the verdict brings the level's stars", async () => {
  const { handleAccounts, SCHEMA } = await import("../proxy/accounts.js");
  const { DatabaseSync } = await import("node:sqlite");
  const sql = new DatabaseSync(":memory:");
  sql.exec(SCHEMA);
  const db = { prepare: (q: string) => ({ bind: (...a: unknown[]) => ({
    run: async () => { const r = sql.prepare(q).run(...a as never[]); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
    first: async () => sql.prepare(q).get(...a as never[]) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...a as never[]) }),
  }) }) };
  const env = { DB: db, PEPPER: "p", ADMIN_KEY: "k", SITE_URL: "https://x.test", ALLOWED_ORIGINS: "*" };
  let lookups = 0;
  const deps = { levelMeta: async () => { lookups++; throw new Error("403"); } };
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await handleAccounts(new Request(`https://r.test${path}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env, deps);
    return { status: res!.status, data: await res!.json() };
  };
  const reg = await call("POST", "/account/register", { name: "Runner", email: "r@x.test", password: "longpassword" });
  const auth = { Authorization: `Bearer ${reg.data.token}` };
  const sent = await call("POST", "/score", { kind: "online", id: 77, steps: 100, percent: 100, events: [] }, auth);
  assert.deepEqual(sent.data, { percent: 100, verified: false });
  assert.equal(lookups, 0);
  const pending = await call("GET", "/admin/pending", undefined, { "X-Admin-Key": "k" });
  assert.equal(pending.data.runs.length, 1);
  const r = pending.data.runs[0];
  await call("POST", "/admin/verdict", { user: r.user, level: r.level, percent: 100, meta: { stars: 10, rank: 12, name: "Hard One" } }, { "X-Admin-Key": "k" });
  const board = await call("GET", "/leaderboard");
  assert.equal(board.data.players[0].stars, 10);
  assert.equal(board.data.players[0].hardest, "Hard One");
  assert.equal(board.data.players[0].demons, 1);
});

test("a profile shows verified stars, demons, coins split into secret and user coins, the board place and the icons", async () => {
  const { handleAccounts, SCHEMA } = await import("../proxy/accounts.js");
  const { DatabaseSync } = await import("node:sqlite");
  const sql = new DatabaseSync(":memory:");
  sql.exec(SCHEMA);
  const db = { prepare: (q: string) => ({ bind: (...a: unknown[]) => ({
    run: async () => { const r = sql.prepare(q).run(...a as never[]); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
    first: async () => sql.prepare(q).get(...a as never[]) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...a as never[]) }),
  }) }) };
  const env = { DB: db, PEPPER: "p", ADMIN_KEY: "k", SITE_URL: "https://x.test", ALLOWED_ORIGINS: "*" };
  const metas: Record<string, { stars: number; rank: number; name: string }> = {
    m1: { stars: 1, rank: 2, name: "Stereo Madness" }, o9: { stars: 10, rank: 12, name: "Hard One" },
  };
  let coinsNext = 0;
  const deps = {
    levelMeta: async (kind: string, id: number) => ({ kind, id, data: "", coinsCount: true, ...metas[`${kind[0]}${id}`] }),
    verify: async (_m: unknown, _e: unknown, steps: number) => ({ percent: steps >= 100 ? 100 : 50, completed: steps >= 100, steps, coins: coinsNext }),
  };
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await handleAccounts(new Request(`https://r.test${path}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env, deps);
    return { status: res!.status, data: await res!.json() };
  };
  const a = await call("POST", "/account/register", { name: "Alpha", email: "a@x.test", password: "longpassword" });
  const b = await call("POST", "/account/register", { name: "Bravo", email: "b@x.test", password: "longpassword" });
  const A = { Authorization: `Bearer ${a.data.token}` }, B = { Authorization: `Bearer ${b.data.token}` };
  coinsNext = 2;
  await call("POST", "/score", { kind: "main", id: 1, steps: 100, percent: 100, events: [] }, A);
  coinsNext = 3; // a second completion with more coins adds them
  await call("POST", "/score", { kind: "main", id: 1, steps: 100, percent: 100, events: [] }, A);
  coinsNext = 1;
  await call("POST", "/score", { kind: "online", id: 9, steps: 100, percent: 100, events: [] }, B);
  const pa = await call("GET", "/profile?name=alpha");
  const { levels: beatenA, ...restA } = pa.data;
  assert.deepEqual(restA, { name: "Alpha", rank: 2, stars: 1, moons: 0, coins: 3, userCoins: 0, demons: 0, icons: null, completed: 1 });
  assert.equal(beatenA.length, 1);
  const pb = await call("GET", "/profile?name=Bravo");
  assert.equal(pb.data.rank, 1);
  assert.equal(pb.data.userCoins, 1);
  assert.equal(pb.data.demons, 1);
  const kit = { cube: 5, ship: 2, ball: 1, ufo: 1, wave: 3, robot: 1, spider: 1, swing: 1, jetpack: 1, col1: 4, col2: 12, glow: true };
  assert.equal((await call("POST", "/profile/icons", kit, A)).status, 200);
  assert.deepEqual((await call("GET", "/profile?name=Alpha")).data.icons, kit);
  assert.equal((await call("POST", "/profile/icons", { ...kit, cube: "x" }, A)).status, 400);
  assert.equal((await call("POST", "/profile/icons", kit)).status, 401);
  assert.equal((await call("GET", "/profile?name=nobody")).status, 404);
});

test("only successful public board reads are cached by the browser", async () => {
  const { env } = server();
  const cache = async (path: string) => (await handleAccounts(new Request("https://relay.test" + path), env))!.headers.get("Cache-Control");
  assert.equal(await cache("/leaderboard"), "private, max-age=60");
  assert.equal(await cache("/leaderboard/level?kind=main&id=1"), "private, max-age=60");
  assert.equal(await cache("/leaderboard/level?kind=main&id=bad"), "no-store");
  assert.equal(await cache("/account/me"), "no-store");
});
