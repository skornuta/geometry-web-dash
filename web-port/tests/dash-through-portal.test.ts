// What ends a dash-orb dash. `PlayerObject::stopDashing` (win 0x396650) is the
// only writer of the dashing flag (+0x9e4), and no gamemode toggle calls it:
// a dash carries on through a portal in the new mode. The S block (1829,
// `collisionCheckObjects` 0x215a87-0x215a99) stops a *dashing* player and
// clears the held-button flag (+0x985), so the button held through it does
// nothing more until it is pressed again; a player that is not dashing is not
// touched by it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import { setGamemode } from "../src/gd/gamemodes.ts";
import { SPEEDS } from "../src/gd/physics.ts";

const obj = (id: number, x: number, y: number) => ({ id, x, y, props: new Map<number, string>() });

function run(objects: ReturnType<typeof obj>[], dashing: boolean, mode: "cube" | "wave" = "cube") {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "", objects,
  } as unknown as Level;
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }));
  const s = createSim(300, SPEEDS[1]);
  const p = s.player;
  setGamemode(p, mode);
  p.y = 300; p.yVel = 0; p.onGround = false;
  if (dashing) { p.dash = 1; p.dashSlope = 0; }
  return { s, world, p };
}

test("a dash held through a wave portal carries on as a wave", () => {
  const { s, world, p } = run([obj(660, 400, 300)], true);
  while (p.x < 520 && !s.dead) simStep(s, world, STEP, true);
  assert.equal(p.mode, "wave");
  assert.equal(p.dash, 1, "still dashing");
  assert.equal(p.y, 300, "level, at the dash's height");
});

test("an S block stops the dash and the held button with it: the wave falls", () => {
  const { s, world, p } = run([obj(660, 400, 300), obj(1829, 500, 300)], true);
  while (p.x < 560 && !s.dead) simStep(s, world, STEP, true);
  assert.equal(p.dash, 0, "the dash ended on the S block");
  assert.ok(p.y < 300, `a held wave would climb; this one falls (y ${p.y.toFixed(1)})`);
  // letting go and pressing again gives the button back
  simStep(s, world, STEP, false);
  const y0 = p.y;
  for (let i = 0; i < 8; i++) simStep(s, world, STEP, true);
  assert.ok(p.y > y0, "a fresh hold climbs");
});

test("an S block leaves a player that is not dashing alone", () => {
  const { s, world, p } = run([obj(1829, 400, 300)], false, "wave");
  while (p.x < 380) simStep(s, world, STEP, false);
  const y0 = p.y;
  while (p.x < 460 && !s.dead) simStep(s, world, STEP, true);
  assert.ok(!s.dead && p.y > y0, `the held wave keeps climbing through it (y ${y0.toFixed(1)} -> ${p.y.toFixed(1)})`);
});
