// Custom particle object 2065: key 145 decoding (`particleStringToStruct`,
// m1 0x44e1b4) and GD's own particle rules (`initParticle` m1 0x6cdaa0,
// `update` m1 0x6ce94c, `updateQuadWithParticle` m1 0x52aa70).
import { test } from "node:test";
import assert from "node:assert/strict";
import { customParticleConfig, parseParticleString, particleTextureName } from "../src/gd/customParticles.ts";
import { CCEmitter, additiveQuad } from "../src/engine/ccparticles.ts";

// a real Dash string (x 2329: the green guide arrow)
const DASH = "10a0.51a1a0.3a115a90a0a451a227a70a0a0a0a0a0a0a0a20a7a0a0a1a0a0.933333a0a0a0a1a0a-1a1a0a0a1a0a0a0a0a0a1a0a0a0a0.2a0a0a0a0a0a0a0a0a2a1a1a0a0a34a0a5.28a0.95a0a0";

test("the 63 fields land in ParticleStruct order", () => {
  const s = parseParticleString(DASH)!;
  assert.equal(s.totalParticles, 10);
  assert.equal(s.duration, 0.51);
  assert.equal(s.life, 1);
  assert.equal(s.lifeVar, 0.3);
  assert.equal(s.emissionRate, 115);
  assert.equal(s.angle, 90);
  assert.equal(s.speed, 451);
  assert.equal(s.speedVar, 227);
  assert.equal(s.posVarX, 70);
  assert.equal(s.startSize, 20);
  assert.equal(s.startSizeVar, 7);
  assert.deepEqual(s.start, [1, 0, 0.933333, 0, 0, 0, 1, 0]);
  assert.equal(s.endSize, -1);
  assert.equal(s.fadeOut, 0.2);
  assert.equal(s.positionType, 2);
  assert.equal(s.additive, true);
  assert.equal(s.startSpinEqualToEndSpin, true);
  assert.equal(s.textureIndex, 34);
  assert.equal(s.frictionPos, 5.28);
  assert.equal(s.frictionPosVar, 0.95);
  assert.equal(particleTextureName(s.textureIndex), "particle_34_001.png");
});

test("short strings are refused", () => {
  assert.equal(parseParticleString("10a1a2"), null);
  assert.equal(customParticleConfig(undefined), null);
});

const seq = (v: number) => () => v; // rand() constant: r11() = 2v − 1

test("GD rules: explicit emission rate, life floor, end size without the −1 case", () => {
  const made = customParticleConfig(DASH)!;
  const e = new CCEmitter(made.cfg, seq(0)); // r11 = −1
  assert.equal(e.emissionRate, 115);
  e.update(1 / 100);
  assert.equal(e.count, 1);
  // size 20 − 7 = 13 shrinking to max(0, −1 − 1) = 0 over life 1 − 0.3
  let size = -1;
  e.forEach((q) => { size = q.size; });
  assert.ok(size < 13 && size > 12, `size ${size}`);
});

test("fade in and fade out scale the opacity", () => {
  const { cfg } = customParticleConfig(DASH)!;
  Object.assign(cfg, { life: 1, lifeVar: 0, maxParticles: 1, startColor: [1, 1, 1, 1], startColorVar: [0, 0, 0, 0],
    endColor: [1, 1, 1, 1], endColorVar: [0, 0, 0, 0] });
  cfg.gd = { ...cfg.gd!, emissionRate: 1000, fadeIn: 0.2, fadeInVar: 0, fadeOut: 0.2, fadeOutVar: 0,
    frictionPos: 0, frictionPosVar: 0 };
  const e = new CCEmitter(cfg, seq(0.5));
  const alpha = () => { let a = -1; e.forEach((q) => { a = q.a; }); return a; };
  e.update(0.0011); // born
  e.update(0.1);    // age 0.1 of a 0.2 fade-in
  assert.ok(Math.abs(alpha() - 0.5) < 0.01, `in ${alpha()}`);
  e.update(0.5);    // age 0.6: full
  assert.ok(Math.abs(alpha() - 1) < 1e-6);
  e.update(0.3);    // 0.1 left of a 0.2 fade-out
  assert.ok(Math.abs(alpha() - 0.5) < 0.02, `out ${alpha()}`);
});

