// Pulse key 210 (`m_legacyHSV`): `colorForPulseEffect` (win 0x261996-0x2619fe)
// scales the HSV shift by the pulse's strength before the usual blend.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scaledHSV } from "../src/gd/triggers.ts";

const shift = { h: 120, s: 0.5, v: 2, sAbsolute: false, vAbsolute: false };

test("at full strength the shift is used as it is", () => {
  assert.equal(scaledHSV(shift, 1), shift);
});

test("part-way, hue scales and saturation and brightness move toward no change", () => {
  const h = scaledHSV(shift, 0.25);
  assert.equal(h.h, 30);
  assert.equal(h.s, Math.fround(0.5 * 0.25 + 0.75));
  assert.equal(h.v, Math.fround(2 * 0.25 + 0.75));
});

test("absolute saturation and brightness only scale", () => {
  const h = scaledHSV({ ...shift, s: 0.4, v: -0.2, sAbsolute: true, vAbsolute: true }, 0.5);
  assert.equal(h.s, Math.fround(0.2));
  assert.equal(h.v, Math.fround(-0.1));
});
