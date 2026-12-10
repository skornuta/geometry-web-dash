// Gravity (blue) pad, id 67, from GD 2.2081 (win), its branch of
// `GJBaseGameLayer::collisionCheckObjects` 0x2158f9-0x215a11:
// - it acts only when it faces the way the player's gravity points (`isFacingDown`
//   0x1a1910 == the player's flipped flag, 0x215912-0x215921);
// - then, if the object can still be activated (0x2178c0), `propellPlayer(0.8)`
//   (0x2159d5: 0.8 x 16 per step, x 0.8 mini, x 0.6 ball/spider/swing) and the
//   flip (0x2159f2), which halves the velocity (`PlayerObject::flipGravity` 0x39a2d4).
// Nothing in that branch looks at other pads: a second pad on the opposite surface
// fires even while the first is still being touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";

/** the test level: `body` plus a far block; runs the cube to `untilX` and records each gravity change */
async function run(body: string, untilX: number) {
  const level = await parseLevelString(`kS38,|;${body}1,1,2,6000,3,-1000;`);
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const s = createSim(0, SPEEDS[1], level);
  const flips: { x: number; flipped: boolean; vy: number }[] = [];
  let was = s.player.gravityFlipped;
  for (let i = 0; i < 240 * 8 && s.player.x < untilX && !s.dead; i++) {
    simStep(s, world, STEP, false);
    if (s.player.gravityFlipped !== was) { was = s.player.gravityFlipped; flips.push({ x: s.player.x, flipped: was, vy: s.player.yVel }); }
  }
  return { s, flips };
}
/** a ceiling of blocks at y, from x0 to x1 */
const row = (x0: number, x1: number, y: number) => { let o = ""; for (let x = x0; x <= x1; x += 30) o += `1,1,2,${x},3,${y};`; return o; };

test("a floor pad flips an upright cube and launches it at 0.8 x 16, halved by the flip", async () => {
  const { flips } = await run("1,67,2,300,3,2;", 330);
  assert.equal(flips.length, 1);
  assert.equal(flips[0].flipped, true);
  // 0.8 x 16 x 54 = 691.2 u/s, halved = 345.6, less the gravity of the steps since
  assert.ok(flips[0].vy > 300 && flips[0].vy <= 345.6 + 1e-6, `launch ${flips[0].vy}`);
});

test("a pad that faces the wrong way for the player's gravity does nothing", async () => {
  // a ceiling pad (rotated 180) down at floor level, met by an upright cube
  const { flips } = await run("1,67,2,300,3,20,6,180;", 400);
  assert.equal(flips.length, 0);
});

test("a ceiling pad fires while the floor pad under it is still being touched", async () => {
  // a corridor 37 high: the floor pad (box y 0..6) throws the cube 1.4 a step, and
  // the ceiling pad's box (y 31..37) is reached while the cube is still inside the
  // floor pad's. The game flips it straight back; it must not stay on the ceiling.
  const body = "1,67,2,300,3,3;" + row(210, 600, 52) + "1,67,2,300,3,34,6,180;";
  const { s, flips } = await run(body, 500);
  assert.equal(flips.length, 2, `flipped up and back: ${JSON.stringify(flips)}`);
  assert.equal(flips[1].flipped, false);
  assert.ok(flips[1].x - flips[0].x < 12, "within a few steps of the first");
  assert.equal(s.dead, false);
});

test("two pads stacked on the same floor flip once, not twice", async () => {
  const { flips } = await run("1,67,2,300,3,2;1,67,2,306,3,2;", 400);
  assert.equal(flips.length, 1);
});
