// The relay's use of Cloudflare's cache (proxy/edge.js), and the game's song store's budget.
import { test } from "node:test";
import assert from "node:assert/strict";
import { edgeAudio, edgeLevels } from "../proxy/edge.js";
import { overBudget } from "../src/gd/deviceCache.ts";

/** a stand-in for `caches.default`: whole answers by URL */
function fakeCache() {
  const kept = new Map<string, { body: ArrayBuffer; headers: [string, string][] }>();
  return {
    kept,
    match: async (r: Request) => { const k = kept.get(r.url); return k ? new Response(k.body, { headers: k.headers }) : undefined; },
    put: async (r: Request, res: Response) => { kept.set(r.url, { body: await res.arrayBuffer(), headers: [...res.headers] }); },
  };
}

test("a song is fetched from its source once; later askers get the kept copy with their own headers", async () => {
  const cache = fakeCache(), waits: Promise<unknown>[] = [];
  let made = 0;
  const o = (origin: string) => ({
    cache, later: (p: Promise<unknown>) => { waits.push(p); },
    make: async () => { made++; return new Response("OggS-bytes", { headers: { "Content-Type": "audio/ogg", "Access-Control-Allow-Origin": "first", "Vary": "Origin" } }); },
    withCors: (h: Headers) => h.set("Access-Control-Allow-Origin", origin),
  });
  const a = await edgeAudio(new Request("https://relay/song?id=500476"), o("first"));
  assert.equal(a!.headers.get("X-Relay-Cache"), "miss");
  assert.equal(await a!.text(), "OggS-bytes");
  await Promise.all(waits);
  const b = await edgeAudio(new Request("https://relay/song?id=500476"), o("second"));
  assert.equal(b!.headers.get("X-Relay-Cache"), "hit");
  assert.equal(b!.headers.get("Access-Control-Allow-Origin"), "second");
  assert.equal(await b!.text(), "OggS-bytes");
  assert.equal(made, 1);
  // a failed answer is passed on and not kept; other paths are not this function's
  const bad = await edgeAudio(new Request("https://relay/sfx?id=9"), { ...o("x"), make: async () => new Response("no", { status: 404 }) });
  assert.equal(bad!.status, 404);
  assert.equal(cache.kept.size, 1);
  assert.equal(await edgeAudio(new Request("https://relay/search?q=a"), o("x")), undefined);
  assert.equal(await edgeAudio(new Request("https://relay/song?id=abc"), o("x")), undefined);
});

test("a level download is asked for once and then answered from the cache; other questions pass through", async () => {
  const cache = fakeCache(), waits: Promise<unknown>[] = [];
  const asked: string[] = [];
  const level = "1:42:2:Name:4:" + "H4sI".repeat(60);
  const ask = async (endpoint: string, fields: Record<string, string>) => { asked.push(endpoint); return endpoint === "downloadGJLevel22.php" ? (fields.levelID === "7" ? "-1" : level) : "search answer"; };
  const up = edgeLevels(ask, { cache, later: (p: Promise<unknown>) => { waits.push(p); } });
  assert.equal(await up("downloadGJLevel22.php", { levelID: "42" }), level);
  await Promise.all(waits);
  assert.equal(await up("downloadGJLevel22.php", { levelID: "42" }), level);
  assert.equal(asked.length, 1);
  assert.equal(await up("getGJLevels21.php", { str: "a" }), "search answer");
  // "no such level" is not kept
  assert.equal(await up("downloadGJLevel22.php", { levelID: "7" }), "-1");
  await Promise.all(waits);
  assert.equal(cache.kept.size, 1);
});

test("the song store drops the least recently used when over its budget", () => {
  const ix = { a: [3, 40], b: [1, 40], c: [2, 40] } as Record<string, [number, number]>;
  assert.deepEqual(overBudget(ix, 120), []);
  assert.deepEqual(overBudget(ix, 90), ["b"]);
  assert.deepEqual(overBudget(ix, 30), ["b", "c", "a"]);
});
