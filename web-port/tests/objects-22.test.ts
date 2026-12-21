import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep, simPress, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";
// @ts-expect-error plain JS module
import { frameSize } from "../scripts/headless.mjs";

type Sim = ReturnType<typeof createSim>;

async function run(objects: string, steps: number, each?: (s: Sim, i: number) => void, holdFrom = Infinity, header = "") {
  const level = await parseLevelString(`${header}kS38,|;${objects}`);
  const world = new CollisionWorld(level, frameSize, movableGroups(buildTriggers(level)));
  const s = createSim(0, SPEEDS[1], level);
  for (let i = 0; i < steps && !s.dead; i++) { each?.(s, i); simStep(s, world, STEP, i >= holdFrom); }
  return s;
}

test("the gravity-toggle portal (2926) flips gravity each time it is entered", async () => {
  const s = await run("1,2926,2,150,3,45;", 200);
  assert.equal(s.dead, false);
  assert.equal(s.player.gravityFlipped, true);
});

test("the spider pad (3005) sends the player across to the surface it faces", async () => {
  const s = await run("1,1,2,300,3,255;1,1,2,330,3,255;1,1,2,360,3,255;1,3005,2,300,3,8;", 260);
  assert.equal(s.dead, false);
  assert.equal(s.player.gravityFlipped, true);
  assert.ok(Math.abs(s.player.y - 225) < 1, `y ${s.player.y}`);
});

test("the teleport orb (3027) moves the player to its target group on a click", async () => {
  const s = await run("1,3027,2,200,3,15,51,7;1,36,2,600,3,300,57,7;", 145, (st, i) => { if (i === 138) simPress(st); }, 138);
  assert.equal(s.dead, false);
  assert.ok(s.player.x > 590, `x ${s.player.x}`);
});

test("an orb with Reverse set turns the player round as it fires", async () => {
  const s = await run("1,36,2,200,3,15,117,1;", 150, (st, i) => { if (i === 138) simPress(st); }, 138);
  assert.equal(s.dead, false);
  assert.equal(s.player.reversed, true);
  assert.ok(s.player.yVel > 0);
  assert.ok(s.player.x > 150 && s.player.x < 230, `x ${s.player.x}`);
  assert.equal(s.player.syncOffset ?? 0, 0);
});

test("with Reverse Sync the way back mirrors the way in about the orb", async () => {
  let at = 0;
  const s = await run("1,36,2,200,3,15,117,1;", 139, (st, i) => { if (i === 138) { simPress(st); at = st.player.x; } }, 138, "kA42,1,");
  assert.equal(s.player.reversed, true);
  assert.ok(Math.abs((s.player.syncOffset ?? 0) - 2 * (200 - s.player.x)) < 0.01, `owed ${s.player.syncOffset} x ${s.player.x} at ${at}`);
});
