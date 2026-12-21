// The per-tick travel step is `double(float(m_playerSpeed)) * m_xVelocity * dt`
// (win 0x3894e0-0x3894f5) with the `m_xVelocity` doubles `updateTimeMod`
// stores (win 0x3a0fb1-0x3a104a) — not the round `SPEEDS[i] / 240`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SPEEDS, SPEED_PHYSICS, xStep } from "../src/gd/physics.ts";
import { stepPlayer } from "../src/gd/gamemodes.ts";
import { createSim } from "../src/game/sim.ts";

const bits = (hex: string) => new DataView(BigUint64Array.of(BigInt(hex)).buffer).getFloat64(0, true);

test("m_xVelocity per speed is the binary's double", () => {
  const want = ["0x4017eb85a4f00ef1", "0x4017147b60000000", "0x40177ae1cde5d181", "0x401800008637bd06", "0x401800008637bd06"];
  assert.deepEqual(SPEED_PHYSICS.map((r) => r.xVel), want.map(bits));
});

test("the step at each speed is float(mult) * xVel * 0.25", () => {
  const steps = SPEEDS.map((s) => xStep(s, 1 / 240));
  assert.deepEqual(steps, SPEED_PHYSICS.map((r) => Math.fround(r.mult) * r.xVel * 0.25));
  for (const [i, v] of [1.0465003, 1.2982504, 1.6142506, 1.9500006, 2.4000008].entries()) {
    assert.ok(Math.abs(steps[i] - v) < 1e-7 && steps[i] > SPEEDS[i] / 240, `speed ${i}: ${steps[i]}`);
  }
  // an unlisted speed moves at its own rate
  assert.equal(xStep(100, 1 / 240), 100 / 240);
});

test("a step lands x on float32(x + float32(step)), dashing or not, and a dash rounds y the same way", () => {
  for (const dash of [0, 1] as const) {
    const p = createSim(0, SPEEDS[1]).player;
    Object.assign(p, { x: 28000, y: 100.123, onGround: false, dash, dashSlope: 0.3 });
    stepPlayer(p, 1 / 240, SPEEDS[1], { holding: true } as never);
    assert.equal(p.x, Math.fround(28000 + Math.fround(Math.fround(0.9) * 5.7700018882751465 * 0.25)), `x, dash ${dash}`);
    assert.equal(p.y + 90, Math.fround(p.y + 90), `y is a float32 in game coordinates, dash ${dash}`);
  }
});
