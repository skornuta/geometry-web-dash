import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { handleAccounts, SCHEMA } from "../proxy/accounts.js";
import { bridgedUpstream } from "../proxy/bridge.js";
import { edgeLevels } from "../proxy/edge.js";

function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(SCHEMA);
  let count = 0;
  const db = { prepare(query: string) {
    count++;
    const q = sql.prepare(query);
    return { bind: (...args: never[]) => ({
      first: async () => q.get(...args),
      all: async () => ({ results: q.all(...args) }),
      run: async () => q.run(...args),
    }) };
  } };
  return { sql, db, count: () => count };
}

const crowd = <T>(ask: () => Promise<T>) => Promise.all(Array.from({ length: 100 }, ask));

test("100 simultaneous visitors share one public top-100 query", async () => {
  const { sql, db, count } = database();
  const user = sql.prepare("INSERT INTO users (id,name,name_key,email_hash,pass_hash,pass_salt,created) VALUES (?,?,?,'','','',1)");
  const score = sql.prepare("INSERT INTO scores (user_id,level_key,percent,verified,rank,stars,updated,level_name) VALUES (?,?,100,1,10,10,?,?)");
  for (let i = 1; i <= 110; i++) {
    user.run(i, "Player" + i, "player" + i);
    for (let j = 1; j <= 3; j++) score.run(i, "o" + j, j, "Level " + j);
  }
  const read = async () => (await handleAccounts(new Request("https://test/leaderboard"), { DB: db }))!.json();
  const boards = await crowd(read);
  assert.ok(boards.every(b => b.players.length === 100 && b.players[99].name === "Player100"));
  assert.equal(boards[0].players[0].hardest, "Level 1");
  assert.equal(boards[0].players[0].topDemons.length, 3);
  assert.equal(count(), 1);
});

test("100 simultaneous requests for a search and level share each cold lookup", async () => {
  const { db, count } = database();
  let calls = 0;
  const bridge = { fetch: async () => { calls++; return new Response("x".repeat(150)); } };
  const pending = new Map();
  const read = (endpoint: string, fields: Record<string,string>) => edgeLevels(
    bridgedUpstream({ db, bridge, random: () => 1, skip: new Set(["downloadGJLevel22.php"]) }),
    { cache: { match: async () => null, put: async () => {} }, later() {}, pending },
  )(endpoint, fields);
  await crowd(() => read("getGJLevels21.php", { type: "6", page: "0" }));
  await crowd(() => read("downloadGJLevel22.php", { levelID: "128" }));
  assert.equal(pending.size, 0);
  assert.equal(calls, 2);
  assert.equal(count(), 2);
});

test("public level boards share reads for one minute and stay separate by level and kind", async () => {
  const { db, count } = database();
  let now = 0;
  const read = async (kind = "main", id = 1) => {
    const request = new Request(`https://test/leaderboard/level?kind=${kind}&id=${id}`);
    const response = await handleAccounts(request, { DB: db }, { now: () => now });
    assert.equal(response!.status, 200);
  };
  await crowd(() => read());
  await read("online");
  await read("main", 2);
  now = 59999;
  await read();
  assert.equal(count(), 3);
  now++;
  await read();
  assert.equal(count(), 4);
});

test("a failed shared lookup is released for the next request", async () => {
  const pending = new Map();
  let calls = 0;
  const ask = edgeLevels(async () => {
    if (++calls === 1) throw new Error("offline");
    return "back";
  }, { pending, later() {} });
  await assert.rejects(ask("getGJLevels21.php", {}), /offline/);
  assert.equal(await ask("getGJLevels21.php", {}), "back");
  assert.equal(pending.size, 0);
});
