// The robot/spider animation state machine. The frame data itself is generated
// from the game's own objectDefinitions/AnimDesc plists; the rules for which
// animation runs are read from PlayerObject in the Windows 2.2081 binary (see
// the header of player-anim.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ROBOT_ANIM, SPIDER_ANIM } from "../src/gd/anim.ts";
import {
  LIMB_TWEEN, animFrame, createAnimPlayer, kickAnim, limbAnimRate, stepAnim,
} from "../src/gd/player-anim.ts";

test("a robot on the ground runs", () => {
  const a = createAnimPlayer();
  stepAnim(a, "robot", true, false, 0.01);
  assert.equal(a.name, "run");
  assert.equal(a.tween, undefined);
});

test("a plain jump blends into jump_loop over 0.1 s, never through jump_start", () => {
  const a = createAnimPlayer();
  stepAnim(a, "robot", true, false, 0.2);
  const ground = animFrame("robot", a)!;
  stepAnim(a, "robot", false, true, 0);
  assert.equal(a.name, "jump_loop");
  assert.ok(a.tween, "a blend is in flight");
  // at the very start of the blend the pose is still the run pose
  assert.deepEqual(animFrame("robot", a)!.map((p) => [p.x, p.y, p.r]).sort(),
    ground.map((p) => [p.x, p.y, p.r]).sort());
  // halfway, a part sits halfway between the two poses
  stepAnim(a, "robot", false, true, LIMB_TWEEN / 2);
  const to = ROBOT_ANIM.jump_loop.frames[0];
  const mid = animFrame("robot", a)!;
  const from0 = ground.find((p) => p.l === to[0].l && p.b === to[0].b)!;
  assert.ok(Math.abs(mid[0].x - (from0.x + to[0].x) / 2) < 1e-9);
  // when it ends the loop starts from its first frame
  stepAnim(a, "robot", false, true, LIMB_TWEEN / 2);
  assert.equal(a.tween, undefined);
  assert.equal(animFrame("robot", a), to);
});

test("falling blends into fall_loop; fall_start is never started", () => {
  const a = createAnimPlayer();
  stepAnim(a, "robot", true, false, 0.1);
  stepAnim(a, "robot", false, false, 0.01);
  assert.equal(a.name, "fall_loop");
  assert.ok(a.tween);
  stepAnim(a, "robot", false, false, 0.2);
  assert.equal(a.name, "fall_loop");
  assert.equal(a.tween, undefined);
});

test("an orb or pad plays the robot's jump_start through into jump_loop", () => {
  for (const by of ["orb", "pad"] as const) {
    const a = createAnimPlayer();
    stepAnim(a, "robot", true, false, 0.1);
    kickAnim(a, "robot", by);
    assert.equal(a.name, "jump_start");
    stepAnim(a, "robot", false, true, 0.05);
    assert.equal(a.name, "jump_start", "a rising robot does not cut it short");
    stepAnim(a, "robot", false, true, 0.06); // 5 frames at 0.02 s
    assert.equal(a.name, "jump_loop");
  }
});

test("the spider blends to its jump pose at an orb and snaps to fall_loop at a pad", () => {
  const a = createAnimPlayer();
  stepAnim(a, "spider", true, false, 0.1);
  kickAnim(a, "spider", "orb");
  assert.equal(a.name, "jump");
  assert.equal(a.tween?.dur, 0.06);
  const b = createAnimPlayer();
  stepAnim(b, "spider", true, false, 0.1);
  kickAnim(b, "spider", "pad");
  assert.equal(b.name, "fall_loop");
  assert.equal(b.tween, undefined);
});

test("landing goes straight back to running, from the start of the run", () => {
  const a = createAnimPlayer();
  stepAnim(a, "robot", false, false, 0.5);
  stepAnim(a, "robot", true, false, 0.01);
  assert.equal(a.name, "run");
  assert.equal(a.tween, undefined);
  assert.equal(a.t, 0.01);
});

test("staying airborne does not restart the loop every step", () => {
  const a = createAnimPlayer();
  stepAnim(a, "robot", false, true, 0.3);
  assert.equal(a.name, "jump_loop");
  const before = a.t;
  stepAnim(a, "robot", false, true, 0.05);
  assert.equal(a.name, "jump_loop");
  assert.ok(a.t > before, "the loop keeps advancing rather than resetting");
});

test("a looped animation wraps; a one-shot holds its last frame", () => {
  const a = createAnimPlayer();
  a.name = "run"; a.t = 0.0275 * 16 + 0.0275 / 2; // one full cycle plus half a frame
  assert.equal(animFrame("robot", a), ROBOT_ANIM.run.frames[0]);
  const b = createAnimPlayer();
  b.name = "fall_start"; b.t = 99;
  assert.equal(animFrame("robot", b), ROBOT_ANIM.fall_start.frames[6]);
});

test("the spider runs on a surface and falls off it", () => {
  const a = createAnimPlayer();
  stepAnim(a, "spider", true, false, 0.01);
  assert.equal(a.name, "run");
  stepAnim(a, "spider", false, true, 0.01);
  assert.equal(a.name, "run", "rising alone changes nothing for the spider");
  stepAnim(a, "spider", false, false, 0.01);
  assert.equal(a.name, "fall_loop");
  assert.ok(SPIDER_ANIM.fall_loop);
});

test("limb speed follows updateRobotAnimationSpeed", () => {
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
  close(limbAnimRate("robot", 0.7, false), 0.9);
  close(limbAnimRate("robot", 0.9, false), 1);
  close(limbAnimRate("robot", 1.1, false), 1.15);
  close(limbAnimRate("robot", 1.3, false), 1.3);
  close(limbAnimRate("robot", 1.6, false), 1.5);
  close(limbAnimRate("robot", 0.9, true), 1 / 0.85);
  close(limbAnimRate("spider", 0.9, false), 1);
  close(limbAnimRate("spider", 1.1, false), 1.15 / 1.1);
  close(limbAnimRate("spider", 1.6, true), 1.5 / (0.85 * 1.1));
});

test("the animation speed scales the loop but not the blend", () => {
  const a = createAnimPlayer();
  stepAnim(a, "robot", true, false, 0.1, 1.5);
  assert.ok(Math.abs(a.t - 0.15) < 1e-9);
  stepAnim(a, "robot", false, true, 0.05, 1.5);
  assert.ok(Math.abs(a.tween!.left - 0.05) < 1e-9);
});
