// Collision blocks (1816) against the players and each other:
// `checkCollisionBlocks` (win 0x218ec0) first rejects on the upright rects,
// then — when either object has an oriented box — asks `OBB2D::overlaps1Way`
// (0x6e130) both ways. The player's block is always oriented and carries the
// player's rotation (0x2185a0); a 1816 is when its rotation is no multiple of 90.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildCollisionBlocks, buildTriggers, groupState, movableGroups } from "../src/gd/triggers.ts";

/** one step with player 1 at (100, 115) turned `rot`; did the P1-against-block-2 trigger switch group 5 off? */
function touches(rot: number, block: string) {
  const level = parseLevelString(`kS38,|;1,1815,2,0,3,15,138,1,95,2,51,5;${block};1,1,2,6000,3,-1000;`);
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const s = createSim(100, SPEEDS[1], level);
  s.player.y = 115;
  s.player.rotation = rot;
  simStep(s, world, STEP, false);
  return !groupState(s.triggers!.rt, 5).enabled;
}

test("the player's block is turned as the player is", () => {
  // the block's corner is 1 unit inside the upright player square's corner
  const corner = "1,1816,2,129,3,144,80,2";
  assert.equal(touches(0, corner), true, "upright: the squares overlap");
  assert.equal(touches(90, corner), true);
  assert.equal(touches(45, corner), false, "on its point the player's side is 15 from the centre along that diagonal");
  // and a block beside the point is outside the upright rect, which rejects first
  assert.equal(touches(45, "1,1816,2,134,3,115,80,2"), false, "the point reaches x 121.2, but the rects are 4 apart");
});

test("a 1816 turned off the quarter turns is tested as an oriented box", () => {
  const beside = (rot: number) => `1,1816,2,129,3,144,80,2,6,${rot}`;
  assert.equal(touches(0, beside(45)), false, "a diamond: its side passes the player's corner");
  assert.equal(touches(0, beside(180)), true, "a half turn is the same rect");
});

test("a quarter turn swaps the sides of a block's rect", () => {
  const level = parseLevelString("kS38,|;1,1816,2,300,3,100,80,1,128,2,129,1,6,90;1,1816,2,300,3,100,80,2,128,2,129,1,6,30;");
  const [quarter, turned] = buildCollisionBlocks(level);
  assert.deepEqual([quarter.hw, quarter.hh, quarter.rot], [15, 30, undefined]);
  assert.deepEqual([turned.hw, turned.hh, turned.rot], [30, 15, 30]);
});