test("an additive particle's fade and its system's opacity reach its colour as well as its alpha", () => {
  // `updateQuadWithParticle` (libcocos2d 0x6b0ae): one factor, the system's
  // opacity byte times the fade, multiplies all four of the quad's colour
  const { cfg } = customParticleConfig(DASH)!;
  Object.assign(cfg, { life: 1, lifeVar: 0, maxParticles: 1, startColor: [1, 0.5, 0.25, 0.8], startColorVar: [0, 0, 0, 0],
    endColor: [1, 0.5, 0.25, 0.8], endColorVar: [0, 0, 0, 0] });
  cfg.gd = { ...cfg.gd!, emissionRate: 1000, fadeIn: 0.2, fadeInVar: 0, fadeOut: 0, fadeOutVar: 0,
    frictionPos: 0, frictionPosVar: 0, uniformColor: undefined };
  const e = new CCEmitter(cfg, seq(0.5));
  e.update(0.0011);
  e.update(0.1); // half way through the fade-in
  const c: [number, number, number, number] = [0, 0, 0, 0];
  let fade = -1;
  e.forEach((q) => { fade = q.fade; additiveQuad(q, 0.5, c); });
  assert.ok(Math.abs(fade - 0.5) < 0.01, `fade ${fade}`);
  const k = fade * 0.5;
  assert.ok(Math.abs(c[0] - 1 * k) < 1e-6 && Math.abs(c[1] - 0.5 * k) < 1e-6 && Math.abs(c[2] - 0.25 * k) < 1e-6, `${c}`);
  assert.ok(Math.abs(c[3] - 0.8 * k) < 1e-6, `alpha ${c[3]}`);
});

test("friction slows the particle by 1 − f·dt a step", () => {
  const { cfg } = customParticleConfig(DASH)!;
  Object.assign(cfg, { life: 10, lifeVar: 0, maxParticles: 1, speed: 100, speedVar: 0, angle: 0, angleVar: 0,
    posVarX: 0, posVarY: 0 });
  cfg.gd = { ...cfg.gd!, emissionRate: 1000, frictionPos: 1, frictionPosVar: 0, fadeIn: 0, fadeOut: 0 };
  const e = new CCEmitter(cfg, seq(0.5));
  e.positionType = "grouped";
  const x = () => { let v = 0; e.forEach((q) => { v = q.x; }); return v; };
  e.update(0.0011);
  const x0 = x();
  e.update(0.1);
  const x1 = x();
  e.update(0.1);
  const x2 = x();
  // speed 100 → 90 after the first step's friction, so the second step is 9
  assert.ok(Math.abs((x1 - x0) - 10) < 0.2, `${x1 - x0}`);
  assert.ok(Math.abs((x2 - x1) - 9) < 0.2, `${x2 - x1}`);
});

// `applyParticleSettings` (win 0x4a0230): a grouped system takes the object's
// getScaleX() / getScaleY(), which the loader fills from keys 128/129 or key 32
test("a grouped particle object takes its object's scale per axis", async () => {
  const { particleObjectScale } = await import("../src/scenes/levelScene.ts");
  const m = (o: Record<number, string>) => new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));
  assert.deepEqual(particleObjectScale(m({})), [1, 1]);
  assert.deepEqual(particleObjectScale(m({ 32: "2" })), [2, 2]);
  assert.deepEqual(particleObjectScale(m({ 128: "2.852" })), [2.852, 1]);
  assert.deepEqual(particleObjectScale(m({ 32: "3", 128: "0.75", 129: "-0.5" })), [0.75, -0.5]);
});

