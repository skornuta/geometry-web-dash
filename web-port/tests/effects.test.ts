// Tests for the particle pool and screen shake (M8).
//
// These are cosmetic systems, so what is worth pinning is not how they *look*
// but that they cannot misbehave during play: the pool must never grow or leak,
// emission must be frame-rate independent, and a shake must always decay back to
// exactly zero rather than leaving the camera permanently off-centre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ParticleSystem } from "../src/engine/particles.ts";
import {
  PlayerEffects, Shake, DEATH_SHAKE, EFFECT_PLISTS, particleColors, strongColor,
  type EffectLibrary, type EffectName, type PlayerView,
  emitterAnchor, CameraShake } from "../src/gd/effects.ts";
import type { Gamemode } from "../src/gd/gamemodes.ts";
import { readFileSync } from "node:fs";
import { parsePlist } from "../src/engine/plist.ts";
import { CCEmitter, particleConfigFromPlist, type ParticleConfig } from "../src/engine/ccparticles.ts";
import { placeObjectEmitter } from "../src/gd/effects.ts";

/** the effect plists as the browser would load them, from public/assets */
function effectLibraryFromDisk(): EffectLibrary {
  const m = new Map<EffectName, ParticleConfig>();
  for (const n of EFFECT_PLISTS) {
    const xml = readFileSync(new URL(`../public/assets/${n}.plist`, import.meta.url), "utf8");
    m.set(n, particleConfigFromPlist(parsePlist(xml) as Record<string, unknown>));
  }
  return m;
}

test("particles die exactly at the end of their life", () => {
  const ps = new ParticleSystem(16);
  ps.spawn(0, 0, {
    life: 1, vx: 0, vy: 0, ax: 0, ay: 0, size0: 4, size1: 0, r: 1, g: 1, b: 1,
    a0: 1, a1: 0, rot: 0, spin: 0, additive: false,
  });
  assert.equal(ps.liveCount, 1);
  ps.update(0.5);
  assert.equal(ps.liveCount, 1, "still alive halfway through");
  ps.update(0.6);
  assert.equal(ps.liveCount, 0, "gone once past its life");
});

test("the pool never exceeds its capacity, however hard it is pushed", () => {
  const ps = new ParticleSystem(32);
  const spec = {
    life: 1, vx: 0, vy: 0, ax: 0, ay: 0, size0: 4, size1: 0, r: 1, g: 1, b: 1,
    a0: 1, a1: 0, rot: 0, spin: 0, additive: false,
  };
  for (let i = 0; i < 500; i++) ps.spawn(0, 0, spec);
  assert.ok(ps.liveCount <= 32, `live ${ps.liveCount} <= capacity 32`);
  assert.equal(ps.capacity, 32, "capacity is fixed — the pool does not grow");
});

test("a particle interpolates size and alpha across its life", () => {
  const ps = new ParticleSystem(4);
  ps.spawn(0, 0, {
    life: 1, vx: 0, vy: 0, ax: 0, ay: 0, size0: 10, size1: 0, r: 1, g: 0, b: 0,
    a0: 1, a1: 0, rot: 0, spin: 0, additive: true,
  });
  ps.update(0.5);
  const seen: { size: number; a: number; additive: boolean }[] = [];
  ps.forEach((d) => seen.push({ size: d.size, a: d.a, additive: d.additive }));
  assert.equal(seen.length, 1);
  assert.ok(Math.abs(seen[0].size - 5) < 1e-6, "size is halfway");
  assert.ok(Math.abs(seen[0].a - 0.5) < 1e-6, "alpha is halfway");
  assert.equal(seen[0].additive, true);
});

test("velocity and acceleration actually move a particle", () => {
  const ps = new ParticleSystem(4);
  ps.spawn(0, 0, {
    life: 10, vx: 100, vy: 0, ax: 0, ay: -100, size0: 1, size1: 1,
    r: 1, g: 1, b: 1, a0: 1, a1: 1, rot: 0, spin: 0, additive: false,
  });
  ps.update(1);
  let pos = { x: 0, y: 0 };
  ps.forEach((d) => { pos = { x: d.x, y: d.y }; });
  assert.ok(Math.abs(pos.x - 100) < 1e-6, "moved by its x velocity");
  assert.ok(pos.y < 0, "pulled down by its acceleration");
});

