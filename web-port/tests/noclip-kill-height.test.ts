// With noclip on, the death above the level is skipped like any other, and the
// step has to carry on: returning there left the player frozen in mid-air for
// the rest of the attempt (Geometrical Dominator at 7%, Electrodynamix at 22%).
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, debugFlags, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";

function above(noclip: boolean) {
  const level = { colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "", objects: [] } as unknown as Level;
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }));
  const s = createSim(100, SPEEDS[1]);
  s.player.y = s.killHeight + 50; s.player.yVel = 0;
  debugFlags.noclip = noclip;
  try { for (let i = 0; i < 60; i++) simStep(s, world, STEP, false); } finally { debugFlags.noclip = false; }
  return s;
}

test("above the level a player dies", () => {
  assert.equal(above(false).dead, true);
});

test("with noclip on, a player above the level keeps moving", () => {
  const s = above(true);
  assert.equal(s.dead, false);
  assert.ok(s.player.x > 150, `x ${s.player.x.toFixed(1)}`);
});
