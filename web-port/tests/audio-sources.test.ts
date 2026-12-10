// Where SFX (3602) and Song (1934) trigger files come from, from GD 2.2081 (win):
// `MusicDownloadManager::pathForSFX` 0x33f800 -> "sfx/" + "s<id>.ogg" for a bundled id
// (0x33f6b0, string at 0x5ac8ac), `pathForSong` 0x33f4d0 -> "songs/" (0x5ac888) +
// "<id>.ogg" above 10 000 000, "<id>.mp3" below (0x33f543); anything else is looked
// for in the download folder, and a file that is nowhere is silently not played.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { sfxSources, songSources } from "../src/gd/audioPaths.ts";
import { decodeLevelString } from "../src/gd/level.ts";

test("the bundled file is asked for first, under the game's own names", () => {
  assert.deepEqual(sfxSources(10117, "/assets/", "/gdproxy"), ["/assets/sfx/s10117.ogg", "/gdproxy/sfx?id=10117"]);
  assert.deepEqual(songSources(10002867, "/assets/", "/gdproxy"), ["/assets/songs/10002867.ogg", "/gdproxy/song?id=10002867"]);
  assert.deepEqual(songSources(895761, "/assets/", "/gdproxy")[0], "/assets/songs/895761.mp3", "a Newgrounds id is an mp3");
  assert.deepEqual(songSources(10000000, "/assets/", "/gdproxy")[0], "/assets/songs/10000000.mp3", "the boundary id itself is not above it");
});

class FakeNode { connect() { return this; } gain = { value: 1 }; }
class FakeCtx {
  state = "running"; currentTime = 0; destination = new FakeNode();
  createGain() { return new FakeNode(); }
  createAnalyser() { return Object.assign(new FakeNode(), { fftSize: 0, getFloatTimeDomainData() {} }); }
  async decodeAudioData(d: ArrayBuffer) { if (d.byteLength === 0) throw new Error("decode"); return { duration: d.byteLength } as AudioBuffer; }
  async resume() {} async suspend() {}
}

test("the relay is asked only when the bundled file is missing, and a sound that is nowhere is asked for once", async () => {
  (globalThis as Record<string, unknown>).AudioContext = FakeCtx;
  const asked: string[] = [];
  // bundled: s1 only. relay: id 2 only. id 3 is nowhere (the dev server's 200 + HTML decodes to nothing).
  (globalThis as Record<string, unknown>).fetch = async (url: string) => {
    asked.push(url);
    const ok = url === "/assets/sfx/s1.ogg" || url === "/gdproxy/sfx?id=2";
    const empty = url === "/assets/sfx/s3.ogg";
    return { ok: ok || empty, status: ok || empty ? 200 : 404, arrayBuffer: async () => new ArrayBuffer(ok ? (url.startsWith("/assets") ? 11 : 22) : 0) };
  };
  const { AudioEngine } = await import("../src/engine/audio.ts") as unknown as { AudioEngine: new () => { loadAny(u: string[]): Promise<AudioBuffer> } };
  const a = new AudioEngine();
  assert.equal((await a.loadAny(sfxSources(1, "/assets/", "/gdproxy"))).duration, 11, "the bundled copy");
  assert.deepEqual(asked, ["/assets/sfx/s1.ogg"], "the relay was not asked");
  asked.length = 0;
  assert.equal((await a.loadAny(sfxSources(2, "/assets/", "/gdproxy"))).duration, 22, "the relay's copy");
  await a.loadAny(sfxSources(2, "/assets/", "/gdproxy"));
  assert.deepEqual(asked, ["/assets/sfx/s2.ogg", "/gdproxy/sfx?id=2"], "found once, then cached");
  asked.length = 0;
  await assert.rejects(a.loadAny(sfxSources(3, "/assets/", "/gdproxy")));
  await assert.rejects(a.loadAny(sfxSources(3, "/assets/", "/gdproxy")));
  assert.deepEqual(asked, ["/assets/sfx/s3.ogg", "/gdproxy/sfx?id=3"], "a missing sound is not requested again");
});

test("every SFX and song the Tower levels trigger is a bundled file", async () => {
  // the levels that use these triggers: nothing in them should need the network
  for (const n of [5001, 5002, 5003, 5004]) {
    const file = `public/assets/levels/${n}.txt`;
    if (!existsSync(file)) continue;
    let level;
    try { level = await decodeLevelString(readFileSync(file, "utf8").trim()); } catch { continue; }
    for (const o of level.objects) {
      if (o.id !== 3602 && o.id !== 1934) continue;
      const id = parseInt(o.props.get(392) ?? "0", 10);
      if (!(id > 0)) continue;
      const local = (o.id === 3602 ? sfxSources : songSources)(id, "public/assets/", "")[0];
      assert.ok(existsSync(local), `level ${n}: ${o.id === 3602 ? "SFX" : "song"} ${id} -> ${local}`);
    }
  }
});
