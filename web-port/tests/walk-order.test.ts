// The collision walk's order (`checkCollisions` win 0x2141ac-0x2146ea,
// `collisionCheckObjects` 0x214960): columns left to right, each in the
// objects' creation order, everything acting where it is met; the solids
// collected on the way are resolved afterwards, last collected first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import type { Level } from "../src/gd/level.ts";
import { SPEEDS } from "../src/gd/physics.ts";

function worldOf(objs: { id: number; x: number; y: number; props?: Map<number, string> }[]) {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: objs.map((o) => ({ ...o, props: o.props ?? new Map<number, string>() })),
  } as unknown as Level;
  const sizes: Record<number, { w: number; h: number }> = {
    1: { w: 30, h: 30 }, 8: { w: 30, h: 30 }, 12: { w: 34, h: 86 }, 11: { w: 34.5, h: 77 }, 35: { w: 25, h: 4 }, 36: { w: 36, h: 36 },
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

test("a buffered press reaches a toggle orb met after the jump ring it fired", () => {
  // `ringJump` reads the step's copy of the press (+0x98a), which the jump
  // ring does not clear; each kind of ring has its own latch
  const s = createSim(149, SPEEDS[1]);
  s.player.y = 100; s.player.yVel = -100; s.player.onGround = false;
  simPress(s);
  simStep(s, worldOf([{ id: 36, x: 150, y: 100 }, { id: 1594, x: 150, y: 100 }]), STEP, true);
  assert.ok(s.player.yVel > 0, "the jump ring fired");
  assert.equal(s.usedOrbs.size, 2, "and the toggle orb after it");
});

test("a Claim Touch ring waits for a press made on it and then holds the button", () => {
  const world = worldOf([{ id: 36, x: 150, y: 100, props: new Map([[445, "1"]]) }, { id: 36, x: 150, y: 100 }]);
  const s = createSim(149, SPEEDS[1]);
  s.player.y = 100; s.player.yVel = -100; s.player.onGround = false;
  simStep(s, world, STEP, false);
  assert.equal(s.usedOrbs.size, 0);
  simPress(s);
  simStep(s, world, STEP, true);
  // (win 0x3980bf-0x398193: it fires alone, and +0x985 is cleared)
  assert.equal(s.usedOrbs.size, 1, "the ring listed with it is left");
  assert.equal(s.player.holdSpent, true);
  assert.ok(s.player.yVel > 0);
});

test("a Claim Touch ring is not fired by a press buffered before it is reached", () => {
  const s = createSim(149, SPEEDS[1]);
  s.player.y = 100; s.player.yVel = -100; s.player.onGround = false;
  simPress(s);
  simStep(s, worldOf([{ id: 36, x: 150, y: 100, props: new Map([[445, "1"]]) }]), STEP, true);
  assert.equal(s.usedOrbs.size, 0);
});

test("a mini player's inner box is not shrunk with it", () => {
  // `getObjectRect(0.3, 0.3)` (win 0x393646 -> 0x1976c0) is 0.3 of the mode's
  // width, 9 across for a cube of either size: 19.1 from the block's centre
  // is inside 15 + 4.5 and outside 15 + 4.5 x 0.6
  const s = createSim(129.6, SPEEDS[1]);
  s.player.mini = true; s.player.y = 9;
  simStep(s, worldOf([{ id: 1, x: 150, y: 15 }]), STEP, false);
  assert.equal(s.dead, true);
  const t = createSim(127.6, SPEEDS[1]);
  t.player.mini = true; t.player.y = 9;
  simStep(t, worldOf([{ id: 1, x: 150, y: 15 }]), STEP, false);
  assert.equal(t.dead, false, "touching with the outer box alone");
});

test("a UFO goes into a breakable block's underside and breaks it with its inner box", () => {
  // win 0x392b6e-0x392bc6 (0x3924af-0x3924fa upside down): no head bump
  const world = worldOf([{ id: 143, x: 150, y: 100 }]);
  for (const flip of [false, true]) {
    const s = createSim(140, SPEEDS[1]);
    s.player.mode = "ufo"; s.player.gravityFlipped = flip;
    s.player.y = 73; s.player.yVel = 300; s.player.onGround = false;
    simStep(s, world, STEP, false);
    assert.ok(s.player.y > 73, `not stopped under it: ${s.player.y}`);
    assert.equal(s.destroyed.size, 0, "the outer box alone does not break it");
    for (let i = 0; i < 12 && !s.destroyed.size; i++) simStep(s, world, STEP, false);
    assert.equal(s.dead, false);
    assert.equal(s.destroyed.size, 1);
    assert.ok(s.player.y > 80.5, `broken from ${s.player.y}`);
  }
  // a ship is stopped under it
  const s = createSim(140, SPEEDS[1]);
  s.player.mode = "ship"; s.player.y = 73; s.player.yVel = 300; s.player.onGround = false;
  simStep(s, world, STEP, true);
  assert.equal(s.player.y, 70);
});

test("a later column of the walk reads the rect a mode portal's turn has marked", () => {
  // win 0x2149b8: a tilted wave turned cube keeps the wave's rect for the
  // rest of the portal's column and meets the next column with the cube's
  const run = (padX: number) => {
    const s = createSim(197, SPEEDS[1]);
    s.player.mode = "wave"; s.player.y = 100; s.player.onGround = false; s.player.rotation = 30;
    simStep(s, worldOf([{ id: 12, x: 190, y: 100 }, { id: 35, x: padX, y: 88 }]), STEP, false);
    assert.equal(s.player.mode, "cube");
    return s.player.yVel;
  };
  assert.ok(run(205) > 400, "the pad in the next column is inside the cube's rect");
  assert.ok(run(195) < 0, "the pad after the portal in its own column is outside the wave's");
});
