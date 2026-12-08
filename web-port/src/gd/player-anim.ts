// Which robot/spider animation is playing, and where it has got to.
//
// The frame data is GENERATED into `anim.ts` from the game's own
// `objectDefinitions.plist` / `*_AnimDesc.plist`. Which animation a player
// state runs is driven from `PlayerObject`, and every rule below is read from
// the Windows 2.2081 binary (addresses are RVAs into GeometryDash.exe):
//
//   updateJump (0x38b900)
//     robot starts a jump         tweenToAnimation("jump_loop", 0.1)
//     robot/spider starts falling tweenToAnimation("fall_loop", 0.1)
//   ringJump (0x398c00)           robot runAnimation("jump_start")
//                                 spider tweenToAnimation("jump", 0.06)
//   propellPlayer (pads)          robot runAnimation("jump_start")
//                                 spider runAnimation("fall_loop")
//   hitGround (+0x4b7)            robot runAnimation(<its run animation>)
//   animationFinished (0x3a3960)  "jump_start" -> robot "jump_loop"
//                                 "fall_start" -> "fall_loop"
//   updateRobotAnimationSpeed (0x3a10e0)   see `limbAnimRate`
//
// `CCAnimatedSprite::tweenToAnimation` (0x40d60) does nothing when the named
// animation is already current; otherwise it tweens every part from the pose
// on screen to the animation's first frame over the duration and only then
// (`tweenToAnimationFinished`, 0x41030) starts it playing.
//
// Nothing in 2.2081 ever *starts* "fall_start"; only its hand-over survives.
//
// This is presentation only — nothing here may feed back into `sim.ts`.
import { ROBOT_ANIM, SPIDER_ANIM, type Anim, type AnimPart } from "./anim.ts";

export type LimbMode = "robot" | "spider";

export interface AnimPlayer {
  name: string;
  /** seconds into the current animation */
  t: number;
  /** a `tweenToAnimation` in flight: `name` is already the target */
  tween?: { from: AnimPart[]; left: number; dur: number };
}

export function createAnimPlayer(): AnimPlayer {
  return { name: "idle", t: 0 };
}

function table(mode: LimbMode): Record<string, Anim> {
  return mode === "robot" ? ROBOT_ANIM : SPIDER_ANIM;
}

/** `PlayerObject::animationFinished`: what a finished one-shot hands over to */
const CONTINUES: Record<string, string> = {
  jump_start: "jump_loop",
  fall_start: "fall_loop",
};

/** the game's 0.1 s blend into a jump or fall loop (float at 0x622a10) */
export const LIMB_TWEEN = 0.1;
/** the spider's blend into its orb pose */
export const SPIDER_ORB_TWEEN = 0.06;

/**
 * `updateRobotAnimationSpeed`: how fast the limbs animate at a portal speed
 * (the 0.7 / 0.9 / 1.1 / 1.3 / 1.6 multiplier) and size. Half speed slows the
 * legs to 0.9, the faster portals quicken them to 1.15 / 1.3 / 1.5; a mini
 * player divides by 0.85, and the spider divides by a further 1.1 from 2x up.
 */
export function limbAnimRate(mode: LimbMode, speed: number, mini: boolean): number {
  const near = (v: number) => Math.abs(speed - v) < 1e-3;
  const rate = near(0.7) ? 0.9 : near(1.1) ? 1.15 : near(1.3) ? 1.3 : near(1.6) ? 1.5 : 1;
  let div = mini ? 0.85 : 1;
  if (mode === "spider" && speed >= 1.1 - 1e-3) div *= 1.1;
  return rate / div;
}

/** total run time of a non-looping animation */
function span(a: Anim): number {
  return a.delay * a.frames.length;
}

/** `runAnimation`: switch now, from the first frame */
export function runAnim(a: AnimPlayer, mode: LimbMode, name: string) {
  a.name = table(mode)[name] ? name : "idle";
  a.t = 0;
  a.tween = undefined;
}

/** `tweenToAnimation`: blend from the pose on screen, then play */
export function tweenAnim(a: AnimPlayer, mode: LimbMode, name: string, dur: number) {
  if (a.name === name || !table(mode)[name]) return;
  const from = animFrame(mode, a);
  a.name = name;
  a.t = 0;
  a.tween = from && dur > 0 ? { from, left: dur, dur } : undefined;
}

/** an orb (`ringJump`) or pad (`propellPlayer`) threw the player */
export function kickAnim(a: AnimPlayer, mode: LimbMode, by: "orb" | "pad") {
  if (mode === "robot") runAnim(a, mode, "jump_start");
  else if (by === "orb") tweenAnim(a, mode, "jump", SPIDER_ORB_TWEEN);
  else runAnim(a, mode, "fall_loop");
}

/**
 * @param rising  moving against gravity
 * @param rate    `limbAnimRate`, the animation manager's speed
 */
export function stepAnim(
  a: AnimPlayer, mode: LimbMode, onGround: boolean, rising: boolean, dt: number, rate = 1,
) {
  if (onGround) {
    // hitGround: straight back to the run, no blend
    if (a.name !== "run") runAnim(a, mode, "run");
  } else if (!rising) {
    tweenAnim(a, mode, "fall_loop", LIMB_TWEEN);
  } else if (mode === "robot" && a.name !== "jump_start") {
    // an orb or pad's jump_start plays through; a plain jump blends in
    tweenAnim(a, mode, "jump_loop", LIMB_TWEEN);
  }

  if (a.tween) {
    // the blend is a cocos action on the sprite, not the animation manager's
    // clock, so it does not take the animation speed
    a.tween.left -= dt;
    if (a.tween.left > 0) return;
    dt = -a.tween.left;
    a.tween = undefined;
  }
  a.t += dt * rate;

  const anims = table(mode);
  const cur = anims[a.name];
  if (!cur || cur.looped || cur.delay <= 0) return;
  const next = CONTINUES[a.name];
  if (next && anims[next] && a.t >= span(cur)) {
    a.t -= span(cur);
    a.name = next;
  }
}

function frameOf(anim: Anim, t: number): AnimPart[] {
  const n = anim.frames.length;
  if (anim.delay <= 0) return anim.frames[0];
  const i = Math.floor(t / anim.delay);
  // a loop wraps; a one-shot holds its last pose
  return anim.frames[anim.looped ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))];
}

/** the parts to draw this instant, or null if the animation is unknown */
export function animFrame(mode: LimbMode, a: AnimPlayer): AnimPart[] | null {
  const anim = table(mode)[a.name];
  if (!anim || !anim.frames.length) return null;
  const to = frameOf(anim, a.t);
  const tw = a.tween;
  if (!tw) return to;
  const k = 1 - Math.max(0, tw.left) / tw.dur;
  const mix = (p: number, q: number) => p + (q - p) * k;
  return to.map((q) => {
    const p = tw.from.find((f) => f.l === q.l && f.b === q.b);
    if (!p) return q;
    return { ...q, x: mix(p.x, q.x), y: mix(p.y, q.y), sx: mix(p.sx, q.sx), sy: mix(p.sy, q.sy), r: mix(p.r, q.r) };
  });
}
