// A Camera Static's exit releases the view's **offset from the follow camera**
// (`updateCamera`, win 0x23db21-0x23e02a): the offset at the exit (+0x1f0) is
// tweened to zero under the exit's easing, or with smooth velocity (key 453)
// is a cubic Bezier from it - P1 = g0 + v * dur / 3, P2 = P1 * modifier, P3 = 0
// (0x23de1e-0x23dfc7) - and the result is added to the follow each call.
// The numbers are the real Dash run (dash-full.txt): the exit at x 8535 (2 s,
// ease in 1.8, smooth), view centre 8574.4 moving 194.4 a second, the follow
// 44 ahead of it and running on at the ball's 387.4.
import { test } from "node:test";
import assert from "node:assert/strict";
import { releaseOffset, stepViewStatic, type ViewStatic } from "../src/gd/camera.ts";

const exit = (smooth: boolean): ViewStatic => ({
  group: 311, axis: 0, dur: 2, type: 2, rate: 1.8, t: 0, exit: true, exitAxis: 3,
  fromX: null, fromY: null, follow: 0, smooth, velMod: 0,
});

/** the view's centre less the follow's, `t` seconds into the release */
function gapAt(t: number, smooth: boolean) {
  const vs = exit(smooth), out = { x: 0, y: 0 };
  const follow = (s: number) => 8618.4 + 387.4 * s;
  stepViewStatic(vs, 0, 0, follow(0), 500, 8574.4, 500, 1, false, out, 0, 0, 0, 0, 194.4, 0);
  vs.t = t;
  stepViewStatic(vs, 0, 0, follow(t), 500, out.x, 500, 1, false, out, 0, 0, 0, 0, 194.4, 0);
  return out.x - follow(t);
}

test("a smooth release leaves at the view's speed, passes the follow and settles on it", () => {
  // the real view: 11.0 behind the follow 0.5625 s in, 26.6 ahead at 1.229 s
  assert.ok(Math.abs(gapAt(0.5625, true) - -11.0) < 1.5, gapAt(0.5625, true).toFixed(2));
  assert.ok(Math.abs(gapAt(1.229, true) - 26.6) < 1.5, gapAt(1.229, true).toFixed(2));
  assert.ok(Math.abs(gapAt(1.999, true)) < 0.5);
});

test("a plain release eases the offset itself to zero, however far the follow has run", () => {
  // ease in 1.8 at half the time: (0.5 ** 1.8) of the 44 is gone
  const left = -44 * (1 - 0.5 ** 1.8);
  assert.ok(Math.abs(gapAt(1, false) - left) < 1e-6, gapAt(1, false).toFixed(3));
});

test("the release curve: control points g0 + v * dur / 3 and that times the modifier", () => {
  assert.equal(releaseOffset(-44, 194.4, 2, 0, 0), -44);
  assert.equal(releaseOffset(-44, 194.4, 2, 1, 0), 0);
  const p1 = -44 + (194.4 * 2) / 3;
  assert.ok(Math.abs(releaseOffset(-44, 194.4, 2, 0.5, 1) - (0.125 * -44 + 0.375 * p1 + 0.375 * p1)) < 1e-9);
});
