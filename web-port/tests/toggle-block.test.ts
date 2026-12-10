// Toggle Block (3643), from GD 2.2081 (win): `GameObject::customSetup` 0x191c66 makes it
// object type 36, the toggle orb's type, so `PlayerObject::ringJump` 0x398e57-0x398f41
// handles it the same way — a click while touching it toggles group 51 by key 56
// (and spawns it when turning it on), or only spawns it with key 504. It gives no jump.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import "../src/gd/objectsExtra.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, groupState, movableGroups } from "../src/gd/triggers.ts";

/** the test level: a Toggle Block on the ground at x 300; the cube runs through it, pressing from `clickAtX` for 10 steps */
async function run(block: string, clickAtX: number | null, extra = "") {
  const level = await parseLevelString(`kS38,|;1,3643,2,300,3,15,${block};${extra}1,1,2,3000,3,-1000;`);
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const s = createSim(0, SPEEDS[1], level);
  let held = 0;
  for (let i = 0; i < 240 * 3 && s.player.x < 500; i++) {
    if (clickAtX !== null && held === 0 && s.player.x >= clickAtX) { simPress(s); held = 1; }
    simStep(s, world, STEP, held > 0 && held <= 10);
    if (held) held++;
  }
  return { s, rt: s.triggers!.rt };
}

test("clicking on a Toggle Block turns its group off", async () => {
  const { rt } = await run("51,5,56,0", 300);
  assert.equal(groupState(rt, 5).enabled, false);
});

test("passing through it without clicking does nothing", async () => {
  const { rt } = await run("51,5,56,0", null);
  assert.equal(groupState(rt, 5).enabled, true);
});

test("a click away from it does nothing", async () => {
  const { rt } = await run("51,5,56,0", 150);
  assert.equal(groupState(rt, 5).enabled, true);
});

test("with key 504 it only spawns the group", async () => {
  // group 5 holds a spawn-triggered toggle that turns group 9 off
  const { rt } = await run("51,5,504,1", 300, "1,1049,2,0,3,0,57,5,62,1,51,9;");
  assert.equal(groupState(rt, 5).enabled, true, "group 5 itself is not toggled");
  assert.equal(groupState(rt, 9).enabled, false, "its trigger ran");
});
