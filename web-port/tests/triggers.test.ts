// M5 trigger runtime. Colour triggers appear in every level, so these guard the
// path that all 22 levels depend on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeLevelString, type Level } from "../src/gd/level.ts";
import {
  buildTriggers, cloneRuntime, createRuntime, groupState, movableGroups, parseGroups,
  resetRuntime, resolveColor, restoreRuntime,
  updateTriggers,
} from "../src/gd/triggers.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep } from "../src/game/sim.ts";

const assets = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "assets");
const loadLevel = (n: number) =>
  decodeLevelString(readFileSync(join(assets, "levels", `${n}.txt`), "utf8"));

/** a level containing just the given trigger objects */
function fakeLevel(objs: { id: number; x: number; y?: number; props: Record<number, string> }[]): Level {
  return {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0,
    lineColorChannel: 0, rawHeader: "",
    objects: objs.map((o) => ({
      id: o.id, x: o.x, y: o.y ?? 0,
      props: new Map(Object.entries(o.props).map(([k, v]) => [Number(k), v])),
    })),
  } as unknown as Level;
}

test("group ids parse from the '.'-separated key 57", () => {
  const o = { id: 1, x: 0, y: 0, props: new Map([[57, "3.17.2"]]) };
  assert.deepEqual(parseGroups(o as never), [3, 17, 2]);
  assert.deepEqual(parseGroups({ id: 1, x: 0, y: 0, props: new Map() } as never), []);
});

