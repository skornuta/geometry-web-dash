// The collision walk's order (`checkCollisions` win 0x2141ac-0x2146ea,
// `collisionCheckObjects` 0x214960): columns left to right, each in the
// objects' creation order, everything acting where it is met; the solids
// collected on the way are resolved afterwards, last collected first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import type { Level } from "../src/gd/level.ts";
import { SPEEDS } from "../src/gd/physics.ts";

function worldOf(objs: { id: number; x: number; y: number; props?: Map<number, string> }[]) {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: objs.map((o) => ({ ...o, props: o.props ?? new Map<number, string>() })),
  } as unknown as Level;
  const sizes: Record<number, { w: number; h: number }> = {
    1: { w: 30, h: 30 }, 8: { w: 30, h: 30 }, 11: { w: 34.5, h: 77 }, 35: { w: 25, h: 4 }, 36: { w: 36, h: 36 },
    143: { w: 30, h: 30 }, 1594: { w: 36, h: 36 },
  };
  return new CollisionWorld(level, (id) => sizes[id] ?? null);
}

test("the solids are resolved last collected first", () => {
  // a cube 7 into a floor block, beside a block 9 higher: lifted onto the
  // floor first it is within reach of the higher block's top and steps up
  const floor = { id: 1, x: 105, y: 15 }, step = { id: 1, x: 135, y: 24 };
  const run = (objs: typeof floor[]) => {
    const s = createSim(111, SPEEDS[1]);
    s.player.y = 38; s.player.yVel = -480; s.player.onGround = false;
    simStep(s, worldOf(objs), STEP, false);
    return s.player.y;
  };
  assert.equal(run([step, floor]), 54, "the floor, listed last, is resolved first");
  assert.equal(run([floor, step]), 45, "the step, listed last, is resolved first and is out of reach");
});

test("a pad and a portal act in the order the walk meets them", () => {
  const pad = { id: 35, x: 150, y: 2 }, portal = { id: 11, x: 150, y: 30 };
  const run = (objs: typeof pad[]) => {
    const s = createSim(149, SPEEDS[1]);
    simStep(s, worldOf(objs), STEP, false);
    return s.player;
  };
  const padFirst = run([pad, portal]), portalFirst = run([portal, pad]);
  assert.equal(padFirst.gravityFlipped, true);
  assert.equal(portalFirst.gravityFlipped, true);
  assert.ok(padFirst.yVel > 0, `the pad fired the right way up, then the portal halved it: ${padFirst.yVel}`);
  assert.ok(portalFirst.yVel < 0, `the pad fired on a flipped player: ${portalFirst.yVel}`);
});

test("an object in an earlier column is met first whatever its place in the level", () => {
  // the portal's column (0) comes before the pad's (1)
  const pad = { id: 35, x: 105, y: 2 }, portal = { id: 11, x: 95, y: 30 };
  const s = createSim(99, SPEEDS[1]);
  simStep(s, worldOf([pad, portal]), STEP, false);
  assert.ok(s.player.yVel < 0, `the pad fired on a flipped player: ${s.player.yVel}`);
});
