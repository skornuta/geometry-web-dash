// How an animated monster (`AnimatedGameObject`: 918, 919, 1327, 1328, 1584,
// 2012) picks what it plays: its default animation, what an Animate trigger
// (1585, key 76) asks for, and what follows when an animation ends. The parts
// and frames are in `beasts.ts` (generated); this is the game's logic, from
// GD 2.2081 (Windows RVAs).
import { type BeastAnim, type BeastClip, type BeastPart } from "./beasts.ts";

/**
 * `AnimatedGameObject::animationForID` (win 0x4a5380): the animation an
 * Animate trigger's key 76 names, per object id. Any other index — and every
 * other id, the black sludge and GJBeast02/03 included — is "", which
 * `playAnimation` ignores.
 */
const BY_ID: Record<number, string[]> = {
  918: ["bite", "attack01", "attack01_end", "idle01"],
  1584: ["idle01", "idle02", "idle03", "attack01", "attack02", "attack02_end", "sleep", "sleep_loop", "sleep_end", "attack02_loop"],
  2012: ["idle01", "idle02", "toAttack01", "attack01", "attack02", "toAttack03", "attack03", "idle03", "fromAttack03"],
};

export function animationForID(objId: number, idx: number): string {
  return BY_ID[objId]?.[idx] ?? "";
}

/**
 * `AnimatedGameObject::animationFinished` (win 0x4a3dd0): what plays once a
 * non-looped animation ends. `r` is `rand()/32767` — the CRT's global
 * `rand()`, no level seed, so any uniform draw is as faithful.
 */
export function nextAnimation(objId: number, finished: string, r: number): string {
  switch (objId) {
    case 918: return finished === "attack01" ? "attack01_loop" : "bite";
    case 1327: return finished === "idle01" && r > 0.75 ? "idle02" : "idle01";
    case 1328: return finished === "idle01" && r > 0.9 ? "idle02" : "idle01";
    case 1584:
      if (finished === "attack02") return "attack02_loop";
      if (finished === "sleep") return "sleep_loop";
      return finished === "idle01" && r > 0.8 ? "idle02" : "idle01";
    case 2012:
      if (finished === "toAttack03") return "attack03";
      if (finished === "fromAttack03" || finished === "attack02" || finished === "toAttack01") return "attack01";
      return finished === "idle01" && r > 0.75 ? "idle02" : "idle01";
  }
  return finished;
}

/** `playAnimation` (win 0x4a5200) on an active object tweens there first: 0.05 s (0x6229ec) */
export const BEAST_TWEEN = 0.05;

export interface BeastState {
  anim: string;
  /** when frame 1 of `anim` shows */
  start: number;
  /** a trigger's tween into `anim`: the pose it leaves, frozen */
  from: { anim: string; start: number; at: number } | null;
  /** the latest Animate fire on the object's groups already played */
  seen: number;
  /** the clock at the last update — a step back is a new attempt or a checkpoint */
  lastT: number;
  /** when (wall clock, ms) it was last drawn, to notice it coming back into view */
  pass: number;
}

/**
 * The default animation from `t`. `updateObjectAnimation` (win 0x4a38a0)
 * starts it on activation at a random point 0–1 s in (`step(rand()/32767)`).
 */
export function freshBeastState(b: BeastAnim, t: number, r: number): BeastState {
  return { anim: b.anim, start: t - r, from: null, seen: -Infinity, lastT: t, pass: -1 };
}

/** an Animate trigger fired at `at` with key 76 = `idx` */
export function playBeast(objId: number, st: BeastState, idx: number, at: number) {
  const name = animationForID(objId, idx);
  if (!name) return;
  // `tweenToAnimation` (win 0x40d60): every part eases from where it is to
  // the new animation's first frame, which then runs from frame 1
  st.from = { anim: st.anim, start: st.start, at };
  st.anim = name;
  st.start = at + BEAST_TWEEN;
}

/** runs the finish chain up to `t` (the next animation starts as one ends) */
export function advanceBeast(objId: number, b: BeastAnim, st: BeastState, t: number, rand: () => number) {
  for (let guard = 0; guard < 64; guard++) {
    const c = b.clips[st.anim];
    if (!c || c.looped) return;
    const end = st.start + c.frames.length * c.delay;
    if (t < end) return;
    st.anim = nextAnimation(objId, st.anim, rand());
    st.start = end;
    st.from = null;
  }
}

/** the frame of a clip at `t` seconds in: looped wraps, otherwise holds the last */
export function clipFrame(c: BeastClip, t: number): (BeastPart | null)[] {
  const n = c.frames.length;
  const k = Math.floor(Math.max(0, t) / c.delay);
  return c.frames[c.looped ? k % n : Math.min(k, n - 1)];
}

/**
 * A part's pose at `t`: during a trigger's tween, the pose it left eased
 * linearly into the new first frame (APPROXIMATION: `tweenToFrame` win
 * 0x463d0's per-part interpolation is not decoded), keeping the old texture.
 */
export function beastPart(b: BeastAnim, st: BeastState, tag: number, t: number): BeastPart | null {
  const c = b.clips[st.anim];
  if (!c) return null;
  if (st.from && t < st.start) {
    const fc = b.clips[st.from.anim];
    const a = fc ? clipFrame(fc, st.from.at - st.from.start)[tag] : null;
    const z = c.frames[0][tag];
    if (!a || !z) return a ?? z;
    const k = Math.min(1, Math.max(0, (t - st.from.at) / BEAST_TWEEN));
    const mix = (p: number, q: number) => p + (q - p) * k;
    return { ...a, x: mix(a.x, z.x), y: mix(a.y, z.y), sx: mix(a.sx, z.sx), sy: mix(a.sy, z.sy), rot: mix(a.rot, z.rot) };
  }
  return clipFrame(c, t - st.start)[tag];
}

/** a part as the object first shows it: frame 1 of the default animation, else its first appearance */
export function restPart(b: BeastAnim, tag: number): BeastPart | null {
  const first = b.clips[b.anim]?.frames[0][tag];
  if (first) return first;
  for (const c of Object.values(b.clips)) for (const f of c.frames) if (f[tag]) return f[tag];
  return null;
}
