// Move (901) direction / dynamic / silent and Rotate (1346) aim / follow /
// dynamic, from GD 2.2081 (win):
// - `triggerMoveCommand` 0x21ea40: direction mode (key 394) normalises the gap
//   between the two objects and moves key 396 units along it (0x21ed51-0x21ed88);
//   silent (key 544) applies the whole offset at once (0x21edc1-0x21eefe);
//   dynamic (key 397) hands the objects to `processDynamicObjectActions`
//   (0x22e280), which re-reads the gap every step;
// - the Rotate case of `triggerObject` (0x4a66be-0x4a6891) replaces the
//   degrees with `sub_21efb0`'s angle in aim (key 100) or follow (key 394) mode.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, groupState, updateTriggers } from "../src/gd/triggers.ts";

async function run(body: string, steps = 1, at = (i: number) => [100, 45]) {
  const level = await parseLevelString(`kS38,|;${body}`);
  const list = buildTriggers(level), rt = createRuntime(level);
  for (let i = 0; i < steps; i++) { const [x, y] = at(i); updateTriggers(rt, list, x, 1 / 240, y); }
  return { rt, s: groupState(rt, 5) };
}
const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
const deg = (rad: number) => -rad * 180 / Math.PI; // the runtime is CCW radians; the game CW degrees

test("direction mode moves the given distance toward the target", async () => {
  // group 5 at (300, 15), target at (600, 415): heading (0.6, 0.8), 50 units
  const { s } = await run("1,901,2,10,3,0,51,5,71,9,394,1,396,50;1,1,2,300,3,15,57,5;1,1,2,600,3,415,57,9;");
  near(s.dx, 30); near(s.dy, 40);
});

test("direction mode ignores the trigger's own offset and the x-only / y-only mode", async () => {
  const { s } = await run("1,901,2,10,3,0,51,5,71,9,394,1,396,50,28,7,29,7,101,1;1,1,2,300,3,15,57,5;1,1,2,600,3,415,57,9;");
  near(s.dx, 30); near(s.dy, 40);
});

test("a silent move lands at once whatever its duration", async () => {
  const { s } = await run("1,901,2,10,3,0,51,5,28,10,29,20,10,5,544,1;1,1,2,300,3,15,57,5;");
  assert.deepEqual([s.dx, s.dy], [10, 20]);
});

test("a dynamic move to the player ends on the player even though the player moved", async () => {
  // 0.5 s is 120 working steps after the one it fires on and the one it waits:
  // the block ends where the player was on the last of them (step 121), and
  // stays there while the player walks on
  const { s } = await run("1,901,2,10,3,0,51,5,138,1,100,1,397,1,10,0.5;1,1,2,300,3,15,57,5;", 130, (i) => [100 + i * 2, 45]);
  near(300 + s.dx, 100 + 121 * 2); near(15 + s.dy, 45);
});

test("aim mode turns the object the short way to face the target", async () => {
  // no centre group: the object is its own pivot, facing up (rotation 0);
  // the target is straight to its right, so it turns 90 clockwise
  const { s } = await run("1,1346,2,10,3,0,51,5,401,9,100,1;1,1,2,300,3,15,57,5;1,1,2,600,3,15,57,9;");
  near(deg(s.spin), 90);
});

test("aim mode adds the offset and folds into ±180", async () => {
  // target straight below (180), offset 90: 270 folds to -90
  const { s } = await run("1,1346,2,10,3,0,51,5,401,9,100,1,402,90;1,1,2,300,3,315,57,5;1,1,2,300,3,15,57,9;");
  near(deg(s.spin), -90);
});

test("follow mode copies the target's rotation", async () => {
  const { s } = await run("1,1346,2,10,3,0,51,5,401,9,394,1;1,1,2,300,3,15,57,5,6,10;1,1,2,600,3,15,57,9,6,55;");
  near(deg(s.spin), 45);
});

test("aim with a centre group swings the group about it until it lines up with the target", async () => {
  // pivot (group 7) at (300, 15); the turned block right of it (bearing 90);
  // the target straight above the pivot (bearing 0): a turn of -90
  const { s } = await run("1,1346,2,10,3,0,51,5,71,7,401,9,100,1;1,1,2,330,3,15,57,5;1,1,2,300,3,15,57,7;1,1,2,300,3,315,57,9;");
  near(deg(s.rot), -90);
  assert.deepEqual([s.cx, s.cy], [300, 15]);
});

test("a dynamic aim keeps turning toward a moving player and closes the angle", async () => {
  // the player circles from the right of the block to above it; easing 1 pays the whole angle each step
  const { s } = await run("1,1346,2,10,3,0,51,5,138,1,100,1,397,1,10,1;1,1,2,300,3,15,57,5;", 60,
    (i) => (i < 30 ? [600, 15] : [300, 615]));
  near(deg(s.spin), 0, 0.01);
  const first = await run("1,1346,2,10,3,0,51,5,138,1,100,1,397,1,10,1,403,4;1,1,2,300,3,15,57,5;", 2, () => [600, 15]);
  near(deg(first.s.spin), 22.5, 0.01); // a quarter of the 90 on its first working step
});

test("follow mode aimed at the player copies the player's rotation", async () => {
  const level = await parseLevelString("kS38,|;1,1346,2,10,3,0,51,5,138,1,394,1;1,1,2,300,3,15,57,5;");
  const list = buildTriggers(level), rt = createRuntime(level);
  rt.playerRot = 30;
  updateTriggers(rt, list, 100, 1 / 240, 45);
  near(deg(groupState(rt, 5).spin), 30);
});
