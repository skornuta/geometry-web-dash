// Keyframe animations as `GJEffectManager::createKeyframeCommand` (win
// 0x25cd10) builds them and `prepareMoveActions` (0x25fc80-0x26003c) plays
// them: which way each turn goes, how a run of reference-only keyframes is
// timed and eased, the closed loop, curved stretches, and the group a
// keyframe spawns on arrival.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString, type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, updateTriggers, keyframePose, type KeyframeAnim } from "../src/gd/triggers.ts";

type Props = Record<number, string | number>;
function levelOf(objs: Props[]): Level {
  const body = objs.map((o) => Object.entries(o).map(([k, v]) => `${k},${v}`).join(",")).join(";");
  return parseLevelString(`kS38,|;${body};`);
}
const obj = (id: number, x: number, y: number, rest: Props = {}): Props => ({ 1: id, 2: x, 3: y, ...rest });
/** keyframe `i` of path 7, in animation group 20 */
const kf = (i: number, x: number, y: number, rest: Props = {}) => obj(3032, x, y, { 57: 20, 373: 7, 374: i, ...rest });

function animOf(keyframes: Props[]): KeyframeAnim {
  const level = levelOf([obj(1, 1200, 300, { 57: 5 }), ...keyframes, obj(3033, 100, 15, { 51: 5, 76: 20 })]);
  const t = buildTriggers(level).find((q) => q.id === 3033)!;
  return t.keyframeAnims![0];
}
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a}, expected ${b}`);

test("a turn of more than half a circle goes the short way round", () => {
  near(animOf([kf(0, 0, 0, { 10: 1 }), kf(1, 0, 0, { 6: 270 })]).rot[1], -90, "0 to 270");
  near(animOf([kf(0, 0, 0, { 10: 1, 6: 300 }), kf(1, 0, 0, { 6: 10 })]).rot[1], 70, "300 to 10");
});

test("the direction and whole turns of a keyframe shape the turn into it", () => {
  near(animOf([kf(0, 0, 0, { 10: 1 }), kf(1, 0, 0, { 6: 90, 536: 2 })]).rot[1], -270, "anticlockwise");
  near(animOf([kf(0, 0, 0, { 10: 1 }), kf(1, 0, 0, { 6: -90, 536: 1 })]).rot[1], 270, "clockwise");
  near(animOf([kf(0, 0, 0, { 10: 1 }), kf(1, 0, 0, { 6: 90, 537: 1 })]).rot[1], 450, "one extra turn");
  near(animOf([kf(0, 0, 0, { 10: 1 }), kf(1, 0, 0, { 6: 90, 537: -1 })]).rot[1], -270, "one turn back");
  // the first keyframe's own settings say nothing about the turn that leaves it
  near(animOf([kf(0, 0, 0, { 10: 1, 536: 2, 537: 3 }), kf(1, 0, 0, { 6: 90 })]).rot[1], 90, "leaving keyframe");
});

test("time mode Even shares a keyframe's time over its reference keyframes", () => {
  const a = animOf([
    kf(0, 0, 0, { 10: 3, 379: 1 }), kf(1, 10, 0, { 375: 1, 10: 9 }), kf(2, 100, 0, { 375: 1, 10: 9 }), kf(3, 130, 0),
  ]);
  assert.deepEqual(a.D.map((d) => +d.toFixed(9)), [1, 1, 1]);
  near(keyframePose(a, 1.5).x, 55, "halfway along the middle segment");
});

test("time mode Distance shares it by the length of each segment", () => {
  const a = animOf([
    kf(0, 0, 0, { 10: 4, 379: 2 }), kf(1, 10, 0, { 375: 1, 10: 9 }), kf(2, 40, 0, { 375: 1, 10: 9 }), kf(3, 40, 40),
  ]);
  assert.deepEqual(a.D.map((d) => +d.toFixed(9)), [0.5, 1.5, 2]);
});

test("with no time mode every reference keyframe keeps its own time", () => {
  const a = animOf([kf(0, 0, 0, { 10: 1 }), kf(1, 10, 0, { 375: 1, 10: 2 }), kf(2, 30, 0)]);
  assert.deepEqual(a.D, [1, 2]);
});

test("the first keyframe and a last one that does not close the loop are never reference-only", () => {
  const a = animOf([kf(0, 0, 0, { 10: 2, 375: 1, 379: 1 }), kf(1, 10, 0, { 10: 4, 375: 1 })]);
  assert.deepEqual(a.D, [2]);
});

test("an eased keyframe eases the whole run of reference keyframes after it", () => {
  // ease in (2) with rate 2: progress p of the run lands at p squared
  const a = animOf([
    kf(0, 0, 0, { 10: 2, 379: 1, 30: 2, 85: 2 }), kf(1, 50, 0, { 375: 1 }), kf(2, 100, 0),
  ]);
  near(keyframePose(a, 1).x, 25, "half the time is a quarter of the way");
  near(keyframePose(a, 1.5).x, 56.25, "three quarters of the time");
  // without reference keyframes the same easing covers its own segment only
  const b = animOf([kf(0, 0, 0, { 10: 2, 30: 2, 85: 2 }), kf(1, 100, 0)]);
  near(keyframePose(b, 1).x, 25, "one segment");
});

test("Close Loop on the last keyframe leads the path back to the first", () => {
  const a = animOf([kf(0, 0, 0, { 10: 1 }), kf(1, 60, 0, { 10: 1, 6: 90 }), kf(2, 60, 60, { 10: 2, 6: 180, 376: 1 })]);
  assert.equal(a.x.length, 4);
  assert.deepEqual(a.D, [1, 1, 2]);
  const end = keyframePose(a, 4);
  near(end.x, 0, "x"); near(end.y, 0, "y");
  near(a.rot[3], 0, "half a turn back, the short way by the game's rule");
  // on any other keyframe it does nothing
  assert.equal(animOf([kf(0, 0, 0, { 10: 1, 376: 1 }), kf(1, 60, 0, { 10: 1 }), kf(2, 60, 60)]).x.length, 3);
});

test("only an unbroken stretch of curved keyframes is a curve", () => {
  const a = animOf([
    kf(0, 0, 0, { 10: 1 }), kf(1, 100, 0, { 10: 1, 378: 1 }), kf(2, 200, 100, { 10: 1, 378: 1 }), kf(3, 300, 0, { 10: 1 }), kf(4, 400, 0),
  ]);
  assert.deepEqual(a.splines.map((s) => [s.from, s.to]), [[1, 3]]);
  near(keyframePose(a, 0.5).y, 0, "the straight lead-in");
  assert.ok(keyframePose(a, 1.5).y !== 50, "the curved part leaves the straight line");
  near(keyframePose(a, 2).y, 100, "and still passes through its keyframes");
  near(keyframePose(a, 3.5).x, 350, "straight again after it");
  // one curved keyframe alone is straight
  assert.equal(animOf([kf(0, 0, 0, { 10: 1, 378: 1 }), kf(1, 100, 0, { 10: 1 }), kf(2, 200, 100)]).splines.length, 0);
  // and a keyframe sitting on the one before it straightens that one
  assert.equal(animOf([kf(0, 0, 0, { 10: 1, 378: 1 }), kf(1, 0, 0, { 10: 1, 378: 1 }), kf(2, 200, 100, { 10: 1 }), kf(3, 300, 0)]).splines.length, 0);
});

test("a keyframe spawns its group when the target arrives at it", () => {
  const level = levelOf([
    obj(1, 1200, 300, { 57: 5 }),
    obj(1, 1500, 300, { 57: 9 }),
    obj(1049, 3000, 300, { 57: 30, 51: 9, 62: 1, 87: 1 }), // spawned: turns group 9 off
    kf(0, 0, 0, { 10: 0.5 }), kf(1, 60, 0, { 10: 0.5, 71: 30 }), kf(2, 60, 60),
    obj(3033, 100, 15, { 51: 5, 76: 20 }),
  ]);
  const list = buildTriggers(level);
  const rt = createRuntime(level);
  const on = () => rt.groups.get(9)?.enabled !== false;
  for (let i = 0; i < 110; i++) updateTriggers(rt, list, 150, 1 / 240);
  assert.equal(on(), true, "not before the first segment ends");
  for (let i = 0; i < 20; i++) updateTriggers(rt, list, 150, 1 / 240);
  assert.equal(on(), false, "spawned on arrival");
});