test("a colour trigger tweens its channel over the duration", () => {
  // id 29 targets channel 1000 (BG) — the one mapping OpenGD states outright
  const level = fakeLevel([{ id: 29, x: 100, props: { 7: "0", 8: "0", 9: "255", 10: "2" } }]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  rt.colors.set(1000, { r: 255, g: 0, b: 0, opacity: 1, blending: false });

  // not reached yet: nothing happens
  updateTriggers(rt, triggers, 50, 0.5);
  assert.equal(rt.colors.get(1000)!.b, 0);

  // reached: halfway through the 2s tween the channel is halfway to blue
  // fires here; an action moves from the step after it fires
  updateTriggers(rt, triggers, 120, 0);
  updateTriggers(rt, triggers, 120, 1);
  const mid = rt.colors.get(1000)!;
  assert.ok(Math.abs(mid.r - 127.5) < 1, `r ${mid.r}`);
  assert.ok(Math.abs(mid.b - 127.5) < 1, `b ${mid.b}`);

  updateTriggers(rt, triggers, 120, 1.1);
  const end = rt.colors.get(1000)!;
  assert.equal(end.r, 0);
  assert.equal(end.b, 255);
});

test("a move trigger offsets its target group and settles exactly", () => {
  const level = fakeLevel([
    { id: 901, x: 100, props: { 51: "7", 28: "60", 29: "-30", 10: "1" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);

  // fires here; an action moves from the step after it fires
  updateTriggers(rt, triggers, 120, 0);
  updateTriggers(rt, triggers, 120, 0.5);
  const half = groupState(rt, 7);
  assert.ok(Math.abs(half.dx - 30) < 1, `dx ${half.dx}`);
  assert.ok(Math.abs(half.dy + 15) < 1, `dy ${half.dy}`);

  updateTriggers(rt, triggers, 120, 0.6);
  const done = groupState(rt, 7);
  assert.equal(done.dx, 60);
  assert.equal(done.dy, -30);
});

test("toggle disables a group; alpha fades it", () => {
  const level = fakeLevel([
    { id: 1049, x: 10, props: { 51: "4", 56: "0" } },
    { id: 1007, x: 20, props: { 51: "5", 35: "0", 10: "1" } },
  ]);
  const rt = createRuntime(level);
  const list = buildTriggers(level);
  // fires here; an action moves from the step after it fires
  updateTriggers(rt, list, 30, 0);
  updateTriggers(rt, list, 30, 1);
  assert.equal(groupState(rt, 4).enabled, false);
  assert.equal(groupState(rt, 5).alpha, 0);
});

test("triggers only fire once, and only once the player reaches them", () => {
  const level = fakeLevel([{ id: 901, x: 500, props: { 51: "1", 28: "10", 10: "0" } }]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 499, 0.1);
  assert.equal(groupState(rt, 1).dx, 0);
  updateTriggers(rt, triggers, 501, 0.1);
  assert.equal(groupState(rt, 1).dx, 10);
  // passing it again must not re-apply the offset
  updateTriggers(rt, triggers, 900, 0.1);
  assert.equal(groupState(rt, 1).dx, 10);
});

test("Stereo Madness' colour triggers are found and drive the background", async () => {
  const level = await loadLevel(1);
  const triggers = buildTriggers(level);
  assert.ok(triggers.length >= 14, `found ${triggers.length} triggers`);
  const rt = createRuntime(level);
  const before = { ...rt.colors.get(1000)! };
  // run past the first BG trigger (x=135) and let its 10s tween finish
  for (let i = 0; i < 800; i++) updateTriggers(rt, triggers, 200, 1 / 60);
  const after = rt.colors.get(1000)!;
  assert.notDeepEqual(
    { r: after.r, g: after.g, b: after.b },
    { r: before.r, g: before.g, b: before.b },
    "the background channel should have changed");
});

test("movableGroups lists only groups a move/alpha/toggle trigger targets", () => {
  const level = fakeLevel([
    { id: 901, x: 0, props: { 51: "2" } },
    { id: 1049, x: 0, props: { 51: "9" } },
    { id: 29, x: 0, props: { 7: "1", 8: "2", 9: "3" } },
  ]);
  assert.deepEqual([...movableGroups(buildTriggers(level))].sort(), [2, 9]);
});

// --- shake trigger (1520) ---
// M8 shipped this without a test and it was never seen firing in a real level;
// these pin both the property mapping (key 75 strength, key 10 duration) and
// the fact that it survives the clone/restore that checkpoints rely on.

test("the shake trigger arms strength for its duration, then clears", () => {
  const level = fakeLevel([{ id: 1520, x: 100, props: { 75: "8", 10: "0.5" } }]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);

  // not reached yet
  updateTriggers(rt, triggers, 50, 1 / 60);
  assert.equal(rt.shake.strength, 0);

  updateTriggers(rt, triggers, 100, 1 / 60);
  assert.equal(rt.shake.strength, 8);
  assert.ok(rt.shake.remaining > 0.48, `remaining ${rt.shake.remaining}`);

  // run past the end: strength must return to exactly zero, not a residue
  for (let i = 0; i < 60; i++) updateTriggers(rt, triggers, 100, 1 / 60);
  assert.equal(rt.shake.remaining, 0);
  assert.equal(rt.shake.strength, 0);
});

test("a shake needs a duration and a strength above zero (win 0x4a6916)", () => {
  for (const props of [{ 75: "4" }, { 75: "4", 10: "0" }, { 10: "1" }, { 75: "-2", 10: "1" }]) {
    const level = fakeLevel([{ id: 1520, x: 0, props }]);
    const rt = createRuntime(level);
    updateTriggers(rt, buildTriggers(level), 0, 1 / 60);
    assert.equal(rt.shake.remaining, 0, JSON.stringify(props));
    assert.equal(rt.shake.strength, 0, JSON.stringify(props));
  }
});

test("shakeCamera caps the strength at 100 and keeps the interval (win 0x23bc50)", () => {
  const level = fakeLevel([{ id: 1520, x: 0, props: { 75: "250", 10: "1", 84: "0.25" } }]);
  const rt = createRuntime(level);
  updateTriggers(rt, buildTriggers(level), 0, 1 / 60);
  assert.equal(rt.shake.strength, 100);
  assert.equal(rt.shake.interval, 0.25);
});

test("Time Warp is clamped to 0.1..2 (win 0x3ab9a0)", () => {
  for (const [raw, want] of [["0.2", Math.fround(0.2)], ["5", 2], ["0", 0.1], ["-3", 0.1], ["1", 1]] as const) {
    const level = fakeLevel([{ id: 1935, x: 0, props: { 120: raw } }]);
    const rt = createRuntime(level);
    updateTriggers(rt, buildTriggers(level), 0, 1 / 60);
    assert.ok(Math.abs(rt.timeWarp - want) < 1e-6, `${raw} -> ${rt.timeWarp}`);
  }
});

test("Gravity 2066: absent is 0.1, and the value is clamped to 0.1..2 or -2..-0.1 (win 0x4aa616)", () => {
  for (const [props, want] of [[{}, 0.1], [{ 148: "0.5" }, 0.5], [{ 148: "9" }, 2], [{ 148: "0.01" }, 0.1],
    [{ 148: "-0.01" }, -0.1], [{ 148: "-7" }, -2], [{ 148: "-1" }, -1]] as const) {
    const level = fakeLevel([{ id: 2066, x: 0, props }]);
    const rt = createRuntime(level);
    updateTriggers(rt, buildTriggers(level), 0, 1 / 60);
    assert.equal(rt.gravityMods.length, 1);
    assert.ok(Math.abs(rt.gravityMods[0].v - want) < 1e-6, `${JSON.stringify(props)} -> ${rt.gravityMods[0].v}`);
  }
});

test("Gravity 2066 with Player Touch goes to the touching player only (win 0x4a6e1c)", () => {
  const level = fakeLevel([{ id: 2066, x: 0, props: { 148: "0.5", 201: "1" } }, { id: 2066, x: 0, props: { 148: "0.5", 138: "1" } }]);
  const list = buildTriggers(level);
  let rt = createRuntime(level);
  updateTriggers(rt, list, 0, 1 / 60);
  assert.deepEqual(rt.gravityMods.map((g) => [g.p1, g.p2]), [[true, false], [true, false]]);
  rt = createRuntime(level);
  rt.activator = 2;
  updateTriggers(rt, list, 0, 1 / 60);
  assert.deepEqual(rt.gravityMods.map((g) => [g.p1, g.p2]), [[false, true], [true, false]]);
});

test("a shake in flight survives clone/restore and is cleared by reset", () => {
  const level = fakeLevel([{ id: 1520, x: 0, props: { 75: "6", 10: "2" } }]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 0, 1 / 60);

  const snap = cloneRuntime(rt);
  for (let i = 0; i < 30; i++) updateTriggers(rt, triggers, 0, 1 / 60);
  assert.ok(rt.shake.remaining < snap.shake.remaining, "the live one should have run down");

  restoreRuntime(rt, snap);
  assert.equal(rt.shake.strength, 6);
  assert.equal(rt.shake.remaining, snap.shake.remaining);

  resetRuntime(rt, level);
  assert.equal(rt.shake.strength, 0);
  assert.equal(rt.shake.remaining, 0);
});

test("Deadlocked's first shake trigger fires with the strength the level asks for", async () => {
  const level = await loadLevel(21);
  const shakes = level.objects.filter((o) => o.id === 1520);
  assert.equal(shakes.length, 30, "level 21 should carry 30 shake triggers");

  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  // the first one sits at x=2685 asking for strength 5 over 0.3s
  updateTriggers(rt, triggers, 2685, 1 / 60);
  assert.equal(rt.shake.strength, 5);
  assert.ok(rt.shake.remaining > 0.28 && rt.shake.remaining <= 0.3,
    `remaining ${rt.shake.remaining}`);
});

test("an instant colour trigger stops a fade still running on its channel", () => {
  // Fingerdash x=13521: a snap to red lands while an 8 s fade is in flight
  const level = fakeLevel([
    { id: 29, x: 100, props: { 7: "0", 8: "0", 9: "255", 10: "8" } },
    { id: 29, x: 200, props: { 7: "255", 8: "0", 9: "0", 10: "0" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 120, 0);
  updateTriggers(rt, triggers, 120, 1);
  updateTriggers(rt, triggers, 220, 0);
  updateTriggers(rt, triggers, 220, 1);
  const c = rt.colors.get(1000)!;
  assert.deepEqual([c.r, c.g, c.b], [255, 0, 0]);
});

test("a colour trigger with Player Color 1/2 fades to the player's colour", () => {
  // Electrodynamix x=8223: RGB says red, key 15 says player colour 1
  const level = fakeLevel([
    { id: 29, x: 100, props: { 7: "255", 8: "0", 9: "10", 10: "0", 15: "1" } },
    { id: 899, x: 100, props: { 7: "255", 8: "0", 9: "10", 10: "0", 16: "1", 23: "5" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  rt.playerColors = [{ r: 128, g: 128, b: 128 }, { r: 1, g: 2, b: 3 }];
  updateTriggers(rt, triggers, 120, 0);
  const bg = rt.colors.get(1000)!, ch5 = rt.colors.get(5)!;
  assert.deepEqual([bg.r, bg.g, bg.b], [128, 128, 128]);
  assert.deepEqual([ch5.r, ch5.g, ch5.b], [1, 2, 3]);
});

test("a scale trigger (2067) eases a group's size about its centre group, and 'divide by' undoes it", () => {
  const level = fakeLevel([
    { id: 1, x: 200, y: 0, props: { 57: "5" } },          // the centre (group 5)
    { id: 2067, x: 100, props: { 51: "4", 71: "5", 150: "2", 151: "3", 10: "1" } },
    { id: 2067, x: 300, props: { 51: "4", 71: "5", 150: "2", 151: "3", 153: "1", 154: "1", 10: "0" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 120, 0);
  updateTriggers(rt, triggers, 120, 0.5);
  let g = groupState(rt, 4);
  assert.ok(Math.abs(g.sx - 1.5) < 1e-9 && Math.abs(g.sy - 2) < 1e-9, `halfway ${g.sx},${g.sy}`);
  updateTriggers(rt, triggers, 120, 0.5);
  g = groupState(rt, 4);
  assert.ok(Math.abs(g.sx - 2) < 1e-9 && Math.abs(g.sy - 3) < 1e-9);
  assert.equal(g.scx, 200);
  updateTriggers(rt, triggers, 320, 0);
  g = groupState(rt, 4);
  assert.ok(Math.abs(g.sx - 1) < 1e-9 && Math.abs(g.sy - 1) < 1e-9, "divided back to 1");
});

test("a trigger in a toggled-off group does not fire when passed", () => {
  // group 84 is switched off at x=100; the toggle at x=200 (a member of 84)
  // would switch group 85 off — it must stay on (Deadlocked x=14925)
  const level = fakeLevel([
    { id: 1049, x: 100, props: { 51: "84" } },
    { id: 1049, x: 200, props: { 51: "85", 57: "84" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 150, 0);
  assert.equal(groupState(rt, 84).enabled, false);
  updateTriggers(rt, triggers, 250, 0);
  assert.equal(groupState(rt, 85).enabled, true);
});

test("a zoom camera trigger (1913) eases the zoom to key 371 over its duration", () => {
  const level = fakeLevel([{ id: 1913, x: 100, props: { 371: "0.5", 10: "1" } }]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  assert.equal(rt.zoom, 1);
  updateTriggers(rt, triggers, 120, 0);
  updateTriggers(rt, triggers, 120, 0.5);
  assert.ok(Math.abs(rt.zoom - 0.75) < 1e-9, `halfway ${rt.zoom}`);
  updateTriggers(rt, triggers, 120, 0.5);
  assert.equal(rt.zoom, 0.5);
});

test("1005/1006 are the player's colours, also through a copy", () => {
  const rt = createRuntime(fakeLevel([]));
  rt.playerColors = [{ r: 125, g: 255, b: 0 }, { r: 255, g: 0, b: 255 }];
  const p2 = resolveColor(rt, 1006);
  assert.deepEqual([p2.r, p2.g, p2.b], [255, 0, 255]);
  const p1 = resolveColor(rt, 1005);
  assert.deepEqual([p1.r, p1.g, p1.b], [125, 255, 0]);
  // and they blend (additive) unless something sets them
  assert.equal(p1.blending, true);
  assert.equal(p2.blending, true);
  assert.equal(resolveColor(rt, 1).blending, false);
  rt.colors.set(7, { r: 0, g: 0, b: 0, opacity: 1, blending: false, copyChannel: 1006, copyHSV: { h: 0, s: 0, v: 0, sAbsolute: false, vAbsolute: false } } as never);
  const c = resolveColor(rt, 7);
  assert.deepEqual([c.r, c.g, c.b], [255, 0, 255]);
});

test("Spawn Ordered (key 441) fires the group's triggers in x order, (x − first x) / 311.58 s apart", () => {
  // Dash x 13305: a toggle orb spawns a sepia flash and, 150 units on, the
  // trigger that ends it — fired together the end cancelled the flash
  const level = fakeLevel([
    { id: 1268, x: 0, props: { 51: "7", 441: "1" } },
    { id: 2920, x: 1000, props: { 57: "7", 62: "1", 176: "1" } },
    { id: 2920, x: 1150, props: { 57: "7", 62: "1" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 10, 1 / 240);      // passes the spawn trigger
  for (let i = 0; i < 4; i++) updateTriggers(rt, triggers, 10, 1 / 240);
  assert.equal(rt.shader.sepia, 1, "the first fires at once");
  let t = 0;
  while (rt.shader.sepia === 1 && t < 2) { updateTriggers(rt, triggers, 10, 1 / 240); t += 1 / 240; }
  assert.ok(Math.abs(t - 150 / 311.58) < 0.02, `the second is ${t.toFixed(3)} s later`);
});

test("Shader Setup (2904) sets the shaded layer range: unset is 1..15, keys 196/197 narrow it", () => {
  const level = fakeLevel([
    { id: 2904, x: 100, props: { 196: "8", 197: "8" } },
    { id: 2904, x: 200, props: { 197: "12" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  assert.deepEqual(rt.shaderZ, [1, 15]);
  updateTriggers(rt, triggers, 150, 1 / 240);
  assert.deepEqual(rt.shaderZ, [8, 8], "Dash x 945: the player's layer alone");
  updateTriggers(rt, triggers, 250, 1 / 240);
  assert.deepEqual(rt.shaderZ, [1, 12]);
});

test("Options (2899) keys 165/199 switch the players' controls off (1) and back on (−1); 0 leaves them", () => {
  const level = fakeLevel([
    { id: 2899, x: 100, props: { 165: "1", 199: "1" } },
    { id: 2899, x: 200, props: { 165: "-1" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 150, 1 / 240);
  assert.deepEqual(rt.controlsOff, [true, true]);
  updateTriggers(rt, triggers, 250, 1 / 240);
  assert.deepEqual(rt.controlsOff, [false, true]);
  resetRuntime(rt, level);
  assert.deepEqual(rt.controlsOff, [false, false]);
});

test("Spawn Particle (3608) queues a copy of group 51's particles at group 71's object (or itself)", () => {
  const level = fakeLevel([
    { id: 3608, x: 100, props: { 51: "7", 71: "9" } },
    { id: 3608, x: 200, props: { 51: "8" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 250, 1 / 240);
  assert.deepEqual(rt.particleSpawns.map((q) => [q.group, q.posGroup, q.x]), [[7, 9, 100], [8, 0, 200]]);
});

test("Move trigger (901) target pos mode (key 100) moves target group to delta between target and source", () => {
  // Source marker (group 541) at (100, 273.5), target marker (group 542) at (100, 151.5)
  // Target group being moved: group 265
  // Move trigger at x=50: key 100=1 (target mode), 101=2 (y-only), 51=265 (target group), 71=542 (target marker), 395=541 (source marker), 10=0.5 (dur)
  const level = fakeLevel([
    { id: 1, x: 100, y: 273.5, props: { 57: "541" } },
    { id: 1, x: 100, y: 151.5, props: { 57: "542" } },
    { id: 901, x: 50, props: { 51: "265", 71: "542", 395: "541", 100: "1", 101: "2", 10: "0.5" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 60, 0); // fires
  updateTriggers(rt, triggers, 60, 0.5); // completes tween
  const g = groupState(rt, 265);
  assert.equal(g.dx, 0);
  assert.ok(Math.abs(g.dy - (151.5 - 273.5)) < 1e-4, `dy should be -122.0, got ${g.dy}`);
});

test("Move trigger target pos mode respects axis mode (0: both, 1: x-only, 2: y-only)", () => {
  const level = fakeLevel([
    { id: 1, x: 200, y: 300, props: { 57: "10" } }, // source
    { id: 1, x: 250, y: 360, props: { 57: "20" } }, // target (dx = 50, dy = 60)
    { id: 901, x: 20, props: { 51: "1", 71: "20", 395: "10", 100: "1", 101: "0", 10: "0" } },
    { id: 901, x: 40, props: { 51: "2", 71: "20", 395: "10", 100: "1", 101: "1", 10: "0" } },
    { id: 901, x: 60, props: { 51: "3", 71: "20", 395: "10", 100: "1", 101: "2", 10: "0" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 70, 0);
  assert.equal(groupState(rt, 1).dx, 50);
  assert.equal(groupState(rt, 1).dy, 60);
  assert.equal(groupState(rt, 2).dx, 50);
  assert.equal(groupState(rt, 2).dy, 0);
  assert.equal(groupState(rt, 3).dx, 0);
  assert.equal(groupState(rt, 3).dy, 60);
});

test("Move trigger target pos mode computes delta from live positions after prior group moves", () => {
  // Source marker in group 10 at (0, 100). Target marker in group 20 at (0, 200).
  // First, group 10 is moved up by 50 at instant x=10 (now at y=150).
  // Then target move trigger at x=30 moves group 1 to delta (200 - 150 = 50).
  const level = fakeLevel([
    { id: 1, x: 0, y: 100, props: { 57: "10" } },
    { id: 1, x: 0, y: 200, props: { 57: "20" } },
    { id: 901, x: 10, props: { 51: "10", 29: "50", 10: "0" } },
    { id: 901, x: 30, props: { 51: "1", 71: "20", 395: "10", 100: "1", 101: "2", 10: "0" } },
  ]);
  const triggers = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, triggers, 40, 0);
  assert.equal(groupState(rt, 10).dy, 50);
  assert.equal(groupState(rt, 1).dy, 50);
});

test("Dash (Level 22) crusher ceiling (group 265) descends and holds flat at -122.1", async () => {
  const level = await loadLevel(22);
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }));
  const sim = createSim(2600, 311.58, level);
  if (sim.triggers) {
    while (sim.triggers.rt.next < sim.triggers.list.length && sim.triggers.list[sim.triggers.rt.next].x <= 2600) {
      sim.triggers.rt.next++;
    }
    sim.triggers.rt.channel = 0;
    sim.triggers.rt.dir = 4;
  }
  sim.player.sideways = false;
  sim.player.y = 400;
  const dt = 1 / 240;
  let t = 0;
  while (sim.player.x < 3600 && t < 4) {
    simStep(sim, world, dt, false);
    sim.dead = false; sim.deathCause = undefined; sim.player.y = 400; sim.player.yVel = 0;
    t += dt;
  }
  const g = groupState(sim.triggers!.rt, 265);
  assert.ok(Math.abs(g.dy - -122.1) < 0.2, `expected g265.dy ≈ -122.1, got ${g.dy}`);
});


test("Scale 2067: a factor of 0 is 1, a negative factor is used (win 0x21f4c0)", () => {
  const level = fakeLevel([
    { id: 2067, x: 0, props: { 51: "3", 150: "0", 151: "2" } },
    { id: 2067, x: 0, props: { 51: "4", 150: "-1", 151: "-0.5" } },
  ]);
  const rt = createRuntime(level);
  updateTriggers(rt, buildTriggers(level), 0, 1 / 60);
  assert.deepEqual([groupState(rt, 3).sx, groupState(rt, 3).sy], [1, 2]);
  assert.deepEqual([groupState(rt, 4).sx, groupState(rt, 4).sy], [-1, -0.5]);
});