test("clear empties the pool", () => {
  const ps = new ParticleSystem(64);
  for (let i = 0; i < 20; i++) {
    ps.spawn(0, 0, {
      life: 1, vx: 0, vy: 0, ax: 0, ay: 0, size0: 4, size1: 0, r: 1, g: 1, b: 1,
      a0: 1, a1: 0, rot: 0, spin: 0, additive: false,
    });
  }
  assert.ok(ps.liveCount > 0);
  ps.clear();
  assert.equal(ps.liveCount, 0);
});

const lib = effectLibraryFromDisk();

function view(mode: Gamemode, onGround: boolean, over: Partial<PlayerView> = {}): PlayerView {
  return { x: 100, y: 15, mode, onGround, gravityFlipped: false, mini: false, yVel: 0, ...over };
}

test("strongColor lifts a colour with no full channel by up to 1.5", () => {
  // GameToolbox::strongColor (m1 0x44b154)
  assert.deepEqual(strongColor([255, 10, 10]), [255, 10, 10]);
  assert.deepEqual(strongColor([100, 50, 0]), [150, 75, 0]);
  // float arithmetic truncated, as `fcvtzs` does: 200 · (255 / 200) lands just under 255
  assert.deepEqual(strongColor([200, 100, 50]), [254, 127, 63]);
  // a black colour 1 hands the particles colour 2
  assert.deepEqual(particleColors([0, 0, 0], [0, 255, 0]).a, [0, 255, 0]);
});

test("a grounded cube drags, an airborne one stops after 0.06 s", () => {
  const fx = new PlayerEffects(lib);
  fx.update(0.2, view("cube", true), false, false, 311);
  assert.ok(fx.drag.active && fx.drag.count > 0, "a grounded cube drags");
  fx.update(0.05, view("cube", false), false, false, 311);
  assert.ok(fx.drag.active, "still emitting inside the 0.06 s grace");
  fx.update(0.05, view("cube", false), false, false, 311);
  assert.equal(fx.drag.active, false, "and stopped after it");
});

test("the ship flames, and thrusts only while held", () => {
  const fx = new PlayerEffects(lib);
  fx.update(0.1, view("ship", false), false, false, 311);
  assert.ok(fx.flame.active, "the vehicle flame runs in a ship");
  assert.equal(fx.thrust.active, false);
  fx.update(0.1, view("ship", false), true, false, 311);
  assert.ok(fx.thrust.active, "holding thrusts");
  fx.update(0.1, view("cube", true), false, false, 311);
  assert.equal(fx.flame.active, false, "a cube has no flame");
});

test("a landing fires one of the two landing bursts, flipped with gravity", t => {
  t.mock.method(Math, "random", () => 0.75);
  const fx = new PlayerEffects(lib);
  fx.update(0.1, view("cube", false), false, false, 311);
  fx.update(1 / 60, view("cube", true), false, false, 311);
  // landEffect's whole budget of 10 fires at once; lifespan 0 ± 0.6 means the
  // ones born with no life die on that same update, as in the stock engine
  assert.ok(fx.land[0].count > 0 && fx.land[0].count <= 10, `a burst (${fx.land[0].count})`);
  fx.update(0.1, view("cube", false, { gravityFlipped: true }), false, false, 311);
  fx.update(1 / 60, view("cube", true, { gravityFlipped: true }), false, false, 311);
  assert.ok(fx.land[1].cfg.angle < 0, "the second burst points the other way");
});

test("the wave trail bends where the wave changes direction", () => {
  const fx = new PlayerEffects(lib);
  fx.update(0.1, view("wave", false, { yVel: 300 }), true, false, 311);
  fx.update(0.1, view("wave", false, { x: 130, y: 45, yVel: 300 }), true, false, 311);
  fx.update(0.1, view("wave", false, { x: 160, y: 75, yVel: -300 }), false, false, 311);
  assert.equal(fx.wave.count, 2, "a start point and one bend");
  let segs = 0;
  fx.wave.forEachSegment(() => { segs++; });
  assert.equal(segs, 2, "each point runs to the next, the last to the head");
});

test("an orb, a pad or a flip starts the streak; landing ends it", () => {
  const fx = new PlayerEffects(lib);
  fx.activateStreak();
  fx.update(0.02, view("cube", false, { x: 0 }), false, false, 311);
  fx.update(0.02, view("cube", false, { x: 20 }), false, false, 311);
  assert.ok(fx.streak.count >= 2, "the streak records points in the air");
  fx.update(0.02, view("cube", true, { x: 40 }), false, false, 311);
  const n = fx.streak.count;
  fx.update(0.02, view("cube", true, { x: 60 }), false, false, 311);
  assert.ok(fx.streak.count <= n, "and stops growing once the cube lands");
});

