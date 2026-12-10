// Giga-Hack: the port's own mod menu (not part of the game).
// Smart StartPos ignores the settings stored in a start position and takes them
// from the portals in front of it instead.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { applySmartStart, chosenStartPos, createSim, resetSim, smartStart } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";
import { GIGAHACK_DEFAULTS, GIGAHACK_WINDOWS, parseGigaHack } from "../src/gd/gigahack.ts";

async function start(body: string, smart: boolean) {
  const level = await parseLevelString(`kS38,|;${body}1,1,2,9000,3,-1000;`);
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const sp = chosenStartPos(level)!;
  const s = createSim(0, SPEEDS[1], level, smart ? smartStart(sp) : sp);
  if (smart) applySmartStart(s, world, sp);
  return { s, world, sp };
}

// ship portal, 3x speed, mini and a gravity flip behind the start; a ball portal ahead of it;
// the StartPos itself says "normal-size cube at 1x"
const LEVEL = "1,13,2,300,3,45;1,203,2,450,3,45;1,101,2,600,3,45;1,11,2,750,3,45;1,47,2,2400,3,45;"
  + "1,31,2,1500,3,165,kA2,0,kA4,0;";

test("without Smart StartPos the start position's own settings are used", async () => {
  const { s } = await start(LEVEL, false);
  assert.equal(s.player.mode, "cube");
  assert.equal(s.run.speed, SPEEDS[1]);
  assert.equal(s.player.mini, false);
  assert.equal(s.player.gravityFlipped, false);
});

test("Smart StartPos takes gamemode, speed, size and gravity from the portals before it", async () => {
  const { s } = await start(LEVEL, true);
  assert.equal(s.player.mode, "ship", "the ship portal behind it, not the ball portal ahead");
  assert.equal(s.run.speed, SPEEDS[3]);
  assert.equal(s.player.mini, true);
  assert.equal(s.player.gravityFlipped, true);
  assert.deepEqual([s.player.x, s.player.y, s.player.yVel], [1500, 165, 0], "still standing on the start position");
});

test("a restart on a smart start position lands in the same state", async () => {
  const { s, world, sp } = await start(LEVEL, true);
  resetSim(s, 0, SPEEDS[1], smartStart(sp));
  applySmartStart(s, world, sp);
  assert.equal(s.player.mode, "ship");
  assert.equal(s.run.speed, SPEEDS[3]);
  assert.equal(s.player.x, 1500);
});

test("the menu's settings default on, survive bad storage, and every entry is a real setting", () => {
  assert.deepEqual(parseGigaHack(null), GIGAHACK_DEFAULTS);
  assert.deepEqual(parseGigaHack("{not json"), GIGAHACK_DEFAULTS);
  assert.equal(parseGigaHack('{"smartStartPos":false,"startPosSwitcher":"yes","extra":1}').smartStartPos, false);
  assert.equal(parseGigaHack('{"startPosSwitcher":"yes"}').startPosSwitcher, true, "a mistyped value is ignored");
  for (const w of GIGAHACK_WINDOWS) for (const e of w.entries) assert.ok(e.id in GIGAHACK_DEFAULTS, e.id);
});
