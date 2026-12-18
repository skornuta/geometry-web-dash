import test from "node:test";
import assert from "node:assert/strict";
import { levelHosts } from "../proxy/levelHosts.js";
import { handle } from "../proxy/relay.js";

test("a paused level host falls back once without sharing its key or running verification", async () => {
  const calls: string[] = [];
  const host = levelHosts({
    LEVEL_URL: "https://primary/levels", RENDER_KEY: "first",
    HELPER_URL: "https://backup/", HELPER_KEY: "second",
  }, async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.body, "query");
    assert.equal(new Headers(init.headers).get("X-Relay-Key"), url.includes("primary") ? "first" : "second");
    return url.includes("primary") ? new Response("paused", { status: 429 }) : new Response("levels");
  });
  for (let i = 0; i < 2; i++) {
    const res = await host!.fetch(new Request("https://bridge", { method: "POST", body: "query" }));
    assert.equal(await res.text(), "levels");
  }
  assert.deepEqual(calls, ["https://primary/levels", "https://backup/api/gd.mjs", "https://backup/api/gd.mjs"]);
});

test("a host's HTML error page is never stored as level data", async () => {
  const host = levelHosts({ LEVEL_URL: "https://other/levels", RENDER_KEY: "test" }, async () => new Response("<html>"));
  assert.equal((await host!.fetch(new Request("https://bridge"))).status, 503);
});

test("library songs skip the metadata lookup", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("audio"));
  let lookups = 0;
  const response = await handle(new Request("https://relay/song?id=10002867"), { upstream: async () => { lookups++; return ""; } });
  assert.equal(response.status, 200);
  assert.equal(String(fetch.mock.calls[0].arguments[0]), "https://geometrydashfiles.b-cdn.net/music/10002867.ogg");
  assert.equal(lookups, 0);
});
