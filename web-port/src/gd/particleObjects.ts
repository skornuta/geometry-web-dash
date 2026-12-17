// The two particle objects the game ships a plist for: 1586 (square
// particles) and 1700 (round ones). In the editor each is the "P" button
// (`edit_eParticleBtn_001.png`); in a level it is only its particle system.
//
// `GameObject::customSetup` (win 0x190e66: `id - 5` through the byte table at
// 0x194b44 and the jump table at 0x1948dc) sends 1586 to 0x19172d and 1700 to
// 0x1917c0. Both set the base colour's default channel to 1011, the object
// type to 7, and outside the editor (`+0x28d` clear) call
// `createAndAddParticle(7, plist, tag, positionType)` (win 0x198b20):
//
// | id   | plist                | position type | flags                    |
// | 1586 | fireballEffect.plist | 1 (relative)  | `+0x33c` = 1, `+0x430` = 1 |
// | 1700 | bubbleEffect.plist   | 2 (grouped)   | none                     |
//
// `GameObject::claimParticle` (win 0x198d70) then, on the claimed system:
// - `+0x33c` set: `setScale(1.0)` (the float at 0x622c24); clear: the object's
//   `getScaleX()` / `getScaleY()` (0x198f31-0x198f7a);
// - `+0x430` set: `setRotation(0)`; clear: the object's rotation (0x198f84-0x198fb1);
// - 1700 (0x198feb): start colour = the object's own colour with the plist's
//   start alpha, end colour = its detail sprite's colour with alpha 0;
// - 1586 (0x199145): start colour = the detail sprite's colour with alpha 1,
//   end colour = the object's own colour with alpha 0, then
//   `loadScaledDefaults(object scale)` (0x199241, the float at `+0x488`).
// Where the object has no detail sprite its own colour stands for both.
import type { ParticleConfig } from "../engine/ccparticles.ts";

export interface PlistParticleObject {
  plist: "fireballEffect" | "bubbleEffect";
  /** grouped moves, turns and scales with the object; relative only moves with it */
  grouped: boolean;
  /** the start colour is the detail colour and the end the main one, not the other way round */
  startFromDetail: boolean;
  /** the start alpha the game writes, or null to keep the plist's */
  startAlpha: number | null;
  /** `loadScaledDefaults` with the object's scale */
  scaledDefaults: boolean;
}

export const PLIST_PARTICLE_OBJECTS: ReadonlyMap<number, PlistParticleObject> = new Map<number, PlistParticleObject>([
  [1586, { plist: "fireballEffect", grouped: false, startFromDetail: true, startAlpha: 1, scaledDefaults: true }],
  [1700, { plist: "bubbleEffect", grouped: true, startFromDetail: false, startAlpha: null, scaledDefaults: false }],
]);

/**
 * `CCParticleSystem::loadScaledDefaults(s)` (libcocos2d 0x68dd0): three sizes
 * (`+0x234`, `+0x238`, `+0x23c` from the defaults at `+0x2f0`, `+0x2f4`,
 * `+0x2fc`), the position variance (`+0x1e0` from `+0x30c`) and, for a
 * gravity emitter, the speed and its variance (from `+0x304`, `+0x308`) each
 * become the plist's value times `s`.
 * APPROXIMATION: the three sizes are taken to be the start size, its variance
 * and the end size; the field names were not confirmed.
 */
export function scaledDefaults(cfg: ParticleConfig, s: number): ParticleConfig {
  const out: ParticleConfig = {
    ...cfg,
    startSize: cfg.startSize * s, startSizeVar: cfg.startSizeVar * s, endSize: cfg.endSize * s,
    posVarX: cfg.posVarX * s, posVarY: cfg.posVarY * s,
  };
  if (cfg.mode === "gravity") { out.speed = cfg.speed * s; out.speedVar = cfg.speedVar * s; }
  return out;
}

type Rgb = { r: number; g: number; b: number };

/** the start and end colours `claimParticle` writes, from the object's main and detail colours */
export function plistParticleColors(spec: PlistParticleObject, cfg: ParticleConfig, main: Rgb, detail: Rgb):
  { start: [number, number, number, number]; end: [number, number, number, number] } {
  const s = spec.startFromDetail ? detail : main, e = spec.startFromDetail ? main : detail;
  return {
    start: [s.r, s.g, s.b, spec.startAlpha ?? cfg.startColor[3]],
    end: [e.r, e.g, e.b, 0],
  };
}
