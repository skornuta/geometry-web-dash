// End trigger (3600), from GD 2.2081 (win): it is not in `EffectGameObject::triggerObject`'s
// tables; `EndTriggerGameObject::triggerObject` 0x4bccd0 calls
// `PlayLayer::activatePlatformerEndTrigger` 0x3ac2d0, which returns once the level has
// ended (0x3ac2f4), spawns group 51 (0x3ac308-0x3ac33b) and marks the level complete
// (0x3ac348). So it ends the level when it is activated, not when it is walked past.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, groupState, movableGroups } from "../src/gd/triggers.ts";

/** the test level: `body`, with one far block so the level's own end is at x 6000+ */
async function run(body: string, untilX: number) {
  const level = await parseLevelString(`kS38,|;${body}1,1,2,6000,3,-1000;`);
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const s = createSim(0, SPEEDS[1], level);
  for (let i = 0; i < 240 * 6 && s.player.x < untilX && !s.ended; i++) simStep(s, world, STEP, false);
  return s;
}

test("an End trigger ends the level on the step the player passes it", async () => {
  const s = await run("1,3600,2,300,3,15;", 900);
  assert.equal(s.ended, true);
  assert.ok(s.player.x >= 300 && s.player.x < 300 + SPEEDS[1] * STEP + 1e-6, `locked on the passing step, x ${s.player.x}`);
  assert.equal(s.endByTrigger, true);
});

test("a touch-triggered End trigger out of reach does not end the level when walked past", async () => {
  const s = await run("1,3600,2,300,3,600,11,1;", 900);
  assert.equal(s.ended, false);
});

test("a touch-triggered End trigger ends the level when touched", async () => {
  const s = await run("1,3600,2,300,3,15,11,1;", 900);
  assert.equal(s.ended, true);
});

test("a spawn-triggered End trigger waits for its spawn, and spawns its own group 51 first", async () => {
  const idle = await run("1,3600,2,300,3,15,57,4,62,1,51,5;", 900);
  assert.equal(idle.ended, false, "never spawned: walking past it does nothing");
  // spawn trigger at x 600 spawns group 4 (the End trigger); its group 5 holds a toggle-off of group 9
  const s = await run("1,3600,2,300,3,15,57,4,62,1,51,5;1,1268,2,600,3,15,51,4;1,1049,2,0,3,0,57,5,62,1,51,9;", 900);
  assert.equal(s.ended, true);
  assert.ok(s.player.x >= 600, `ended at the spawn, x ${s.player.x}`);
  assert.equal(groupState(s.triggers!.rt, 9).enabled, false, "group 51 was spawned");
});

test("an End trigger whose group is toggled off does nothing", async () => {
  const s = await run("1,1049,2,100,3,15,51,4;1,3600,2,300,3,15,57,4;", 900);
  assert.equal(s.ended, false);
});

// `activatePlatformerEndTrigger` 0x3ac35f-0x3ac3c5: the player is sent to the
// trigger, or to the main object of key 71's group; keys 460 / 461 / 487 are
// No Effects, No SFX and Instant
test("the ending is told where to send the player and which options are set", async () => {
  const plain = await run("1,3600,2,300,3,115;", 900);
  assert.deepEqual(plain.endAt, { x: 300, y: 115, noEffects: false, noSFX: false, instant: false });
  const aimed = await run("1,3600,2,300,3,115,71,8,460,1,487,1;1,1,2,700,3,405,57,8;", 900);
  assert.deepEqual(aimed.endAt, { x: 700, y: 405, noEffects: true, noSFX: false, instant: true });
  const touched = await run("1,3600,2,300,3,15,11,1,461,1;", 900);
  assert.deepEqual(touched.endAt, { x: 300, y: 15, noEffects: false, noSFX: true, instant: false });
});

// `checkSpawnObjects` (win 0x21a8f0) never reads the player's reverse state: a
// position trigger is passed once x >= its own, unless the channel's own flag
// turns the test round (0x21aa8d-0x21aac6)
test("a reversed player does not end the level at an End trigger still ahead on the right", async () => {
  const level = await parseLevelString("kS38,|;1,3600,2,300,3,15;1,1,2,6000,3,-1000;");
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const s = createSim(150, SPEEDS[1], level);
  s.player.reversed = true;
  for (let i = 0; i < 30; i++) simStep(s, world, STEP, false);
  assert.ok(s.player.x < 150, `moving left, x ${s.player.x}`);
  assert.equal(s.ended, false);
});
