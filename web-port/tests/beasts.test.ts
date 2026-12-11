// The animated monsters: parts from the game's own AnimDescs
// (scripts/gen-beasts.mjs -> src/gd/beasts.ts) and what they play
// (src/gd/beastAnim.ts, from `AnimatedGameObject` in the 2.2081 binary).
import { test } from "node:test";
import assert from "node:assert/strict";
import { BEASTS } from "../src/gd/beasts.ts";
import {
  advanceBeast, animationForID, beastPart, BEAST_TWEEN, clipFrame, freshBeastState, nextAnimation, playBeast,
} from "../src/gd/beastAnim.ts";

test("GJBeast01 (918) bites with two parts by tag, 16 frames at 0.025 s, looped", () => {
  const b = BEASTS.get(918)!;
  const bite = b.clips[b.anim];
  assert.equal(b.anim, "bite");
  assert.equal(bite.frames.length, 16);
  assert.equal(bite.delay, 0.025);
  assert.equal(bite.looped, true);
  // tag 0 is the jaw (_02), tag 1 the head (_01), which sits above it
  assert.deepEqual(bite.frames[0].map((p) => p!.frame), ["GJBeast01_02_001.png", "GJBeast01_01_001.png"]);
  assert.ok(bite.frames[0][1]!.y > bite.frames[0][0]!.y);
  // frame 5 has the jaw open
  const jaw5 = clipFrame(bite, 5 * 0.025 + 1e-6)[0]!;
  assert.ok(Math.abs(jaw5.rot - -23.78) < 0.01 && Math.abs(jaw5.y - -19.8) < 0.01);
  assert.equal(clipFrame(bite, 16 * 0.025)[0], bite.frames[0][0], "wraps after 0.4 s");
});

test("every animation the object definitions list is there, for every monster", () => {
  assert.deepEqual(Object.keys(BEASTS.get(1584)!.clips), [
    "idle01", "idle02", "idle03", "attack01", "attack02", "attack02_loop", "attack02_end", "sleep", "sleep_loop", "sleep_end"]);
  assert.equal(Object.keys(BEASTS.get(2012)!.clips).length, 9);
  for (const b of BEASTS.values()) assert.ok(b.clips[b.anim], b.name);
});

test("a part's texture can change frame to frame (GJBeast04's body, tag 0)", () => {
  const b = BEASTS.get(1584)!;
  const textures = new Set(Object.values(b.clips).flatMap((c) => c.frames.map((f) => f[0]?.frame)).filter(Boolean));
  assert.ok(textures.size > 1, [...textures].join());
});

test("the black sludge (919) is a base and two blobs on GJ_GameSheet", () => {
  const s = BEASTS.get(919)!;
  assert.equal(s.sheet, "game");
  assert.equal(s.clips.loop.frames.length, 11);
  const f = s.clips.loop.frames[0];
  assert.equal(f.length, 3);
  assert.equal(f[1]!.frame, "dA_blackSludge_02_001.png");
  assert.ok(f[1]!.x === 7.25 && f[1]!.y === 6.875 && Math.abs(f[1]!.sy - 1.325) < 1e-3);
  assert.equal(s.glows.length, 0);
});

test("animationForID: key 76 per object; anything else is nothing", () => {
  assert.equal(animationForID(918, 1), "attack01");
  assert.equal(animationForID(1584, 9), "attack02_loop");
  assert.equal(animationForID(2012, 8), "fromAttack03");
  assert.equal(animationForID(918, 4), "");
  assert.equal(animationForID(918, -1), "");
  assert.equal(animationForID(1327, 0), "");
});

test("animationFinished: the chains and the random idles", () => {
  assert.equal(nextAnimation(918, "attack01", 0), "attack01_loop");
  assert.equal(nextAnimation(918, "attack01_end", 0), "bite");
  assert.equal(nextAnimation(1584, "sleep", 0), "sleep_loop");
  assert.equal(nextAnimation(1584, "idle01", 0.81), "idle02");
  assert.equal(nextAnimation(1584, "idle01", 0.8), "idle01");
  assert.equal(nextAnimation(1328, "idle01", 0.85), "idle01");
  assert.equal(nextAnimation(2012, "toAttack03", 0), "attack03");
  assert.equal(nextAnimation(2012, "toAttack01", 0), "attack01");
});

test("a trigger tweens 0.05 s into frame 1, then the chain runs on from its end", () => {
  const b = BEASTS.get(918)!;
  const st = freshBeastState(b, 0, 0);
  playBeast(918, st, 1, 1);
  assert.equal(st.anim, "attack01");
  assert.equal(st.start, 1 + BEAST_TWEEN);
  // halfway through the tween the jaw is between the bite pose and attack01's frame 1
  const from = clipFrame(b.clips.bite, 1)[0]!, to = b.clips.attack01.frames[0][0]!;
  const mid = beastPart(b, st, 0, 1 + BEAST_TWEEN / 2)!;
  assert.ok(Math.abs(mid.y - (from.y + to.y) / 2) < 1e-9);
  // attack01 is 3 frames x 0.025 s: then attack01_loop
  advanceBeast(918, b, st, 1 + BEAST_TWEEN + 3 * 0.025 + 1e-6, () => 0);
  assert.equal(st.anim, "attack01_loop");
  assert.equal(st.from, null);
});

test("an unknown key 76 changes nothing", () => {
  const b = BEASTS.get(1327)!;
  const st = freshBeastState(b, 0, 0.5);
  playBeast(1327, st, 0, 2);
  assert.equal(st.anim, "idle01");
  assert.equal(st.start, -0.5);
});
