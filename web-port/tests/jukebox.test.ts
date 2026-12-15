import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeNong, activeNongId, activeNongs, addNong, jukeboxSongId, memoryJukebox, nongsFor, removeNong,
  setActiveNong, setJukeboxBackend,
} from "../src/gd/jukebox.ts";

const file = (s: string) => new Blob([s], { type: "audio/mpeg" });

test("a song's id is its own, or minus the level number for one of the game's tracks", () => {
  assert.equal(jukeboxSongId(1234567, undefined), 1234567);
  assert.equal(jukeboxSongId(undefined, 1), -1);
  assert.equal(jukeboxSongId(0, 21), -21);
  assert.equal(jukeboxSongId(undefined, undefined), null);
});

test("an added file plays in its song's place until the original is chosen again", async () => {
  setJukeboxBackend(memoryJukebox());
  assert.equal(await activeNong(-1), null);
  const a = await addNong({ song: -1, name: " Mine ", artist: "", offsetMs: 250, audio: file("a") });
  const b = await addNong({ song: -1, name: "", artist: "x", offsetMs: NaN, audio: file("b") });
  await addNong({ song: 555, name: "Other", artist: "", offsetMs: 0, audio: file("c") });
  assert.deepEqual((await nongsFor(-1)).map((n) => n.name), ["Mine", "Untitled"]);
  assert.equal(activeNongId(-1), b);
  assert.equal((await activeNong(-1))!.offset, 0);
  setActiveNong(-1, a);
  const play = (await activeNong(-1))!;
  assert.equal(play.offset, 0.25);
  assert.match(play.url, /^blob:/);
  assert.deepEqual([...(await activeNongs()).keys()].sort(), [-1, 555]);
  setActiveNong(-1, null);
  assert.equal(await activeNong(-1), null);
});

test("deleting the file that plays goes back to the original", async () => {
  setJukeboxBackend(memoryJukebox());
  const a = await addNong({ song: 9, name: "A", artist: "", offsetMs: 0, audio: file("a") });
  await removeNong(a);
  assert.equal(activeNongId(9), null);
  assert.equal(await activeNong(9), null);
  assert.deepEqual(await nongsFor(9), []);
});

test("a chosen file of another song is not played", async () => {
  setJukeboxBackend(memoryJukebox());
  const a = await addNong({ song: 9, name: "A", artist: "", offsetMs: 0, audio: file("a") });
  setActiveNong(10, a);
  assert.equal(await activeNong(10), null);
});

import { downloadHosted, hostedNongs, parseIndex, setJukeboxIndex, storedSongCount } from "../src/gd/jukebox.ts";

const INDEX = {
  manifest: 1, name: "Song File Hub", id: "song-file-hub-index",
  nongs: { hosted: {
    aaa: { name: "Zed", artist: "A", startOffset: 0, url: "https://example.test/a", songs: [-1], verifiedLevelIDs: [] },
    bbb: { name: "Base After Base", artist: "DJVI", startOffset: 250, url: "https://example.test/b", songs: [-1], verifiedLevelIDs: [13993] },
    ccc: { name: "Other", artist: "C", startOffset: 0, url: "https://example.test/c", songs: [77], verifiedLevelIDs: [] },
    bad: { name: "No file", artist: "", startOffset: 0, url: "javascript:alert(1)", songs: [-1] },
  }, youtube: { yyy: { name: "Video", ytID: "x", songs: [-1] } } },
};

test("an index's hosted songs are listed by the song id they replace", async () => {
  const idx = parseIndex(INDEX);
  assert.deepEqual([...idx.keys()].sort((a, b) => a - b), [-1, 77]);
  setJukeboxIndex(idx);
  assert.deepEqual((await hostedNongs(-1)).map((h) => h.name), ["Base After Base", "Zed"]);
  assert.deepEqual((await hostedNongs(-1, 5)).map((h) => h.key), ["bbb", "aaa"]);
  // the one verified for the level comes first
  const idx2 = parseIndex({ ...INDEX, nongs: { hosted: { ...INDEX.nongs.hosted,
    aaa: { ...INDEX.nongs.hosted.aaa, verifiedLevelIDs: [5] } } } });
  setJukeboxIndex(idx2);
  assert.deepEqual((await hostedNongs(-1, 5)).map((h) => h.key), ["aaa", "bbb"]);
  assert.deepEqual(await hostedNongs(123), []);
  setJukeboxIndex(null);
});

test("a hosted song is downloaded once, kept, and plays", async () => {
  setJukeboxBackend(memoryJukebox());
  const h = parseIndex(INDEX).get(-1)!.find((x) => x.key === "bbb")!;
  let fetched = 0;
  const get = async (url: string) => { fetched++; assert.equal(url, "https://example.test/b"); return file("b"); };
  const id = await downloadHosted(h, get);
  assert.equal(activeNongId(-1), id);
  const n = (await nongsFor(-1))[0];
  assert.equal(n.source, "Song File Hub");
  assert.equal(n.indexId, "bbb");
  assert.equal(n.offsetMs, 250);
  assert.deepEqual(n.verifiedLevels, [13993]);
  setActiveNong(-1, null);
  assert.equal(await downloadHosted(h, get), id);
  assert.equal(fetched, 1);
  assert.equal(activeNongId(-1), id);
  assert.equal(await storedSongCount(), 1);
});

import { isSfxKey, levelAudio, sfxIdOf, sfxKey } from "../src/gd/jukebox.ts";

test("a level's Song and SFX triggers name the other audio it uses", () => {
  const obj = (id: number, song?: string) => ({ id, props: new Map<number, string>(song ? [[392, song]] : []) });
  const used = levelAudio([obj(1), obj(1934, "700"), obj(3602, "55"), obj(1934, "700"), obj(1934, "12"), obj(3602), obj(1934, "0")]);
  assert.deepEqual(used, { songs: [700, 12], sfx: [55] });
});

test("a sound's replacement is filed apart from any song's", async () => {
  setJukeboxBackend(memoryJukebox());
  assert.ok(isSfxKey(sfxKey(55)) && !isSfxKey(55) && !isSfxKey(-21));
  assert.equal(sfxIdOf(sfxKey(55)), 55);
  await addNong({ song: sfxKey(55), name: "Boom", artist: "", offsetMs: 0, audio: file("s") });
  assert.equal(await activeNong(55), null);
  assert.equal((await activeNong(sfxKey(55)))!.name, "Boom");
});
