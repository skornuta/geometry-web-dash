// `spiderTestJumpInternal` (win 0x3943f0) and the two lists it asks the layer
// for: the blocks (0x211260) and the damaging objects (0x211620).
import { test } from "node:test";
import assert from "node:assert/strict";
import { freshPlayer, type PlayerState } from "../src/gd/gamemodes.ts";
import { spiderOrbJump, spiderTeleport } from "../src/gd/interactives.ts";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld, type Collider } from "../src/game/collision.ts";
import { createSim, cloneSim, simPress } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";

/** a free-mode spider at (100, 100) under a ceiling whose face is at 400 */
const spider = (over: Partial<PlayerState> = {}): PlayerState =>
  ({ ...freshPlayer(100, 100), mode: "spider", freeMode: true, ...over });
let n = 0;
const box = (kind: Collider["kind"], x0: number, x1: number, y0: number, y1: number, over: Partial<Collider> = {}): Collider =>
  ({ kind, x: (x0 + x1) / 2, y: (y0 + y1) / 2, hw: (x1 - x0) / 2, hh: (y1 - y0) / 2, id: 1, index: n++, groups: [], ...over } as Collider);
const ceiling = () => box("solid", 70, 130, 400, 430);
const land = (p: PlayerState, ...cs: Collider[]) => {
  spiderTeleport(p, { near: () => cs } as never);
  return p.y;
};
const UNDER = 400 - 13.5;

test("a round hazard is met as a circle, not as its box (0x211a0e-0x211bf6)", () => {
  // radius 20 about (120, 250): its box reaches x 100, inside the strip 96..104
  const saw = (x: number) => box("hazard", x - 20, x + 20, 230, 270, { radius: 20 });
  assert.equal(land(spider(), ceiling(), saw(123)), 250, "19 from the strip's edge: touched");
  assert.equal(land(spider(), ceiling(), saw(124)), UNDER, "20 from it: the box overlaps, the circle does not");
});

test("a turned hazard is met as its oriented box (0x211d17, 0x211d2a)", () => {
  // a 40 x 4 bar turned 45 degrees about (x, y): its bounds reach 15.6 either way
  const c = Math.SQRT1_2, r = 22 * c;
  const bar = (x: number, y: number) => box("hazard", x - r, x + r, y - r, y + r, { obb: { hw: 20, hh: 2, cos: c, sin: c } });
  assert.equal(land(spider(), ceiling(), bar(118, 250)), 250, "its end, at x 103.9, is inside the strip");
  // the strip starts at (104, 111.5); the bar's bounds cover that corner, the
  // bar itself runs 19.8 below and to the right of it
  assert.equal(land(spider(), ceiling(), bar(118, 97.5)), UNDER);
});

test("a passable block is in the list and is landed on (0x211517-0x21155e test no such flag)", () => {
  assert.equal(land(spider(), ceiling(), box("solid", 85, 115, 200, 230, { passable: true })), 186.5);
});

test("the jump drops the button on every path (0x39505e)", () => {
  const press = spider(); land(press, ceiling());
  assert.equal(press.holdSpent, true, "the spider's own jump");
  const orb = spider({ mode: "cube" });
  spiderOrbJump(orb, { near: () => [ceiling()] } as never, undefined, new Map());
  assert.equal(orb.holdSpent, true, "off a spider orb or pad");
  const spike = spider(); land(spike, box("hazard", 95, 105, 290, 310));
  assert.equal(spike.holdSpent, true, "ending on a hazard");
});

test("free mode sends it 3000 with nothing in the way (layer+0x311, 0x394488)", () => {
  assert.equal(land(spider()), 100 + 3000 - 13.5);
  assert.equal(land(spider({ y: 4000, gravityFlipped: true })), 1000 + 13.5);
  assert.equal(land(spider({ gravityFlipped: true })), 13.5, "no lower than the ground");
});

test("a slope with the 4 offset is landed on 4 further in (`slopeYPos` +0x448, 0x1a1492-0x1a14ba)", () => {
  // right-angle corner up: a ceiling slope, surface (85, 230) to (115, 200)
  const slope = (id: number) => box("solid", 85, 115, 200, 230, { id, slope: { cx: 1, cy: 1 } });
  assert.equal(land(spider(), slope(289)), 215 - 13.5);
  assert.equal(land(spider(), slope(363)), 215 - 4 - 13.5);
});

test("a spider orb turns its own player only, not the dual's other one (0x399035, 0x39903d)", async () => {
  const level = await parseLevelString("kS38,|;1,3004,2,300,3,200;1,1,2,300,3,405;1,1,2,6000,3,-1000;");
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const s = createSim(300, SPEEDS[1], level);
  Object.assign(s.player, { y: 200, onGround: false });
  s.dual = cloneSim(s);
  Object.assign(s.dual.player, { y: 15, onGround: false, gravityFlipped: true });
  s.dual.run = s.run;
  s.touchedOrb = world.interactives.find((it) => it.id === 3004)!;
  simPress(s, world);
  assert.equal(s.player.gravityFlipped, true, "the cube in the orb went up and turned over");
  assert.equal(s.player.y, 390 - 15);
  assert.equal(s.dual.player.gravityFlipped, true, "the other cube is left as it was");
});
