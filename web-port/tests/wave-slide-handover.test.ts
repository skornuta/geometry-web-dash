// A wave sliding along a ceiling ramp inside D blocks is handed to the flat
// block the ramp ends at. `collidedWithObjectInternal` measures the edge that
// meets a block pushed 6 units into it for a ship, UFO, wave or swing (win
// 0x391bc1, 0x391c48), now and one step back (0x391ef4 / 0x391f44); either
// clearing the face is a head hit or a landing (0x3923df-0x3923e6,
// 0x392a35-0x392a45). The block's face is hidden under the ramp for the step
// before (the potential-slope scan), so the wave reaches it 3.9 units in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import { setGamemode } from "../src/gd/gamemodes.ts";

const obj = (id: number, x: number, y: number, props: [number, string][] = []) => ({ id, x, y, props: new Map<number, string>(props) });

/** the mouth of a funnel: ramps closing in from above and below onto a 30-unit gap */
function funnel() {
  const objects = [];
  for (let i = 0; i < 4; i++) {
    const x = 285 + 30 * i;
    objects.push(obj(1338, x, 255 - 30 * i, [[5, "1"]]), obj(1755, x, 255 - 30 * i));
    objects.push(obj(1338, x, 15 + 30 * i), obj(1755, x, 15 + 30 * i));
  }
  for (const x of [405, 435]) for (const y of [105, 165]) objects.push(obj(467, x, y), obj(1755, x, y));
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "", objects,
  } as unknown as Level;
  return new CollisionWorld(level, () => ({ w: 30, h: 30 }));
}

function fly(hold: boolean, y: number) {
  const world = funnel();
  const s = createSim(200, 468);
  setGamemode(s.player, "wave");
  s.player.y = y; s.player.yVel = 0;
  if (hold) simPress(s, world);
  while (s.player.x < 440 && !s.dead) simStep(s, world, STEP, hold);
  return s;
}

test("a held wave slides down the ceiling ramp and on under the block after it", () => {
  const s = fly(true, 135);
  assert.equal(s.dead, false, JSON.stringify(s.deathCause));
  assert.equal(s.player.y, 145, "5 under the block's underside at 150");
});

test("a released wave slides up the floor ramp and on over the block after it", () => {
  const s = fly(false, 135);
  assert.equal(s.dead, false, JSON.stringify(s.deathCause));
  assert.equal(s.player.y, 125, "5 over the block's top at 120");
});
