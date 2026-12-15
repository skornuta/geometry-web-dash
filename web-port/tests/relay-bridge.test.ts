// The relay's way round the level server refusing Cloudflare (proxy/bridge.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { answerParts, bridgedUpstream, bridgeKeyOk } from "../proxy/bridge.js";
import { SCHEMA } from "../proxy/accounts.js";

function d1() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(SCHEMA);
  return { prepare: (q: string) => ({ bind: (...a: unknown[]) => ({
    run: async () => { sql.prepare(q).run(...a as never[]); return { meta: {} }; },
    first: async () => sql.prepare(q).get(...a as never[]) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...a as never[]) }),
  }) }) };
}

test("answers come from the host, are kept, and are served from the store while fresh or while the host is away", async () => {
  let t = 1000, asked = 0, hostUp = true;
  const bridge = { fetch: async (r: Request) => {
    if (!hostUp) return new Response("no host", { status: 503 });
    asked++;
    const { fields } = await r.json();
    return new Response(`levels page ${fields.page} #${asked}`);
  } };
  const up = bridgedUpstream({ db: d1(), bridge, now: () => t });
  assert.equal(await up("getGJLevels21.php", { page: "0", type: "6" }), "levels page 0 #1");
  assert.equal(await up("getGJLevels21.php", { type: "6", page: "0" }), "levels page 0 #1", "same question in another order: kept answer");
  t += 301;
  assert.equal(await up("getGJLevels21.php", { page: "0", type: "6" }), "levels page 0 #2", "stale: asked again");
  hostUp = false;
  t += 10_000;
  assert.equal(await up("getGJLevels21.php", { page: "0", type: "6" }), "levels page 0 #2", "host away: the old answer");
  await assert.rejects(up("getGJLevels21.php", { page: "1", type: "6" }), /offline/);
  await assert.rejects(up("uploadGJLevel21.php", {}), /unknown/);
});

test("the server's empty answer is passed on but not kept", async () => {
  let n = 0;
  const up = bridgedUpstream({ db: d1(), bridge: { fetch: async () => new Response(n++ ? "1:5:2:x" : "-1") }, now: () => 1 });
  assert.equal(await up("downloadGJLevel22.php", { levelID: "5" }), "-1");
  assert.equal(await up("downloadGJLevel22.php", { levelID: "5" }), "1:5:2:x");
});

test("only the admin key opens the host connection", () => {
  const req = (p: string) => new Request("https://r/bridge", { headers: { "Sec-WebSocket-Protocol": p } });
  assert.equal(bridgeKeyOk(req("gdbridge, secret"), "secret"), true);
  assert.equal(bridgeKeyOk(req("gdbridge, secreT"), "secret"), false);
  assert.equal(bridgeKeyOk(req("gdbridge"), "secret"), false);
  assert.equal(bridgeKeyOk(req("other, secret"), "secret"), false);
  assert.equal(bridgeKeyOk(req("gdbridge, "), ""), false);
});

test("a large answer is split into parts that join back to it", () => {
  const body = "x".repeat(1_000_123);
  const parts = answerParts("7", body);
  assert.equal(parts.length, 3);
  assert.equal(parts.map((p) => p.part).join(""), body);
  assert.deepEqual(parts.map((p) => p.last), [false, false, true]);
  assert.deepEqual(answerParts("8", ""), [{ id: "8", part: "", last: true }]);
});

test("a full store still answers, and is cleared of old answers so saving works again", async () => {
  const db = d1();
  let t = 10 * 86400, full = true, saves = 0;
  // a store that refuses every save until something has been deleted from it
  const wrapped = { prepare: (q: string) => ({ bind: (...a: unknown[]) => {
    const inner = db.prepare(q).bind(...a);
    return { ...inner, run: async () => {
      if (/^DELETE/.test(q)) full = false;
      if (/^INSERT/.test(q)) { if (full) throw new Error("D1_ERROR: Exceeded maximum DB size"); saves++; }
      return inner.run();
    } };
  } }) };
  // two old answers already kept: a search from 9 days ago and a level from 2 days ago
  await db.prepare("INSERT INTO upstream (key, body, fetched) VALUES (?, ?, ?)").bind("getGJLevels21.php?str=old", "old search", t - 9 * 86400).run();
  await db.prepare("INSERT INTO upstream (key, body, fetched) VALUES (?, ?, ?)").bind("downloadGJLevel22.php?levelID=7", "a level", t - 2 * 86400).run();
  const up = bridgedUpstream({ db: wrapped, bridge: { fetch: async () => new Response("fresh answer") }, now: () => t, random: () => 1 });
  assert.equal(await up("getGJLevels21.php", { str: "B start", page: "0" }), "fresh answer");
  assert.equal(saves, 1, "saved on the second try, after the clear-out");
  const left = (await db.prepare("SELECT key FROM upstream ORDER BY key").bind().all()).results.map((r: any) => r.key);
  assert.ok(!left.includes("getGJLevels21.php?str=old"), "the day-old search went");
  // a store that stays full: the answer is still given
  full = true;
  const stuck = { prepare: (q: string) => ({ bind: (...a: unknown[]) => ({ ...db.prepare(q).bind(...a), run: async () => { if (/^INSERT/.test(q)) throw new Error("full"); return { meta: {} }; } }) }) };
  const up2 = bridgedUpstream({ db: stuck, bridge: { fetch: async () => new Response("still served") }, now: () => t, random: () => 1 });
  assert.equal(await up2("getGJLevels21.php", { str: "another", page: "0" }), "still served");
});

test("one bad answer from the way to the level server is asked again before the player is told", async () => {
  let n = 0, waited = 0;
  const flaky = { fetch: async () => (++n === 1 ? new Response("the level server answered 403", { status: 502 }) : new Response("1:5:2:ok")) };
  const up = bridgedUpstream({ db: d1(), bridge: flaky, now: () => 1, wait: async (ms: number) => { waited += ms; }, random: () => 1 });
  assert.equal(await up("getGJLevels21.php", { str: "a", page: "0" }), "1:5:2:ok");
  assert.equal(n, 2);
  assert.ok(waited > 0);
  // two bad answers in a row, and nothing kept: an error
  const down = bridgedUpstream({ db: d1(), bridge: { fetch: async () => new Response("no", { status: 502 }) }, now: () => 1, wait: async () => {}, random: () => 1 });
  await assert.rejects(() => down("getGJLevels21.php", { str: "b", page: "0" }));
  // no host at all is not asked twice
  let asked = 0;
  const none = bridgedUpstream({ db: d1(), bridge: { fetch: async () => { asked++; return new Response("no host", { status: 503 }); } }, now: () => 1, wait: async () => {}, random: () => 1 });
  await assert.rejects(() => none("getGJLevels21.php", { str: "c", page: "0" }));
  assert.equal(asked, 1);
});

test("a clear-out removes old level copies, which are no longer kept in the database", async () => {
  const db = d1();
  await db.prepare("INSERT INTO upstream (key, body, fetched) VALUES (?, ?, ?)").bind("downloadGJLevel22.php?levelID=7", "a level", 1000).run();
  await db.prepare("INSERT INTO upstream (key, body, fetched) VALUES (?, ?, ?)").bind("getGJLevels21.php?str=x", "a search", 1000).run();
  const { prune } = await import("../proxy/bridge.js");
  await prune(db, 1001);
  const left = (await db.prepare("SELECT key FROM upstream").bind().all()).results.map((r: any) => r.key);
  assert.deepEqual(left, ["getGJLevels21.php?str=x"]);
});
