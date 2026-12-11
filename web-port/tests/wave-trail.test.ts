import { test } from "node:test";
import assert from "node:assert/strict";
import { waveTrailHalfWidths } from "../src/gd/effects.ts";

// `HardStreak::updateStroke` (win 0x2b8ef0): widths 6 and 2, times the pulse
// `(audio - 0.1) * 2.1 + 0.4`, halved into the offset from the line.
test("the wave trail is 3 and 1 units each side at a pulse of 1", () => {
  const [outer, inner] = waveTrailHalfWidths(0.1 + 0.6 / 2.1);
  assert.ok(Math.abs(outer - 3) < 1e-9);
  assert.ok(Math.abs(inner - 1) < 1e-9);
});

test("the wave trail thins to its rest width when the music is quiet", () => {
  const [outer, inner] = waveTrailHalfWidths(0.1);
  assert.ok(Math.abs(outer - 1.2) < 1e-9);
  // 2 * 0.4 = 0.8 is under 1.0, so the core draws nothing
  assert.equal(inner, 0);
});

test("the wave trail swells on a beat", () => {
  const [outer, inner] = waveTrailHalfWidths(1.1);
  assert.ok(Math.abs(outer - 7.5) < 1e-9);
  assert.ok(Math.abs(inner - 2.5) < 1e-9);
});
