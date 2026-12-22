// The spider's jump, `spiderTestJumpInternal` (win 0x3943f0), rule by rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { freshPlayer, type PlayerState } from "../src/gd/gamemodes.ts";
import { spiderTeleport } from "../src/gd/interactives.ts";
import type { Collider } from "../src/game/collision.ts";

/** a free-mode spider at (100, 100): half-size 13.5, sent 3000 with nothing above it (layer+0x311, win 0x394488) */
const spider = (over: Partial<PlayerState> = {}): PlayerState =>
  ({ ...freshPlayer(100, 100), mode: "spider", freeMode: true, ...over });
let n = 0;
const box = (kind: Collider["kind"], x0: number, x1: number, y0: number, y1: number, slope?: Collider["slope"]): Collider =>
  ({ kind, x: (x0 + x1) / 2, y: (y0 + y1) / 2, hw: (x1 - x0) / 2, hh: (y1 - y0) / 2, id: 1, index: n++, slope } as Collider);
const land = (p: PlayerState, ...cs: Collider[]) => {
  spiderTeleport(p, { near: () => cs } as never);
  return p.y;
};
const TOP = 100 + 3000 - 13.5;

test("spider jump: a reversed player's column is the strip beyond its front edge (0x394807)", () => {
  const ahead = box("solid", 115, 145, 200, 230), over = box("solid", 90, 112, 300, 330);
  assert.equal(land(spider(), ahead), TOP, "forwards, a block past the column's end is not seen");
  assert.equal(land(spider(), over), 286.5);
  assert.equal(land(spider({ reversed: true }), ahead), 186.5);
  assert.equal(land(spider({ reversed: true }), over), TOP, "reversed, the block over its centre is not seen");
});

test("spider jump: a hazard wins only after the wider column's blocks are tried (0x39490b-0x394fc7)", () => {
  const spike = box("hazard", 95, 105, 290, 310);
  const behind = box("solid", 80, 95, 200, 230), front = box("solid", 100, 130, 400, 430);
  assert.equal(land(spider(), spike), 300, "no block at all: the hazard's position");
  assert.equal(land(spider(), spike, behind), 186.5, "no block in the column: the box's own blocks count");
  assert.equal(land(spider(), spike, front), 300, "the hazard is nearer than every block");
  assert.equal(land(spider(), spike, front, behind), 186.5, "the second pass finds the block behind the centre");
  assert.equal(land(spider(), front, behind), 386.5, "without a hazard there is no second pass");
});

test("spider jump: a block ahead is passed over when the landing overlaps another (0x394c86-0x394e24)", () => {
  const ahead = box("solid", 105, 135, 200, 230);
  // too low to land on, but in the list; shrunk by 2 it reaches 193 or 172
  assert.equal(land(spider(), ahead, box("solid", 112, 140, 80, 195)), TOP);
  assert.equal(land(spider(), ahead, box("solid", 112, 140, 80, 174)), 186.5, "2 shorter, it misses the box at 173");
  // a block that starts at or behind the centre is taken without the test
  assert.equal(land(spider(), box("solid", 100, 130, 200, 230), box("solid", 112, 140, 80, 195)), 186.5);
});

test("spider jump: a slope facing the player is landed on at its surface (0x394ae1-0x394bb7)", () => {
  // right-angle corner up: the surface runs (85, 230) to (115, 200)
  assert.equal(land(spider(), box("solid", 85, 115, 200, 230, { cx: 1, cy: 1 })), 215 - 13.5);
  assert.equal(land(spider(), box("solid", 85, 115, 200, 230, { cx: 1, cy: -1 })), 186.5, "its flat side: the box");
});

test("spider jump: a cube or a sideways player goes 3000, no lower than the ground (0x39454d-0x3945c7)", () => {
  assert.equal(land(spider({ mode: "cube", freeMode: false })), 100 + 3000 - 15);
  assert.equal(land(spider({ mode: "cube", freeMode: false, gravityFlipped: true })), 15);
  assert.equal(land(spider({ mode: "cube", freeMode: false, y: 4000, gravityFlipped: true })), 1015);
  assert.equal(land(spider({ sideways: true })), 100 + 3000 - 13.5);
});

test("spider jump: it leaves moving 1 raw toward its new ground (0x39502d-0x39504b)", () => {
  const up = spider(); land(up);
  assert.equal(up.gravityFlipped, true);
  assert.equal(up.yVel, 54);
  const down = spider({ gravityFlipped: true }); land(down);
  assert.equal(down.yVel, -54);
});
