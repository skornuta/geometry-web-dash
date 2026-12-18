// Saved Levels (src/gd/savedLevels.ts): what is kept, the list's order, delete.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deleteSaved, getSaved, listSaved, memoryBackend, savedSongUrl, saveLevel, setSavedBackend } from "../src/gd/savedLevels.ts";
import type { OnlineLevel } from "../src/gd/online.ts";

const row = (id: number, name: string) => ({ id, name, author: "someone" }) as OnlineLevel;
const dl = (data: string) => ({ name: "from the server", data, songLevel: 1, customSongId: null, onlineId: 1 });

test("a saved level keeps its download and its search row, under the row's name", async () => {
  setSavedBackend(memoryBackend());
  await saveLevel(row(7, "Nine Circles"), dl("H4sI-level-string"), 1000);
  const got = await getSaved(7);
  assert.equal(got?.custom.data, "H4sI-level-string");
  assert.equal(got?.custom.name, "Nine Circles");
  assert.equal(got?.level.author, "someone");
  assert.equal(await getSaved(8), undefined);
});

test("the list is newest first, and saving again replaces the copy and moves it up", async () => {
  setSavedBackend(memoryBackend());
  await saveLevel(row(1, "a"), dl("one"), 1000);
  await saveLevel(row(2, "b"), dl("two"), 2000);
  await saveLevel(row(3, "c"), dl("three"), 3000);
  assert.deepEqual((await listSaved()).map((s) => s.id), [3, 2, 1]);
  await saveLevel(row(1, "a"), dl("one, updated"), 4000);
  const list = await listSaved();
  assert.deepEqual(list.map((s) => s.id), [1, 3, 2]);
  assert.equal(list[0].custom.data, "one, updated");
  assert.equal(list.length, 3);
});

test("delete removes only that level", async () => {
  setSavedBackend(memoryBackend());
  await saveLevel(row(1, "a"), dl("one"), 1000);
  await saveLevel(row(2, "b"), dl("two"), 2000);
  await deleteSaved(1);
  assert.deepEqual((await listSaved()).map((s) => s.id), [2]);
  assert.equal(await getSaved(1), undefined);
});

test("a saved level's song is downloaded once, kept, and dropped with the last level that uses it", async () => {
  const backend = memoryBackend();
  setSavedBackend(backend);
  const withSong = (data: string) => ({ ...dl(data), songLevel: null, customSongId: 555 });
  await saveLevel(row(1, "a"), withSong("one"), 1000);
  await saveLevel(row(2, "b"), withSong("two"), 2000);
  let fetched = 0;
  const fetchSong = async () => { fetched++; return new Blob(["audio"]); };
  assert.ok(await savedSongUrl(555, "https://relay/song?id=555", 1, fetchSong));
  assert.ok(await savedSongUrl(555, "https://relay/song?id=555", 1, fetchSong));
  assert.equal(fetched, 1, "the second time it comes from the kept copy");
  // with the server down the kept copy still plays
  assert.ok(await savedSongUrl(555, "x", 1, async () => { throw new Error("offline"); }));
  await deleteSaved(1);
  assert.ok(await backend.getSong(555), "level 2 still uses the song");
  await deleteSaved(2);
  assert.equal(await backend.getSong(555), undefined);
});

test("a song is not kept for a level that is not saved, and a failed download gives nothing", async () => {
  const backend = memoryBackend();
  setSavedBackend(backend);
  assert.ok(await savedSongUrl(9, "u", 77, async () => new Blob(["audio"])));
  assert.equal(await backend.getSong(9), undefined);
  assert.equal(await savedSongUrl(9, "u", 77, async () => { throw new Error("offline"); }), undefined);
});

test("two requests for the same song share one download", async t => {
  setSavedBackend(memoryBackend());
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("audio"));
  const urls = await Promise.all([savedSongUrl(12, "song", undefined), savedSongUrl(12, "song", undefined)]);
  assert.ok(urls.every(Boolean));
  assert.equal(fetch.mock.callCount(), 1);
  for (const url of urls) URL.revokeObjectURL(url!);
});
