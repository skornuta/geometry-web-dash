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
import { freshPlayer, setGamemode } from "../src/gd/gamemodes.ts";
import { handOffRotation, reverseRotation, runBallRotation2, turnToSlope, updateRotation } from "../src/gd/playerRotation.ts";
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

test("only the ship turns to a ramp at half rate", () => {
  // `updateRotation(dt, target)` win 0x3912ae-0x3912dd, 0x391378-0x3913e0
  const turn = (mode: "ship" | "swing" | "wave" | "ufo") => {
    const p = freshPlayer(0, 0);
    p.mode = mode;
    turnToSlope(p, 0.25, 45);
    return p.rotation;
  };
  near(turn("swing"), 45 * 0.9 * 0.175 * 0.25, 0.01);
  near(turn("wave"), turn("swing"));
  near(turn("ufo"), turn("swing"));
  near(turn("ship"), turn("swing") / 2, 0.01);
});

test("a ramp's angle is a float before the cube picks its quarter turn", () => {
  // win 0x391069-0x391079: pi/4 as a float, times 57.29578, is 45 exactly, so
  // an upright cube is as near to 45 as to -45 and keeps the ramp's own
  const p = freshPlayer(0, 0);
  updateRotation(p, 0.25, { dx: 1, dy: 0, onSlope: true, wasOnSlope: false, slopeAngle: Math.fround(Math.PI / 4) * 57.295780181884766 });
  assert.ok(p.rotation > 0, `${p.rotation}`);
});

test("a reversal sets the ball rolling afresh and a turned gameplay starts a resting cube", () => {
  // `doReversePlayer` win 0x3985fc-0x39863c
  const ball = freshPlayer(0, 0);
  ball.mode = "ball";
  runBallRotation2(ball);
  reverseRotation(ball);
  assert.equal(ball.rotRate, 600);
  assert.equal(ball.rotating2, false);
  // `rotateGameplay` win 0x399fee, 0x39a01b-0x39a0b1
  const cube = freshPlayer(0, 0);
  cube.rotGround = true;
  handOffRotation(cube);
  near(cube.rotRate!, 180 / 0.4333333373069763);
  assert.equal(cube.rotGround, false);
  cube.rotRate = 7;
  handOffRotation(cube);
  assert.equal(cube.rotRate, 7);
});

test("a ball flipped off the block it rolled under keeps rolling, the other way", () => {
  // the block is now over its head: stopped under it, `hitGround`'s rotation
  // part runs (win 0x392fd3 / 0x392fdd) and the switch spin gives way to the roll
  const blocks = Array.from({ length: 40 }, (_, i) => obj(1, 15 + 30 * i, 105));
  const world = worldOf([...blocks, obj(10, 300, 60)]);
  const s = createSim(0, 311.58);
  setGamemode(s.player, "ball");
  s.player.gravityFlipped = true;
  s.player.y = 75;
  let flippedAt = -1;
  for (let i = 0; i < 300 && flippedAt < 0; i++) {
    simStep(s, world, STEP, false);
    if (i === 20) assert.equal(s.player.rotRate, -600);
    if (!s.player.gravityFlipped) flippedAt = i;
  }
  assert.ok(flippedAt > 20, "the portal turned gravity back");
  assert.equal(s.player.rotRate, 600);
});

test("a pad met after the portal that makes a ball sets that ball rolling", () => {
  // the toggle ends on `stopRotation` (win 0x39b6af-0x39b6bf); the pad's
  // `propellPlayer` (0x39f922-0x39f964) comes later in the pass
  // both reached on the same step: their near edges line up
  const hw = (id: number) => worldOf([obj(id, 200, 15)]).interactives[0].hw;
  const world = worldOf([obj(47, 200, 15), obj(35, 200 - hw(47) + hw(35), 2)]);
  const s = createSim(0, 311.58);
  for (let i = 0; i < 300 && s.player.mode !== "ball"; i++) simStep(s, world, STEP, false);
  assert.equal(s.player.mode, "ball");
  assert.ok(s.player.yVel > 0, "the pad launched it");
  assert.equal(s.player.rotRate, 600);
});
