// Animate Keyframe (3033): the group turns and scales about its parent — the
// main object of the trigger's centre group (key 71), which
// `playKeyframeAnimation` (win 0x217bc0) hands `createKeyframeCommand` — and
// with no centre group each object turns and scales in place. Keyframe 0's
// position is only where the editor markers were left.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString, type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, updateTriggers, groupState } from "../src/gd/triggers.ts";

function levelOf(objs: Record<number, string | number>[]): Level {
  const body = objs.map((o) => Object.entries(o).map(([k, v]) => `${k},${v}`).join(",")).join(";");
  return parseLevelString(`kS38,|;${body};`);
}
const obj = (id: number, x: number, y: number, rest: Record<number, string | number> = {}) =>
  ({ 1: id, 2: x, 3: y, ...rest });

/** keyframes far from the target: a 1 s path that halves the size and moves 60 right */
const keyframes = [
  obj(3032, 30000, 6000, { 57: 20, 373: 7, 374: 0, 10: 1 }),
  obj(3032, 30060, 6000, { 57: 20, 373: 7, 374: 1, 32: 0.5 }),
];

function run(trigger: Record<number, string | number>) {
  const level = levelOf([
    obj(1330, 900, 300, { 57: 5 }),
    obj(1, 1200, 300, { 57: 6 }),
    ...keyframes,
    obj(3033, 100, 15, { 51: 5, 76: 20, ...trigger }),
  ]);
  const list = buildTriggers(level);
  const rt = createRuntime(level);
  for (let i = 0; i < 300; i++) updateTriggers(rt, list, 150, 1 / 240);
  return groupState(rt, 5);
}

test("with no centre group a keyframe animation scales each object in place", () => {
  const s = run({});
  assert.ok(Math.abs(s.sx - 0.5) < 1e-6, `scaled to ${s.sx}`);
  assert.equal(s.scaleOwn, true, "not about the keyframes' far-away spot");
  assert.ok(Math.abs(s.dx - 60) < 1e-6, "the path still moves the group");
});

test("with a centre group a keyframe animation scales about that group's object", () => {
  const s = run({ 71: 6 });
  assert.equal(s.scaleOwn, false);
  assert.deepEqual([s.scx, s.scy], [1200, 300]);
});
