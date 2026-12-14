// Gradient trigger (2903) layer corners — `updateGradientLayers` (win 0x21fbe0).
import { test } from "node:test";
import assert from "node:assert/strict";
import { gradientCorners } from "../src/gd/gradient.ts";

const box = { x0: 0, y0: 0, x1: 400, y1: 300 };
const at: Record<number, { x: number; y: number }> = { 1: { x: 50, y: 20 }, 2: { x: 350, y: 60 }, 3: { x: 80, y: 250 }, 4: { x: 300, y: 280 } };
const anchor = (g: number) => at[g] ?? null;
const props = (o: Record<number, number>) => new Map(Object.entries(o).map(([k, v]) => [+k, String(v)]));

test("edge mode takes one coordinate from each object", () => {
  const q = gradientCorners(props({ 203: 3, 204: 1, 205: 1, 206: 2 }), box, anchor)!;
  assert.deepEqual(q.bl, { x: 50, y: 20 });
  assert.deepEqual(q.tr, { x: 350, y: 250 });
  assert.equal(gradientCorners(props({ 205: 2, 206: 1 }), box, anchor), null, "inside out draws nothing");
});

test("vertex mode puts each corner on its object", () => {
  const q = gradientCorners(props({ 207: 1, 203: 1, 204: 2, 205: 3, 206: 4 }), box, anchor)!;
  assert.deepEqual(q, { bl: at[1], br: at[2], tl: at[3], tr: at[4] });
});

test("in vertex mode a corner with no object stays on the view's corner", () => {
  const q = gradientCorners(props({ 207: 1, 204: 2 }), box, anchor)!;
  assert.deepEqual(q, { bl: { x: 0, y: 0 }, br: at[2], tl: { x: 0, y: 300 }, tr: { x: 400, y: 300 } });
});
