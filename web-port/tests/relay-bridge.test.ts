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
