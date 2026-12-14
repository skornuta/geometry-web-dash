// The spider's teleport stops at a spike in its way. `spiderTestJumpInternal`
// (win 0x3943f0) gathers the damaging objects in a strip 8 units wide down the
// middle of the player (`damagingObjectsInRect`, 0x3948c4) and, when the
// nearest one lies before the block it would land on, lands on that object
// instead (0x394f60-0x394fc7) - where the step's collision kills it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import { setGamemode } from "../src/gd/gamemodes.ts";
import { SPEEDS } from "../src/gd/physics.ts";

const obj = (id: number, x: number, y: number) => ({ id, x, y, props: new Map<number, string>() });

/** a spider on the ground under a ceiling at y 225 clicks at x 400; `spikeX` puts a spike (id 8) half-way up */
function clickUnder(spikeX: number | null) {
  const ceiling = Array.from({ length: 20 }, (_, i) => obj(1, 250 + i * 30, 225));
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [...ceiling, ...(spikeX === null ? [] : [obj(8, spikeX, 110)])],
  } as unknown as Level;
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }));
  const s = createSim(330, SPEEDS[1]);
  setGamemode(s.player, "spider");
  let n = 0;
  while (s.player.x < 399 && n++ < 400) simStep(s, world, STEP, false);
  assert.ok(s.player.onGround && !s.dead, "the spider is running on the ground");
  simPress(s, world);
  const landedAt = s.player.y;
  simStep(s, world, STEP, true);
  return { s, landedAt };
}

test("with nothing in the way the spider lands under the ceiling", () => {
  const { s, landedAt } = clickUnder(null);
  assert.ok(Math.abs(landedAt - (210 - 13.5)) < 0.01, `rests under the block (y ${landedAt})`);
  assert.equal(s.dead, false);
});

test("a spike in its column is where it lands, and it dies there", () => {
  const { s, landedAt } = clickUnder(400);
  assert.equal(landedAt, 110, "the teleport ends on the spike");
  assert.equal(s.dead, true);
});

test("a spike beside the 8-unit strip is passed", () => {
  // the spike's 6-wide box ends 3 from its centre; 12 ahead leaves it outside the strip
  const { s, landedAt } = clickUnder(412);
  assert.ok(Math.abs(landedAt - (210 - 13.5)) < 0.01, `rests under the block (y ${landedAt})`);
  assert.equal(s.dead, false);
});