// `updateGradientLayers` (win 0x21fe00) passes each end's channel colour
// through the trigger's HSV for that slot (0x220229, 0x2202ad).
test("a gradient trigger's HSV is read per end, and only when switched on", async () => {
  const { gradientHsv } = await import("../src/scenes/levelScene.ts");
  const props = new Map<number, string>([
    ["21", "3"], ["22", "3"], ["41", "1"], ["43", "0a2.32a0.16a0a0"], ["44", "0a1a0.5a0a0"],
  ].map(([k, v]) => [Number(k), v]));
  const base = gradientHsv(props, false);
  assert.ok(base, "the base end is shifted");
  assert.ok(Math.abs(base.hsv.v - 0.16) < 1e-6);
  // key 42 is not set, so the detail end's stored shift is not used
  assert.equal(gradientHsv(props, true), undefined);
  props.set(42, "1");
  assert.ok(Math.abs(gradientHsv(props, true)!.hsv.v - 0.5) < 1e-6);
});

test("the plist particle objects take their colours and scale as claimParticle sets them", async () => {
  const { PLIST_PARTICLE_OBJECTS, plistParticleColors, scaledDefaults } = await import("../src/gd/particleObjects.ts");
  const { cfg } = customParticleConfig(DASH)!;
  const base = { ...cfg, startColor: [1, 1, 1, 0.75] as [number, number, number, number], startSize: 8, startSizeVar: 2, endSize: 1,
    posVarX: 40, posVarY: 0, speed: 15, speedVar: 5, mode: "gravity" as const };
  const main = { r: 0.2, g: 0.4, b: 0.6 }, detail = { r: 0.9, g: 0.8, b: 0.7 };
  // 1700 (bubbleEffect): the object's colour at the plist's start alpha, fading to its detail colour at 0
  const bubble = PLIST_PARTICLE_OBJECTS.get(1700)!;
  assert.equal(bubble.plist, "bubbleEffect");
  assert.equal(bubble.grouped, true);
  assert.deepEqual(plistParticleColors(bubble, base, main, detail), { start: [0.2, 0.4, 0.6, 0.75], end: [0.9, 0.8, 0.7, 0] });
  // 1586 (fireballEffect): the detail colour at alpha 1, fading to the object's colour at 0
  const fire = PLIST_PARTICLE_OBJECTS.get(1586)!;
  assert.equal(fire.plist, "fireballEffect");
  assert.equal(fire.grouped, false);
  assert.deepEqual(plistParticleColors(fire, base, main, detail), { start: [0.9, 0.8, 0.7, 1], end: [0.2, 0.4, 0.6, 0] });
  // loadScaledDefaults: sizes, position variance and speed by the object's scale; nothing else
  const s = scaledDefaults(base, 2);
  assert.deepEqual([s.startSize, s.startSizeVar, s.endSize, s.posVarX, s.speed, s.speedVar], [16, 4, 2, 80, 30, 10]);
  assert.equal(s.life, base.life);
  assert.equal(scaledDefaults({ ...base, mode: "radius" }, 2).speed, 15);
});

test("particle anchors distinguish a single member, a parent and an ambiguous group", async () => {
  const { LevelScene } = await import("../src/scenes/levelScene.ts");
  const scene = new LevelScene();
  const objects = ["1.1.2.3", "2.3", "2"].map((groups, i) => ({
    id: 2065, x: i, y: 0, props: new Map([[57, groups], [34, i === 2 ? "1" : "0"]]),
  }));
  scene.level = { objects } as typeof scene.level;
  const anchors = scene as unknown as { groupMainObject(id: number, any?: boolean): unknown };
  assert.equal(anchors.groupMainObject(1), objects[0]);
  assert.equal(anchors.groupMainObject(2), objects[2]);
  assert.equal(anchors.groupMainObject(2, true), objects[0]);
  assert.equal(anchors.groupMainObject(3), null);
  assert.equal(anchors.groupMainObject(4), null);
});
