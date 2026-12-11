// Spawn Particle (3608): rotation, scale, then x and y offset each roll
// `base + var·(2·rand()/32767 − 1)` (win 0x4a79ff-0x4a7b87).
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, updateTriggers } from "../src/gd/triggers.ts";

function spawn(props: Record<number, string>) {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [{ id: 3608, x: 100, y: 50, props: new Map(Object.entries({ 51: "7", ...props }).map(([k, v]) => [Number(k), v])) }],
  } as unknown as Level;
  const rt = createRuntime(level);
  rt.rng = 1;
  updateTriggers(rt, buildTriggers(level), 200, 0, 0);
  return rt.particleSpawns[0];
}

test("no variance: the base values, at the trigger", () => {
  const s = spawn({ 547: "30", 548: "-15", 552: "45", 554: "2" });
  assert.deepEqual([s.x, s.y, s.dx, s.dy, s.rot, s.scale], [100, 50, 30, -15, 45, 2]);
});

test("variance rolls in order rotation, scale, x, y", () => {
  // MSVC rand() from seed 1: 41, 18467, 6334, 26500
  const r = [41, 18467, 6334, 26500].map((v) => v / 32767 * 2 - 1);
  const s = spawn({ 549: "10", 550: "10", 553: "10", 555: "1" });
  assert.equal(s.rot, Math.fround(10 * r[0]));
  assert.equal(s.scale, Math.fround(1 * r[1]));
  assert.equal(s.dx, Math.fround(10 * r[2]));
  assert.equal(s.dy, Math.fround(10 * r[3]));
});
