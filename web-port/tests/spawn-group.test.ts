import { test } from "node:test";
import assert from "node:assert/strict";
import { createSim, resetSim } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import type { Level } from "../src/gd/level.ts";

const level = (header: string) => ({
  colors: new Map(), rawHeader: header,
  objects: [
    { id: 1, x: 300, y: 900, props: new Map([[57, "7"]]) },
    { id: 1, x: 600, y: 2400, props: new Map([[57, "5.7"], [274, "7"]]) },
  ],
} as unknown as Level);

test("a level's spawn group (kA36) starts the player on the group's parent", () => {
  const s = createSim(0, SPEEDS[1], level("kA36,7"));
  assert.equal(s.player.y, 2400);
  assert.equal(s.player.x, 0);
  s.player.y = 15;
  resetSim(s, 0, SPEEDS[1]);
  assert.equal(s.player.y, 2400);
});

test("a platformer level's spawn group keeps the object's x", () => {
  const s = createSim(0, SPEEDS[1], level("kA22,1,kA36,7"));
  assert.deepEqual([s.player.x, s.player.y], [600, 2400]);
});

test("no spawn group leaves the player on the floor", () => {
  const s = createSim(0, SPEEDS[1], level(""));
  assert.equal(s.player.y, 15);
});