test("shake decays to exactly zero and leaves the camera centred", () => {
  const s = new Shake();
  s.add(DEATH_SHAKE);
  assert.ok(s.strength > 0);
  for (let i = 0; i < 200; i++) s.update(1 / 60);
  assert.equal(s.strength, 0, "strength lands on exactly zero");
  assert.equal(s.x, 0, "and the offset with it");
  assert.equal(s.y, 0);
});

test("two shakes at once take the stronger rather than summing", () => {
  const s = new Shake();
  s.add(5);
  s.add(9);
  assert.equal(s.strength, 9);
  s.add(3);
  assert.equal(s.strength, 9, "a weaker shake does not reduce a stronger one");
});

test("shake offsets stay within the current strength", () => {
  const s = new Shake();
  s.add(10);
  for (let i = 0; i < 40; i++) {
    s.update(1 / 60);
    assert.ok(Math.abs(s.x) <= 10 + 1e-9, `x within strength (${s.x})`);
    assert.ok(Math.abs(s.y) <= 10 + 1e-9, `y within strength (${s.y})`);
  }
});

test("reset clears a shake immediately", () => {
  const s = new Shake();
  s.add(DEATH_SHAKE);
  s.update(1 / 60);
  s.reset();
  assert.equal(s.strength, 0);
  assert.equal(s.x, 0);
  assert.equal(s.y, 0);
});

test("swingBurstEffect is loaded and fires alternating bursts on direction flip in swing mode", () => {
  const fx = new PlayerEffects(lib);
  assert.ok(fx.swingBurst, "swingBurst emitters created");
  assert.equal(fx.swingBurst.length, 2);
  assert.equal(fx.swingBurst[0].active, false);
  assert.equal(fx.swingBurst[1].active, false);

  // entering swing mode
  fx.update(0.02, view("swing", false, { x: 100, y: 150, gravityFlipped: false }), false, false, 311);
  assert.equal(fx.swingBurst[0].active, false);
  assert.equal(fx.swingBurst[1].active, false);

  // flipping gravity in swing mode fires first burst at the rear
  fx.update(0.02, view("swing", false, { x: 120, y: 160, gravityFlipped: true }), false, false, 311);
  assert.equal(fx.swingBurst[0].active, true);
  assert.equal(fx.swingBurst[0].x, 110, "placed at x - 10 * size");
  assert.equal(fx.swingBurst[1].active, false);

  // flipping back fires second alternating burst
  fx.update(0.02, view("swing", false, { x: 140, y: 155, gravityFlipped: false }), false, false, 311);
  assert.equal(fx.swingBurst[1].active, true);
  assert.equal(fx.swingBurst[1].x, 130);

  // constant gravity does not fire a new burst
  fx.tick(0.1);
  assert.equal(fx.swingBurst[0].active, false);
  assert.equal(fx.swingBurst[1].active, false);
  fx.update(0.02, view("swing", false, { x: 160, y: 150, gravityFlipped: false }), false, false, 311);
  assert.equal(fx.swingBurst[0].active, false);
  assert.equal(fx.swingBurst[1].active, false);

  // reset clears all
  fx.reset();
  assert.equal(fx.swingBurst[0].active, false);
  assert.equal(fx.swingBurst[1].active, false);
});


// `PlayerObject::setPosition` (2.2081 Windows 0x39c640): see `emitterAnchor`
test("the classic ship's flame sits at the ship sprite's (0, −5) plus (−12, −4), not the jetpack's −18", () => {
  const a = emitterAnchor("ship", 1, 1, 0);
  assert.equal(a.x, -12);
  assert.equal(a.y, -9);
});

test("the flame turns with the ship and mirrors under reversed gravity", () => {
  // nose up a quarter turn: the point behind-below the ship swings to below-ahead… of its tail
  const up = emitterAnchor("ship", 1, 1, Math.PI / 2);
  assert.ok(Math.abs(up.x - 9) < 1e-9 && Math.abs(up.y - -12) < 1e-9);
  const flipped = emitterAnchor("ship", 1, -1, 0);
  assert.equal(flipped.x, -12);
  assert.equal(flipped.y, 9);
});

test("the UFO's flame is its sprite's (0, −7) plus (0, −3); the swing's is (−10, 0)", () => {
  assert.deepEqual(emitterAnchor("ufo", 1, 1, 0), { x: 0, y: -10 });
  assert.deepEqual(emitterAnchor("swing", 1, 1, 0), { x: -10, y: 0 });
});

