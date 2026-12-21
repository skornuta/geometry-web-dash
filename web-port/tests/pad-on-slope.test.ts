// A pad met on the step the player lands on a slope still launches it
// (Nine Circles 24%: a flipped ball, a ceiling slope and the pad lying on it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";
// @ts-expect-error plain JS module
import { frameSize } from "../scripts/headless.mjs";

test("a pad on a ceiling slope launches a ball that reaches both on the same step", async () => {
  const level = await parseLevelString("kS38,|;1,652,2,520,3,285,4,1,5,1;1,652,2,580,3,315,4,1,5,1;1,35,2,557,3,302,6,-206;1,1,2,3000,3,-1000;");
  const world = new CollisionWorld(level, frameSize, movableGroups(buildTriggers(level)));
  for (const [x, y] of [[474, 215], [476, 216], [477, 219], [478, 222], [480, 223], [483, 228]]) {
    const s = createSim(0, SPEEDS[1], level);
    Object.assign(s.player, { mode: "ball", x, y, yVel: 100, gravityFlipped: true, onGround: false, freeMode: true });
    let fired = false;
    while (s.player.x < 640 && !s.dead) {
      const before = s.player.yVel;
      simStep(s, world, STEP, false);
      if (before >= 0 && s.player.yVel < -400) fired = true;
    }
    assert.ok(fired, `the pad fires from ${x}, ${y}`);
    assert.ok(s.player.y < 280, `the ball leaves the slope from ${x}, ${y} (y ${s.player.y.toFixed(1)})`);
  }
});
