// A click that fires an orb is the orb's: the UFO does not flap on it too.
// Under a blue orb the flap pointed along the new gravity and cancelled the
// orb's launch, so the UFO turned back instead of carrying on to the far side.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import { setGamemode } from "../src/gd/gamemodes.ts";
import { SPEEDS } from "../src/gd/physics.ts";

test("a UFO holding a click on a blue orb keeps the orb's launch", () => {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [{ id: 84, x: 400, y: 100, props: new Map<number, string>() }],
  } as unknown as Level;
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }));
  const s = createSim(380, SPEEDS[1]);
  const p = s.player;
  setGamemode(p, "ufo");
  p.y = 100; p.yVel = 0;
  simStep(s, world, STEP, false);
  simPress(s, world);
  for (let i = 0; i < 20; i++) simStep(s, world, STEP, true);
  assert.equal(p.gravityFlipped, true);
  assert.ok(p.yVel > 0 && p.y > 110, `still rising after the orb (y ${p.y.toFixed(1)}, yVel ${p.yVel.toFixed(1)})`);
});