test("ground modes keep the default (−12·size, −4), mirrored with gravity", () => {
  assert.deepEqual(emitterAnchor("cube", 1, 1, 1.23), { x: -12, y: -4 });
  assert.deepEqual(emitterAnchor("robot", 0.6, -1, 0), { x: -12 * 0.6, y: 4 });
});

test("CameraShake: a fresh random offset of up to the strength, on each interval (win 0x23e117)", () => {
  const seq = [1, 0, 0.5, 0.75, 0.25, 0.25];
  let i = 0;
  const rand = () => seq[i++ % seq.length];
  const c = new CameraShake();
  // inactive: no offset, and no random number drawn
  c.update(false, 10, 0, 0, rand);
  assert.deepEqual([c.x, c.y, i], [0, 0, 0]);
  // interval 0: redrawn on every call, each axis strength * (rand * 2 - 1)
  c.update(true, 10, 0, 1, rand);
  assert.deepEqual([c.x, c.y], [10, -10]);
  c.update(true, 10, 0, 1.01, rand);
  assert.deepEqual([c.x, c.y], [0, 5]);
  // with an interval the offset is held until more than that long has passed
  c.update(true, 10, 0.5, 1.4, rand);
  assert.deepEqual([c.x, c.y], [0, 5]);
  c.update(true, 10, 0.5, 1.6, rand);
  assert.deepEqual([c.x, c.y], [-5, -5]);
  // the strength does not decay while the shake runs
  c.update(true, 10, 0.5, 2.2, rand);
  assert.deepEqual([c.x, c.y], [10, -10]);
  // and it is gone the moment the shake is over
  c.update(false, 10, 0.5, 2.3, rand);
  assert.deepEqual([c.x, c.y], [0, 0]);
});

// `claimParticle` (win 0x198db0), `updateParticleOpacity` (win 0x198ab0),
// `GameObject::setVisible` (win 0x198c90)
function portalEmitter(): CCEmitter {
  const cfg = particleConfigFromPlist(parsePlist(readFileSync(new URL("../public/assets/portalEffect02.plist", import.meta.url), "utf8")));
  const e = new CCEmitter(cfg);
  e.positionType = "grouped";
  return e;
}

test("an object's particles sit where it is drawn, at its scale", () => {
  const e = portalEmitter();
  assert.equal(placeObjectEmitter(e, { x: 120, y: 45, a: 1, kx: 1, ky: 1 }, 0.54, 0.54), true);
  assert.deepEqual([e.x, e.y, e.scale, e.scaleY], [120, 45, 0.54, undefined]);
  // a scale trigger's share multiplies the object's own, per axis; a mirror does not shrink it
  placeObjectEmitter(e, { x: 0, y: 0, a: 1, kx: 2, ky: 3 }, -0.5, 0.5);
  assert.deepEqual([e.scale, e.scaleY], [1, 1.5]);
});

test("particles stop at an opacity of 50 or less and start again above it", () => {
  const e = portalEmitter();
  for (let i = 0; i < 30; i++) e.update(1 / 60);
  assert.ok(e.count > 0);
  // 50/255 is still the stop side of the game's compare
  assert.equal(placeObjectEmitter(e, { x: 0, y: 0, a: 50.9 / 255, kx: 1, ky: 1 }), true);
  assert.equal(e.active, false);
  const left = e.count;
  assert.ok(left > 0, "the live particles finish");
  for (let i = 0; i < 600; i++) e.update(1 / 60);
  assert.equal(e.count, 0);
  placeObjectEmitter(e, { x: 0, y: 0, a: 51 / 255, kx: 1, ky: 1 });
  assert.equal(e.active, true);
  for (let i = 0; i < 30; i++) e.update(1 / 60);
  assert.ok(e.count > 0);
});

test("an object that is not drawn shows no particles", () => {
  const e = portalEmitter();
  assert.equal(placeObjectEmitter(e, null), false);
  assert.equal(e.active, false);
});

test("an emitter scaled per axis spreads its particles by each axis", () => {
  const e = portalEmitter();
  for (let i = 0; i < 30; i++) e.update(1 / 60);
  const at = (sx: number, sy?: number) => { e.scale = sx; e.scaleY = sy; const p: number[][] = []; e.forEach((q) => p.push([q.x, q.y, q.size])); return p; };
  const one = at(1), two = at(2, 3);
  for (let i = 0; i < one.length; i++) {
    assert.ok(Math.abs(two[i][0] - one[i][0] * 2) < 1e-6 && Math.abs(two[i][1] - one[i][1] * 3) < 1e-6);
    assert.ok(Math.abs(two[i][2] - one[i][2] * 2.5) < 1e-6);
  }
});
