import { test } from "node:test";
import assert from "node:assert/strict";
import { emptySearch, searchLevels } from "../src/gd/online.ts";
import { submitRun } from "../src/gd/account.ts";
import { AudioEngine } from "../src/engine/audio.ts";

test("matching searches share a request even when filters were selected in a different order", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("-1"));
  const req = { ...emptySearch(), diffs: [2, 1], lengths: [3, 0] };
  await Promise.all([searchLevels(req), searchLevels({ ...req, diffs: [1, 2], lengths: [0, 3] })]);
  assert.deepEqual(req.diffs, [2, 1]);
  assert.equal(fetch.mock.callCount(), 1);
  await searchLevels(req, 1);
  assert.equal(fetch.mock.callCount(), 2);
});

test("an unavailable relay is not immediately asked again and a later search can succeed", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("offline", { status: 502 }));
  await assert.rejects(searchLevels(emptySearch()), /502/);
  assert.equal(fetch.mock.callCount(), 1);
  fetch.mock.mockImplementation(async () => new Response("-1"));
  assert.equal((await searchLevels(emptySearch())).total, 0);
});

test("overlapping sound triggers share the download and decode", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("sound"));
  const engine = new AudioEngine();
  const decodeAudioData = t.mock.fn(async () => ({ duration: 1 }));
  engine.ctx = { decodeAudioData } as unknown as AudioContext;
  await Promise.all([engine.load("/sound"), engine.load("/sound")]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(decodeAudioData.mock.callCount(), 1);
});

test("late score responses cannot cause repeat uploads or forget a different level", async t => {
  const data = new Map([["gd-web-account", JSON.stringify({ name: "test", token: "test" })]]);
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (k: string) => data.get(k), setItem: (k: string, v: string) => data.set(k, v),
  } });
  t.after(() => { if (old) Object.defineProperty(globalThis, "localStorage", old); else Reflect.deleteProperty(globalThis, "localStorage"); });
  const first = Promise.withResolvers<Response>();
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  fetch.mock.mockImplementationOnce(() => first.promise);
  const run = (id: number, p: number) => submitRun("main", id, p, [], 100);
  const slow = run(1, 10);
  await run(1, 10);
  await run(1, 20);
  await run(2, 30);
  first.resolve(new Response("{}"));
  await slow;
  await run(1, 20);
  await run(2, 30);
  assert.equal(fetch.mock.callCount(), 3);
});
