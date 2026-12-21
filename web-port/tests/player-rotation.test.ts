// The player node's rotation and the oriented box that turns with it.
// `updateRotation` (win 0x391020) runs once a tick after the collisions: the
// rate (+0x720) the jump set turns the cube 180 degrees per 0.4333 s, a landing
// eases it to the nearest quarter turn by 0.9 x 0.175 x 3 of the gap per 60 Hz
// frame (0x391260), and the ball rolls at 120 / 0.2 degrees a second, 340 / 0.8
// the other way after a switch (0x38d350, 0x38d480). A tilted hazard is tested
// against the box at that rotation (0x214865-0x2148c8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import { setGamemode } from "../src/gd/gamemodes.ts";
import { activateOrb } from "../src/gd/interactives.ts";

const obj = (id: number, x: number, y: number, props: [number, string][] = []) => ({ id, x, y, props: new Map<number, string>(props) });
const worldOf = (objects: ReturnType<typeof obj>[]) => new CollisionWorld({
  colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "", objects,
} as unknown as Level, () => ({ w: 30, h: 30 }));
const near = (a: number, b: number, tol = 1e-3) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);

test("a cube's jump turns it 180 degrees per 0.4333 s and the landing eases it to the quarter turn", () => {
  const world = worldOf([]);
  const s = createSim(0, 311.58);
  simPress(s, world);
  simStep(s, world, STEP, true);
  near(s.player.rotation, 180 / 0.4333333373069763 / 240);
  let n = 1;
  while (!s.player.onGround) { simStep(s, world, STEP, false); n++; }
  // the landing tick has no spin: the gap to 180 closes by 0.4725 x 0.25
  const before = (n - 1) * 180 / 0.4333333373069763 / 240;
  near(s.player.rotation, before + (180 - before) * 0.9 * 0.175 * 3 * 0.25, 0.01);
  for (let i = 0; i < 240; i++) simStep(s, world, STEP, false);
  near(s.player.rotation, 180, 0.01);
});

test("a ball rolls at 600 degrees a second and spins back at 425 after its switch", () => {
  const world = worldOf([]);
  const s = createSim(0, 311.58);
  setGamemode(s.player, "ball");
  simStep(s, world, STEP, false);
  const r0 = s.player.rotation;
  simStep(s, world, STEP, false);
  near(s.player.rotation - r0, 600 / 240);
  simPress(s, world);
  simStep(s, world, STEP, true);
  const r1 = s.player.rotation;
  simStep(s, world, STEP, true);
  near(s.player.rotation - r1, 425 / 240);
});

test("a tilted hazard meets the cube's box at the cube's own rotation", () => {
  // a spike turned 45 degrees, up and to the right of an airborne cube and
  // pointing along the diagonal between them
  const meets = (rotation: number, d: number) => {
    const world = worldOf([obj(8, 300 + d, 200 + d, [[6, "45"]])]);
    const s = createSim(300, 311.58);
    s.player.y = 200; s.player.onGround = false; s.player.rotation = rotation;
    simStep(s, world, STEP, false);
    return s.dead;
  };
  let upright = 0, turned = 0;
  for (let d = 10; d <= 30; d += 0.25) { if (meets(0, d)) upright = d; if (meets(45, d)) turned = d; }
  assert.ok(upright > 0 && turned > 0, "both reach the hazard up close");
  // corner to face, the upright box reaches further along the diagonal than
  // the one turned to lie flat against the hazard
  assert.ok(upright > turned + 2, `upright reaches ${upright}, turned ${turned}`);
});

test("a ring sets the cube's spin and leaves the angle to the tick's own turn", () => {
  // `ringJump` runs inside the collision pass (win 0x399520-0x399566), before
  // that tick's `updateRotation`
  const p = createSim(0, 311.58).player;
  p.onGround = false; p.rotation = 10;
  assert.ok(activateOrb(36, p, 311.58, new Map()));
  assert.equal(p.rotation, 10);
  near(p.rotRate!, 180 / 0.4333333373069763, 1e-2);
});

test("a cube leaving a dash keeps the last complete spin frame", () => {
  const s = createSim(0, 311.58);
  const world = worldOf([]);
  s.player.y = 150;
  assert.ok(activateOrb(1704, s.player, 311.58, new Map()));
  for (let i = 0; i < 81; i++) simStep(s, world, STEP, true);
  simStep(s, world, STEP, false);
  near(s.player.rotation, 320);
  assert.equal(s.player.dashSpinTime, undefined);
});
