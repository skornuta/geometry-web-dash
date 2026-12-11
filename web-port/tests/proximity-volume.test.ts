// `volumeForProximityEffect` (win 0x2425f0): stacked distances 424-426 (×3
// units) and volumes 421-423, linear between, in single precision.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, proximityVolume } from "../src/gd/triggers.ts";

function at(px: number, extra: Record<number, string> = {}) {
  const props = new Map(Object.entries({ 392: "1", 51: "9", 138: "1", 458: "1", 421: "1", 422: "0.5", 423: "0", 424: "10", 425: "10", 426: "10", ...extra })
    .map(([k, v]) => [Number(k), v]));
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [{ id: 3602, x: 0, y: 0, props }, { id: 1, x: 100, y: 0, props: new Map([[57, "9"]]) }],
  } as unknown as Level;
  const rt = createRuntime(level);
  const t = buildTriggers(level).find((x) => x.id === 3602)!;
  return proximityVolume(rt, t, { p1: { x: px, y: 0 }, p2: null, cam: { x: 0, y: 0 } });
}

test("near, between, and far", () => {
  assert.equal(at(80), 1); // |dx| 20 ≤ 30
  assert.equal(at(55), 0.75); // 45: halfway from 1 to 0.5 over [30, 60]
  assert.equal(at(0), 0); // 100 ≥ 90
});

test("no proximity group means full volume", () => {
  assert.equal(at(0, { 51: "0" }), 1);
});
