// M5 — triggers: the things that change a level while it is being played.
//
// A trigger fires when the player's x reaches it (the classic rule), unless it
// is touch- or spawn-triggered. Everything a trigger can change lives in
// `TriggerRuntime`, which both the renderer and the collision world read, so a
// moved group moves for gameplay and for drawing from one source.
//
// Scope: colour, move, alpha, toggle, spawn and shake. Pulse, rotate, animate,
// follow and the count triggers are parsed and ignored — see UNIMPLEMENTED below.
import { ADV_GROUP_BASE, type Level, type LevelObject } from "./level.ts";
import { P, propInt, propFloat, propBool } from "./props.ts";
import { NO_HSV, lightBgColor, parseHSV, transformColor, type HSV } from "./color.ts";
import { easedValue } from "./easing.ts";
import type { ViewStatic } from "./camera.ts";

/** an animated colour channel */
export interface ColorState {
  r: number; g: number; b: number;
  /** 0..1 */
  opacity: number;
  blending: boolean;
  /**
   * Channel this one copies its colour from, 0 for none. The source keeps
   * animating, so a copy is resolved at draw time by `resolveColor`, never
   * baked in here.
   */
  copyChannel: number;
  /** how the copied colour is bent on the way through */
  copyHSV: HSV;
  /** take the source's opacity too, rather than keeping our own */
  copyOpacity: boolean;
}

/** the live transform of a group id */
export interface GroupState {
  dx: number; dy: number;
  /** 0..1, driven by alpha triggers */
  alpha: number;
  /** toggle triggers hide a group entirely — hidden groups also stop colliding */
  enabled: boolean;
  /**
   * Rotate triggers (1346): radians **CCW**, about `(cx, cy)` in world space.
   * Key 68 is degrees CW like key 6, so firing negates it. Everything the 22
   * levels rotate is either a circular hazard — where rotating is exactly
   * "move the centre" — or decoration, bar 12 solids in L22.
   */
  rot: number;
  cx: number; cy: number;
  /** key 70: the objects orbit the centre but keep their own facing */
  lockRot: boolean;
  /** the groups of the object the rotation turns about — see `orbitGroups` */
  pivotGroups?: readonly number[];
  /**
   * A Rotate trigger with no pivot turns each object about itself: radians
   * CCW, added to the object's own rotation and never to its position
   * (the no-pivot loop, win 0x22bf73-0x22c037).
   */
  spin: number;
  /**
   * Scale trigger (2067): the group's size factors, about `(scx, scy)` — or,
   * with no centre group, each object about itself (`scaleOwn`).
   */
  sx: number; sy: number;
  scx: number; scy: number;
  scaleOwn: boolean;
  /**
   * Relative Rotation (key 452): the axes the factors act along are turned
   * with the centre object, radians CCW (`processTransformActions`, win
   * 0x22cb9a-0x22cbb8 and the `setRotation` pair at 0x22cd15-0x22cd4b).
   * APPROXIMATION: one angle for the whole scale, the centre's at the last
   * step that scaled; the game composes each step's increment at that step's angle.
   */
  sAng?: number;
  /** Only Move (key 133): the objects are carried but keep their own size (0x22d0e4) */
  sMove?: boolean;
}

/** a point under a group scale of `(sx, sy)` about `(cx, cy)`, along axes turned `a` */
export function scalePoint(x: number, y: number, cx: number, cy: number, sx: number, sy: number, a = 0): { x: number; y: number } {
  if (!a) return { x: cx + (x - cx) * sx, y: cy + (y - cy) * sy };
  const c = Math.cos(a), s = Math.sin(a), px = x - cx, py = y - cy;
  const u = (px * c + py * s) * sx, v = (-px * s + py * c) * sy;
  return { x: cx + u * c - v * s, y: cy + u * s + v * c };
}

/**
 * What that scale does to the width and height of an object turned `rot`
 * (radians CCW): the lengths its own two axes come out at, which is how the
 * game reads the new scale back out of the matrix (0x22d0ed-0x22d16a).
 * With unturned axes this is `(sx, sy)` as before, whatever `rot`.
 */
export function scaleSize(sx: number, sy: number, a = 0, rot = 0): [number, number] {
  if (!a) return [sx, sy];
  const c = Math.cos(rot - a), s = Math.sin(rot - a);
  return [Math.hypot(c * sx, s * sy) * Math.sign(sx || 1), Math.hypot(s * sx, c * sy) * Math.sign(sy || 1)];
}

export interface Trigger {
  id: number;
  /** index into the sorted trigger list — identity for the touched set */
  index: number;
  x: number;
  y: number;
  /** key 11: fires when the player touches it, not when it is passed */
  touch: boolean;
  /** key 87: a touch trigger may fire again on a later touch */
  multi: boolean;
  /** the spawn remap this copy was fired under (Event triggers only) */
  inRemap?: ReadonlyMap<number, number>;
  /** the group-derived fields above, worked out again for other props (a spawn remap's copy) */
  rederive?: (props: Map<number, string>) => Partial<Trigger>;
  /** key 284 (`[0x6dc]`): both players share one touch instead of one each */
  singleTouch?: boolean;
  /** half-width / half-height of the trigger's object rect (30x30 x scale) */
  hw: number;
  hh: number;
  props: Map<number, string>;
  /** only fires from a spawn trigger, never by being passed */
  spawnTriggered: boolean;
  /**
   * Key 170, the trigger's channel (`m_channelValue`). Position triggers fire
   * only while their channel is the active one — see `updateTriggers`.
   */
  channel: number;
  /** key 115, ORD (`[0x6fc]`): the first key the x list is sorted by */
  ord: number;
  /** groups this trigger belongs to, so a spawn trigger can find it */
  groups: number[];
  /**
   * A rotate trigger's centre of rotation, resolved at build time from the
   * group named by key 71. Static level data, so it never needs recomputing.
   */
  centre?: { x: number; y: number; groups?: readonly number[]; rot?: number; rel?: readonly number[] };
  /**
   * A move trigger in "target pos" mode (key 100). `moveTo` is the members of
   * the group named by key 71 — where the move lands — and `moveFrom` the
   * members of key 395's group, the point that is put there. The *members*
   * rather than a baked centre, because a marker usually also belongs to the
   * group being moved, so its position when the trigger fires is its own
   * position plus every one of its groups' offsets.
   */
  moveTo?: GroupPoint[];
  moveFrom?: GroupPoint[];
  /** each group's one object for that mode: its parent, or its only member (win 0x224520) */
  moveToLead?: GroupPoint;
  moveFromLead?: GroupPoint;
  /**
   * A Rotate trigger in aim (key 100) or follow (key 394) mode: each group's
   * lead object and members, picked from when it fires. `pivot` is key 71's
   * group, or the turned group without one; `target` key 401's; `bounds`
   * keys 516-519.
   */
  aimSrc?: { pivot: [GroupPoint | undefined, GroupPoint[] | undefined]; obj: [GroupPoint | undefined, GroupPoint[] | undefined];
    target: [GroupPoint | undefined, GroupPoint[] | undefined]; bounds: [GroupPoint | undefined, GroupPoint[] | undefined][] };
  /**
   * A Follow trigger's (1347) leader: the followed group's parent object (key
   * 274), or its only object. `processFollowActions` (win 0x230580) follows
   * nothing when the group has several objects and no parent.
   */
  followLeader?: GroupPoint;
  /** an Advanced Follow trigger's (3016) followers: each one's own hidden group, placed point and key-6 rotation */
  /**
   * `rest`: the inputs and state of this member's last step that changed
   * nothing, so the same step need not be worked again (`stepAdvFollow`).
   */
  adv?: { g: number; pt: GroupPoint; rot: number; rest?: Float64Array; resting?: boolean }[];
  /** the main object of an Advanced Follow trigger's direction reference group (key 565) */
  advRefs?: Map<number, GroupPoint>;
  /** an SFX / Song trigger's proximity sources, group 51's objects */
  proxSrc?: GroupPoint[];
  /** a Follow Player Y trigger's (1814) target members: the first is where the group is measured from */
  followYOf?: GroupPoint[];
  /** an Animate Keyframe trigger's (3033) animations, resolved at build time */
  keyframeAnims?: KeyframeAnim[];
}

/**
 * One keyframe animation: the Keyframe objects (3032) sharing a keyframe group
 * (key 373) in index order (374). `GJBaseGameLayer::playKeyframeAnimation`
 * (win 0x217bc0) plays every keyframe group found in the trigger's animation
 * group (key 76) on the trigger's target (51) — or, when that is 0, on the
 * keyframe object's own key 51.
 */
export interface KeyframeAnim {
  target: number;
  /** pose per keyframe: position, accumulated rotation (degrees CW) and scale */
  x: number[]; y: number[]; rot: number[]; sx: number[]; sy: number[];
  /** `D[i]`: seconds from keyframe `i` to the next, after the time mode has shared them out */
  D: number[];
  /** `T[i]`: when keyframe `i` is reached (seconds, before the time modifier) */
  T: number[];
  ease: number[]; rate: number[];
  /**
   * `run[i]` > 0: keyframe `i` is eased and is followed by reference-only
   * keyframes; its easing is spread over the whole stretch to the next real
   * keyframe, this many seconds (`createKeyframeCommand`, win 0x25d6ae-0x25d6b9).
   */
  run: number[];
  /** the segment from keyframe `i` eases by itself: eased, not reference-only, not heading a run */
  own: boolean[];
  /** the curved stretches: keyframes `from`..`to` on natural cubic splines of x and y over their own time */
  splines: { from: number; to: number; T: number[]; mx: number[]; my: number[] }[];
  /**
   * `spawn[i]`: the group keyframe `i` spawns as the target arrives at it —
   * its key 71, after its key 557 seconds; with Prox (377) already at 95 % of
   * the way there (`createKeyframeCommand` win 0x25d3d3-0x25d3ee,
   * `prepareMoveActions` 0x25ff13-0x25ff65). Absent when no keyframe spawns.
   */
  spawn?: ({ group: number; delay: number; prox: boolean } | undefined)[];
}

/**
 * The natural cubic spline's second derivatives — `KeyframeObject::setupSpline`
 * (win 0x2c0e00) builds two `tk::spline`s (type 30 = cspline, both ends
 * "second derivative = 0") of x and y over the cumulative keyframe time, and
 * only when there are three keyframes or more.
 */
function naturalSpline(T: number[], v: number[]): number[] {
  const n = T.length, m = new Array<number>(n).fill(0);
  if (n < 3) return m;
  const c = new Array<number>(n).fill(0), d = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const h0 = T[i] - T[i - 1], h1 = T[i + 1] - T[i];
    const a = h0 / 6, b = (h0 + h1) / 3, cc = h1 / 6;
    const r = (v[i + 1] - v[i]) / h1 - (v[i] - v[i - 1]) / h0;
    const den = b - a * c[i - 1];
    c[i] = cc / den;
    d[i] = (r - a * d[i - 1]) / den;
  }
  for (let i = n - 2; i >= 1; i--) m[i] = d[i] - c[i] * m[i + 1];
  return m;
}

/** the spline's value at `t` in its segment `i`; `v` may be a longer array the spline starts `off` into */
function splineAt(T: number[], v: number[], m: number[], i: number, t: number, off = 0): number {
  const h = T[i + 1] - T[i], a = (T[i + 1] - t) / h, b = (t - T[i]) / h;
  return a * v[off + i] + b * v[off + i + 1] + ((a * a * a - a) * m[i] + (b * b * b - b) * m[i + 1]) * h * h / 6;
}

/** the segment a keyframe animation is in `time` seconds in (it starts at keyframe `i`), and how far through, eased */
export function keyframeSegment(k: KeyframeAnim, time: number): { i: number; e: number } {
  const last = k.D.length;
  let t = time, i = 0;
  for (; ; i++) {
    if (k.run[i] > 0 && k.run[i] > t) t = k.run[i] * easedValue(t / k.run[i], k.ease[i], k.rate[i]);
    if (k.D[i] > t || i === last - 1) break;
    t -= k.D[i];
  }
  let e = t / k.D[i];
  if (k.own[i]) e = easedValue(e, k.ease[i], k.rate[i]);
  return { i, e };
}

/**
 * Where a keyframe animation has its target `time` seconds in (relative to
 * keyframe 0) — the keyframe part of `GJEffectManager::prepareMoveActions`
 * (win 0x25fc80-0x26003c).
 *
 * The clock is first walked along the keyframes; at one that heads a run its
 * time is eased over the whole run (0x25fcf0-0x25fd30). The segment it lands
 * in then gives the progress, eased by that keyframe alone only when it is an
 * ordinary one (0x25fedb-0x25ff0f). Rotation and scale go straight from one
 * keyframe to the next; the position does too, except inside a curved
 * stretch, where it is the spline at that stretch's own time (0x25fdc3-0x25fe9d).
 */
export function keyframePose(k: KeyframeAnim, time: number): { x: number; y: number; rot: number; sx: number; sy: number } {
  const last = k.D.length;
  if (time >= k.T[last]) return { x: k.x[last] - k.x[0], y: k.y[last] - k.y[0], rot: k.rot[last], sx: k.sx[last] / k.sx[0], sy: k.sy[last] / k.sy[0] };
  const { i, e } = keyframeSegment(k, time);
  const lerp = (v: number[]) => v[i] + (v[i + 1] - v[i]) * e;
  let x = lerp(k.x), y = lerp(k.y);
  const sp = k.splines.find((q) => q.from <= i && i < q.to);
  if (sp) {
    const tt = sp.T[i - sp.from] + k.D[i] * e, n = sp.T.length;
    let j = 0;
    while (j < n - 2 && tt >= sp.T[j + 1]) j++;
    x = splineAt(sp.T, k.x, sp.mx, j, tt, sp.from);
    y = splineAt(sp.T, k.y, sp.my, j, tt, sp.from);
  }
  return { x: x - k.x[0], y: y - k.y[0], rot: lerp(k.rot), sx: lerp(k.sx) / k.sx[0], sy: lerp(k.sy) / k.sy[0] };
}

const keyframeCache = new WeakMap<Level, Map<number, LevelObject[]>>();
/** a level's Keyframe objects (3032) by keyframe group (373), in index (374) order */
function keyframesByGroup(level: Level): Map<number, LevelObject[]> {
  let m = keyframeCache.get(level);
  if (m) return m;
  keyframeCache.set(level, m = new Map());
  for (const o of level.objects) {
    if (o.id !== 3032) continue;
    const g = propInt(o.props, 373, 0);
    if (!m.has(g)) m.set(g, []);
    m.get(g)!.push(o);
  }
  for (const l of m.values()) l.sort((a, b) => propInt(a.props, 374, 0) - propInt(b.props, 374, 0));
  return m;
}

function buildKeyframeAnims(level: Level, t: LevelObject): KeyframeAnim[] {
  const animGroup = propInt(t.props, 76, 0);
  const byGroup = keyframesByGroup(level);
  const out: KeyframeAnim[] = [];
  const seen = new Set<number>();
  for (const o of groupIndex(level).get(animGroup) ?? []) {
    if (o.id !== 3032) continue;
    const kg = propInt(o.props, 373, 0);
    if (seen.has(kg)) continue;
    seen.add(kg);
    const kfs = [...byGroup.get(kg)!];
    /** the keyframes as placed; a closed loop appends the first again */
    const m = kfs.length;
    // close loop (376) is read on the last keyframe: the path then returns to
    // the first (`createKeyframeCommand`, win 0x25d260, 0x25d43c-0x25d44e)
    if (m > 1 && propBool(kfs[m - 1].props, 376)) kfs.push(kfs[0]);
    if (kfs.length < 2) continue;
    const target = propInt(t.props, P.TARGET_GROUP_ID, 0) || propInt(o.props, P.TARGET_GROUP_ID, 0);
    if (!(target > 0)) continue;
    const n = kfs.length;
    const a: KeyframeAnim = { target, x: [], y: [], rot: [], sx: [], sy: [], D: [], T: [0], ease: [], rate: [], run: [], own: [], splines: [] };
    let acc = 0;
    kfs.forEach((k, i) => {
      const scale = propFloat(k.props, P.SCALE, 1);
      a.x.push(k.x); a.y.push(k.y);
      a.sx.push((k.props.has(128) ? propFloat(k.props, 128, 1) : scale) || 1);
      a.sy.push((k.props.has(129) ? propFloat(k.props, 129, 1) : scale) || 1);
      if (i > 0) {
        // The turn into this keyframe (0x25d1e0-0x25d3cb): the difference of
        // the two key-6 rotations taken the short way round, then forced
        // clockwise (this keyframe's 536 = 1) or anticlockwise (2), plus its
        // 537 whole turns — a negative count turns them the other way.
        let d = propFloat(k.props, P.ROTATION, 0) - propFloat(kfs[i - 1].props, P.ROTATION, 0);
        const dir = propInt(k.props, 536, 0);
        if (d > 180) d -= 360;
        else {
          if (d > 0 && dir === 2) d -= 360;
          else if (d < -180) d += 360;
          else if (d < 0 && dir === 1) d += 360;
        }
        acc += d + 360 * propInt(k.props, 537, 0);
      }
      a.rot.push(acc);
      a.ease.push(propInt(k.props, P.EASING, 0)); a.rate.push(propFloat(k.props, P.EASING_RATE, 0));
      a.D.push(propFloat(k.props, P.DURATION, 0));
      a.run.push(0);
    });
    a.D.length = n - 1;
    // Reference Only (375) holds from the second keyframe to the last but one
    // — or to the last, when that closes the loop (0x25d2a1-0x25d2f9)
    const ref = kfs.map((k, i) => propBool(k.props, 375) && i > 0 && i < m && (i < m - 1 || propBool(k.props, 376)));
    // A real keyframe followed by reference-only ones heads a run that ends at
    // the next real keyframe (0x25d4d0-0x25d76d). Its time mode (379) shares
    // its own duration out over the run's segments — 1: evenly, 2: by the
    // distance between the keyframes — and its easing covers the whole run.
    for (let h = 0; h < n - 1;) {
      let end = h + 1;
      while (end < n && ref[end]) end++;
      if (end === h + 1 || end >= n) { h = end; continue; }
      const segs = end - h, own = a.D[h], mode = propInt(kfs[h].props, 379, 0);
      let total = own;
      if (mode === 1) for (let j = h; j < end; j++) a.D[j] = own / segs;
      else if (mode === 2) {
        const dist: number[] = [];
        // (`ccpDistance` is a float)
        for (let j = h; j < end; j++) dist.push(Math.fround(Math.hypot(a.x[j + 1] - a.x[j], a.y[j + 1] - a.y[j])));
        const sum = dist.reduce((p, c) => p + c, 0);
        for (let j = h; j < end; j++) a.D[j] = sum === 0 ? own / segs : dist[j - h] / sum * own;
      } else for (let j = h + 1; j < end; j++) total += a.D[j];
      if (a.ease[h] > 0) a.run[h] = total;
      h = end;
    }
    // (a segment with no time at all would divide by zero: `setupSpline`'s floor, 1e-5)
    for (let i = 0; i < n - 1; i++) {
      a.D[i] = Math.max(1e-5, a.D[i]);
      a.T.push(a.T[i] + a.D[i]);
      a.own.push(a.ease[i] > 0 && !ref[i] && !(a.run[i] > 0));
    }
    // Curve (378): a keyframe that sits on the one before it straightens that
    // one (0x25d294-0x25d2be); then each unbroken stretch of two or more
    // curved keyframes, with the keyframe after it, is one spline
    // (0x25d860-0x25d95c, `setupSpline`).
    const curve = kfs.map((k) => propBool(k.props, 378));
    for (let i = 1; i < n; i++) if (a.x[i] === a.x[i - 1] && a.y[i] === a.y[i - 1]) curve[i - 1] = false;
    for (let i = 0; i < n;) {
      let j = i;
      while (j < n - 1 && curve[j]) j++;
      if (j - i >= 2) {
        const T = [0];
        for (let q = i; q < j; q++) T.push(T[T.length - 1] + a.D[q]);
        a.splines.push({ from: i, to: j, T, mx: naturalSpline(T, a.x.slice(i, j + 1)), my: naturalSpline(T, a.y.slice(i, j + 1)) });
      }
      i = Math.max(j, i + 1);
    }
    const spawn = kfs.map((k, i) => {
      const group = i > 0 ? propInt(k.props, 71, 0) : 0;
      return group > 0 ? { group, delay: propFloat(k.props, 557, 0), prox: propBool(k.props, 377) } : undefined;
    });
    if (spawn.some(Boolean)) a.spawn = spawn;
    out.push(a);
  }
  return out;
}

/**
 * An Area Move / Rotate / Scale / Fade effect in force (3006..3009), as
 * `EnterEffectInstance::loadValuesFromObject` (win 0x1387a0) copies it out of
 * the trigger. The `*Var` values are each scaled by a per-object random number
 * in −1..1 (the layer's table at +0x10cc, 2000 entries filled at init).
 */
export interface AreaFx {
  kind: "move" | "rotate" | "scale" | "fade";
  /** the trigger's index — firing it again replaces its effect */
  src: number;
  target: number;
  /** centre: a group id, 0 (the origin), −1/−2 a player, −3..−11 a screen point */
  center: number;
  effectId: number;
  /** the groups of the trigger that started it — how an Edit Area trigger without "use effect ID" finds it */
  srcGroups: number[];
  /** the trigger's control id (key 534) */
  ctl?: number;
  length: number; lengthVar: number;
  offset: number; offsetVar: number; offsetY: number; offsetYVar: number;
  modFront: number; modBack: number; deadzone: number;
  /** key 262: 0 radial, 1 horizontal, 2 vertical */
  dir: number;
  inbound: boolean;
  easeIn: number; rateIn: number; easeOutOn: boolean; easeOut: number; rateOut: number;
  xy: boolean;
  moveDist: number; moveDistVar: number; moveAngle: number; moveAngleVar: number;
  moveX: number; moveXVar: number; moveY: number; moveYVar: number;
  relative: boolean; relativeFade: number;
  scaleX: number; scaleXVar: number; scaleY: number; scaleYVar: number;
  rot: number; rotVar: number;
  toOpacity: number; fromOpacity: number;
}

/**
 * A Song trigger's request (`SongTriggerGameObject`): keys 392 the song id,
 * 432 the channel, 406 volume, 404 speed in semitones, 408 / 410 the start and
 * end in milliseconds, 409 / 411 the fades, 413 loop. Key 399 only prepares
 * the song for a later trigger; key 400 (`m_loadPrep`, +0x7ea) instead starts
 * the request prepared on its channel, whatever its own song id
 * (`activateSongTrigger` win 0x241663 looks it up by the channel).
 */
export interface SongRequest {
  song: number; channel: number; volume: number; speed: number;
  start: number; end: number; fadeIn: number; fadeOut: number; loop: boolean; prep: boolean;
  /** key 400: start the request prepared on `channel` */
  loadPrep?: boolean;
  /** an SFX trigger's pitch (key 405), in semitones: higher or lower, the same length */
  pitch?: number;
  /** the trigger whose proximity volume (group 51 > 0) scales this sound — see `proximityVolume` */
  prox?: Trigger;
  /** an Edit Song trigger (3605) instead: stop the channel, or ease its volume / speed over `dur` seconds */
  edit?: { stop: boolean; volume?: number; speed?: number; dur: number };
  /**
   * an SFX (3602) or Edit SFX (3603) trigger instead of a song: `song` is then
   * the sound's id. A sound is known by the groups of the trigger that played
   * it, its SFX group (key 455) and its unique id (key 416); an edit names
   * its targets the same way (keys 457, 455, 416).
   */
  sfx?: { groups: number[]; sfxGroup: number; uniqueId: number; unique: boolean; byGroup: number; key?: number; override?: boolean; minInterval?: number };
}

/** one running Advanced Follow action: the trigger and what it chases (-1 player 1, -2 player 2, -3 none) */
export interface AdvFollow {
  t: Trigger; target: number; lead?: GroupPoint; init: boolean; hist: { x: number; y: number }[];
  /**
   * The state objects each member's step looks up, kept from one step to the
   * next (`stepAdvFollow`): good only for the tables and the table generation
   * it was filled from.
   */
  cache?: {
    groups: Map<number, GroupState>; gen: number; phys: Map<number, AdvPhys>;
    gs: (GroupState | undefined)[]; pts: (GroupState[] | undefined)[]; ph: (AdvPhys | undefined)[];
  };
}
/** `GameObjectPhysics`: velocity, heading, the angle it turns toward, the eased steer force, last / exclusive step */
export interface AdvPhys { vx: number; vy: number; dx: number; dy: number; ang: number; steer: number; last: number; excl: number; rot: number; /** set once the entry is erased from the table */ dead?: boolean }

/** the game's per-object random table, stood in for by a hash of the object's index: −1..1 */
export function areaRandom(obj: number, salt: number): number {
  let h = Math.imul(obj + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

/**
 * `GJBaseGameLayer::getAreaObjectValue` (win 0x228070): 0 at the centre, 1 at
 * `length` and beyond. Horizontal / vertical effects measure along one axis and
 * scale by `modFront` behind the centre, `modBack` ahead of it (a negative
 * result clamps to 0, the full effect); radial ones use the distance. `show`
 * is which side of the centre the object is on, picking the ease in or out.
 */
export function areaValue(a: AreaFx, ox: number, oy: number, cx: number, cy: number, obj: number): { v: number; show: boolean } {
  let d: number, show: boolean;
  if (a.dir === 1 || a.dir === 2) {
    const o = a.dir === 1 ? ox : oy, c = a.dir === 1 ? cx : cy;
    d = o - c + (a.offsetVar ? a.offsetVar * areaRandom(obj, 1) : 0);
    d *= d < 0 ? a.modFront : a.modBack;
    show = o >= c;
  } else {
    d = Math.hypot(ox - (cx + (a.offsetVar ? a.offsetVar * areaRandom(obj, 1) : 0)),
      oy - (cy + (a.offsetYVar ? a.offsetYVar * areaRandom(obj, 2) : 0)));
    show = oy >= cx; // sic: the radial case compares the object's y with the centre's x
  }
  const len = Math.trunc(a.length + (a.lengthVar ? a.lengthVar * areaRandom(obj, 0) : 0));
  // win 0x227b60: distance / length, rescaled past the deadzone, clamped to 0..1
  let v = len !== 0 ? d / len : (d > 0 ? 1 : 0);
  if (a.deadzone !== 0) v = (v - a.deadzone) / (1 - a.deadzone);
  v = v > 1 ? 1 : v > 0 ? v : 0;
  return { v: a.inbound ? 1 - v : v, show };
}

/** `getEasedAreaValue` (win 0x228260): the in easing, or — when enabled — the out easing on the far side */
export function areaEased(a: AreaFx, v: number, show: boolean): number {
  return a.easeOutOn && !show ? easedValue(v, a.easeOut, a.rateOut) : easedValue(v, a.easeIn, a.rateIn);
}

/**
 * An area effect's centre (`processAreaEffects`, win 0x2283e0): the centre
 * group's object, a player, or a point of the screen (−3 centre, −4 bottom
 * left, −5 left, −6 top left, −7 bottom, −8 top, −9 bottom right, −10 right,
 * −11 top right), moved by the offset — which a directional effect applies
 * along both axes alike.
 */
export function areaCentre(
  a: AreaFx, level: Level, rt: TriggerRuntime, playerX: number, playerY: number,
  left: number, bottom: number, viewW: number, viewH: number,
): { x: number; y: number } {
  let x = 0, y = 0;
  if (a.center > 0) { const c = groupAnchor(level, rt, a.center); if (c) { x = c.x; y = c.y; } }
  else if (a.center === -1 || a.center === -2) { x = playerX; y = playerY; }
  else if (a.center < 0) {
    const i = a.center + 11; // 0..8
    const fx = i <= 2 ? 1 : i <= 4 || i === 8 ? 0.5 : 0;
    const fy = i === 0 || i === 3 || i === 5 ? 1 : i === 1 || i === 6 || i === 8 ? 0.5 : 0;
    x = left + viewW * fx; y = bottom + viewH * fy;
  }
  return { x: x + a.offset, y: y + (a.dir !== 0 ? a.offset : a.offsetY) };
}

/**
 * The values an Edit Area trigger (3011–3015) can retarget, by level key, in
 * the order `EnterEffectInstance::loadTransitions` (win 0x138940) goes
 * through them. Area tint (265) and its HSV are left out: the port keeps
 * area tints apart from these effects.
 */
const AREA_EDIT_KEYS = [
  [222, "length"], [223, "lengthVar"], [220, "offset"], [221, "offsetVar"], [263, "modFront"], [264, "modBack"],
  [282, "deadzone"], [218, "moveDist"], [219, "moveDistVar"], [231, "moveAngle"], [232, "moveAngleVar"],
  [237, "moveX"], [238, "moveXVar"], [239, "moveY"], [240, "moveYVar"],
  [233, "scaleX"], [234, "scaleXVar"], [235, "scaleY"], [236, "scaleYVar"], [270, "rot"], [271, "rotVar"],
  [275, "toOpacity"], [286, "fromOpacity"], [252, "offsetY"], [253, "offsetYVar"], [288, "relativeFade"],
] as const;
type AreaEditField = (typeof AREA_EDIT_KEYS)[number][1];

function parseAreaFx(t: Trigger, kind: AreaFx["kind"]): AreaFx | null {
  const p = t.props;
  const target = propInt(p, P.TARGET_GROUP_ID, 0);
  if (!(target > 0)) return null;
  const special = propInt(p, 538, 0);
  // key 283, two directions: `processAreaEffects` +0x727 makes the front modifier negative
  const front = propFloat(p, 263, 1);
  const angleVar = propFloat(p, 232, 0);
  return {
    kind, src: t.index, target, center: special < 0 ? special : Math.max(0, propInt(p, P.SECONDARY_GROUP_ID, 0)),
    effectId: propInt(p, 225, 0), srcGroups: t.groups, ctl: propInt(p, 534, 0) || undefined,
    length: propFloat(p, 222, 0), lengthVar: propFloat(p, 223, 0),
    offset: propFloat(p, 220, 0), offsetVar: propFloat(p, 221, 0),
    offsetY: propFloat(p, 252, 0), offsetYVar: propFloat(p, 253, 0),
    modFront: propBool(p, 283) ? -Math.abs(front) : front, modBack: propFloat(p, 264, 1),
    deadzone: propFloat(p, 282, 0), dir: propInt(p, 262, 0), inbound: propBool(p, 276),
    easeIn: propInt(p, 242, 0), rateIn: propFloat(p, 243, 2),
    easeOutOn: propBool(p, 261), easeOut: propInt(p, 248, 0), rateOut: propFloat(p, 249, 2),
    xy: propBool(p, 241),
    moveDist: propFloat(p, 218, 0), moveDistVar: propFloat(p, 219, 0),
    moveAngle: propFloat(p, 231, 0), moveAngleVar: angleVar,
    moveX: propFloat(p, 237, 0), moveXVar: propFloat(p, 238, 0),
    moveY: propFloat(p, 239, 0), moveYVar: propFloat(p, 240, 0),
    relative: propBool(p, 287), relativeFade: Math.max(0, propFloat(p, 288, 0)),
    scaleX: propFloat(p, 233, 0), scaleXVar: propFloat(p, 234, 0),
    scaleY: propFloat(p, 235, 0), scaleYVar: propFloat(p, 236, 0),
    rot: propFloat(p, 270, 0), rotVar: propFloat(p, 271, 0),
    toOpacity: propFloat(p, 275, 0), fromOpacity: propFloat(p, 286, 0),
  };
}

/** one object's static position and the groups whose offsets move it */
export interface GroupPoint {
  x: number; y: number; groups: number[];
  /** key 6, degrees clockwise, where the object's own facing matters (rotate aim / follow) */
  rot?: number;
}

/**
 * What a Rotate trigger in aim (key 100) or follow (key 394) mode turns by:
 * the objects `aimAngle` reads. `target` undefined is the player.
 */
interface AimRefs {
  pivot: GroupPoint; obj: GroupPoint; target?: GroupPoint;
  /** keys 516-519: objects whose x / y bound the aimed-at point (min x, min y, max x, max y) */
  bounds: (GroupPoint | undefined)[];
  aim: boolean; offset: number;
}

/** key 30 easing type and key 85 rate, carried by every tween */
interface Eased {
  ease: number;
  rate: number;
  /**
   * Groups of the trigger that started this action, so a stop trigger (1616)
   * can end it — `controlTriggersInGroup` addresses actions by their
   * *trigger's* group, not by the group being moved.
   */
  src?: number[];
  /** the starting trigger's control id (key 534), which a Stop trigger with key 535 addresses */
  ctl?: number;
  /** held by a Stop trigger's pause command (key 580 = 1) until its resume (2) */
  paused?: boolean;
  /** has had its first step skipped — see `updateTriggers` */
  started?: boolean;
}

type Tween = Eased & (
  | { kind: "color"; ch: number; from: ColorState; to: ColorState; t: number; dur: number }
  | {
    kind: "move"; group: number;
    fromX: number; fromY: number; toX: number; toY: number; t: number; dur: number;
    /**
     * Keys 58 / 59 — while the move runs, the group additionally tracks the
     * player's displacement since it fired. Every one of the 16 in the 22
     * levels has dx = dy = 0, so they are pure "carry the player" moves;
     * `atX`/`atY` are where the player was when it started.
     */
    lockX: boolean; lockY: boolean; atX: number; atY: number;
    /**
     * Keys 141 / 142 — the axis follows the camera's movement instead
     * (`prepareMoveActions` win 0x25f64b-0x25f710: the player lock is tested
     * first, so an axis locked to both follows the player). Fed by
     * `moveWithCamera`.
     */
    camX: boolean; camY: boolean;
    /** keys 143 / 144: the share of the player's movement the lock passes on (a 0 key is 1.0) */
    modX: number; modY: number;
    /** eased progress and player position at the last step, so each move can
     * contribute its own *increment* and several can run on one group at once */
    kPrev: number; lastX: number; lastY: number;
  }
  | { kind: "alpha"; group: number; from: number; to: number; t: number; dur: number }
  /** Follow (1347): `group` takes `modX`/`modY` of whatever `follow` moves by while it runs */
  | { kind: "follow"; group: number; leader: GroupPoint; modX: number; modY: number; lastDx: number; lastDy: number; t: number; dur: number }
  /**
   * Follow Player Y (1814), `GJBaseGameLayer::processPlayerFollowActions`
   * (win 0x22ded0): each step the target closes `min(1, 60·dt·speed)` of its
   * gap to the player's y (+ `offset`), by at most `60·dt·maxSpeed` when that
   * is set. With a delay it aims at where the player was (`hist`).
   */
  | {
    kind: "followY"; group: number; anchor: GroupPoint; speed: number; delay: number; offset: number;
    maxSpeed: number; t: number; dur: number;
  }
  /** Animate Keyframe (3033): `group` follows `anim`'s path; `last*` is the pose already applied */
  | {
    kind: "keyframe"; group: number; anim: KeyframeAnim; t: number; dur: number;
    timeMod: number; modX: number; modY: number; modRot: number; modSX: number; modSY: number;
    /** the parent's main object (key 71); without one each object turns and scales in place */
    centre?: { x: number; y: number };
    lastX: number; lastY: number; lastRot: number; lastSX: number; lastSY: number;
    /** how many keyframes' spawns have been dealt with (keyframe 1 is the first that can spawn) */
    fired?: number;
  }
  | {
    kind: "rotate"; group: number; delta: number; t: number; dur: number;
    lockRot: boolean; kPrev: number;
    /** the pivot object; without one the objects turn in place */
    centre?: { x: number; y: number; groups?: readonly number[]; rel?: readonly number[] };
  }
  /**
   * A Move trigger with Dynamic (key 397) in target or direction mode
   * (`processDynamicObjectActions` type 0, win 0x22e280): the gap is read
   * again every step. `to` undefined is the player; `last` is the eased time
   * already paid out.
   */
  | {
    kind: "dynMove"; group: number; from: GroupPoint; to?: GroupPoint;
    direction: boolean; distance: number; last: number; t: number; dur: number;
  }
  /** a Rotate trigger with Dynamic in aim or follow mode (type 1): each step turns by the wanted angle over `easing` */
  | {
    kind: "dynRotate"; group: number; refs: AimRefs; easing: number;
    centre?: { x: number; y: number; groups?: readonly number[]; rel?: readonly number[] }; lockRot: boolean; t: number; dur: number;
  }
  | {
    kind: "scale"; group: number; fx: number; fy: number; t: number; dur: number;
    kPrev: number;
    /** the centre object; without one each object scales in place */
    centre?: { x: number; y: number; groups?: readonly number[]; rot?: number; rel?: readonly number[] };
    /** Relative Rotation (key 452) */
    relRot: boolean;
  }
  | { kind: "zoom"; group: number; from: number; to: number; t: number; dur: number }
  | { kind: "camOffX" | "camOffY" | "camRot" | "mgOff"; group: number; from: number; to: number; t: number; dur: number }
  /** an Edit Area trigger easing one value of the running area effect started by trigger `fxSrc` */
  | { kind: "areaEdit"; fxSrc: number; field: AreaEditField; group: number; from: number; to: number; t: number; dur: number }
  | { kind: "shader"; field: ShaderField; group: number; from: number; to: number; t: number; dur: number }
);

/** the eased values behind `ShaderLayer`'s colour pass (see `ShaderState`) */
export type ShaderField = "gray" | "sepia" | "invert" | "invR" | "invG" | "invB" | "hue"
  | "cr" | "cg" | "cb" | "br" | "bg" | "bb"
  | "lensSize" | "lensFade" | "lensStrength" | "lensOffX" | "lensOffY"
  | "chromX" | "chromY"
  | "cgRGB" | "cgStrength" | "cgHeight" | "cgLine" | "cgSeg" | "cgSpeed"
  | "rbSize" | "rbFade" | "bulge" | "bulgeRadius"
  | "slSpeed" | "slThick" | "slStrength" | "slWave" | "slFadeIn" | "slFadeOut" | "slCenter" | "slOffset" | "slMax"
  | "swSpeed" | "swThick" | "swStrength" | "swWave" | "swFadeIn" | "swFadeOut" | "swInner" | "swOuter" | "swMax"
  | "swTimeOff" | "swOffX" | "swOffY"
  | "glStrength" | "pxX" | "pxY" | "splitCols" | "splitRows"
  | "mbX" | "mbY" | "mbFade" | "mbIntensity"
  | "piX" | "piY" | "piOffX" | "piOffY" | "piRadius" | "piModX" | "piModY";

/**
 * `ShaderLayer`'s colour-pass state (the screen shaders 2919–2923), as the
 * `trigger*` methods (m1 0x351484..0x351838) keep it: each value eases to its
 * target over the trigger's fade time. The GLSL that consumes it is the
 * game's own (embedded in the binary, see renderer.ts `POST_FRAG`).
 */
export interface ShaderState {
  gray: number; grayLum: boolean; grayTint: number;
  sepia: number;
  invert: number; invR: number; invG: number; invB: number; invClamp: boolean;
  hue: number;
  cr: number; cg: number; cb: number; br: number; bg: number; bb: number;
  /**
   * Lens circle (2913, `triggerLensCircle` m1 0x3507f8): a circle of radius
   * `lensSize` (fraction of the screen width) about the target, outside
   * which the view fades over `lensFade` to the tint channel's colour by
   * `lensStrength`. Target −1 is player 1 (key 138), else group key 51.
   */
  lensSize: number; lensFade: number; lensStrength: number; lensOffX: number; lensOffY: number;
  lensTarget: number; lensTint: number;
  /** chromatic (2910, `triggerChromaticX/Y`): red/blue offset in design points */
  chromX: number; chromY: number;
  /**
   * Chromatic glitch (2911, `triggerChromaticGlitch` m1 0x34fda4): its six
   * tweened fields — RGB split (key 180), strength (176), noise height (179),
   * line width (191), 1 / max(key 189, 0.1), clock speed (175) — and the
   * clock itself, advanced at `cgSpeed` a second.
   */
  cgOn: boolean; cgRGB: number; cgStrength: number; cgHeight: number; cgLine: number; cgSeg: number;
  cgSpeed: number; cgTime: number;
  /**
   * Radial blur (2914, `triggerRadialBlur` m1 0x350a98): size (key 179, field
   * 0x10 at +0x33c), fade (key 181, field 0x30 at +0x340), only-empty
   * (+0x76a).
   */
  rbSize: number; rbFade: number; rbEmpty: boolean;
  /** bulge (2916, `triggerBulge` m1 0x351120): strength key 176 (field 0x15), radius key 180 (0x18) */
  bulge: number; bulgeRadius: number;
  /**
   * Shock line (2907, `triggerShockLine` m1 0x34f1c8; keys from
   * `ShaderGameObject::customObjectSetup` m1 0x16018c): speed 175, thickness
   * 180, strength 176, wave width 179, fade in/out 181/182, centre offset 177,
   * screen offset 290, max size 183; flags invert 184, flip 185, rotate (y
   * axis) 186, dual 187. `slT` is its clock, run at `slSpeed` a second.
   */
  slT: number; slSpeed: number; slThick: number; slStrength: number; slWave: number;
  slFadeIn: number; slFadeOut: number; slCenter: number; slOffset: number; slMax: number;
  slAxis: boolean; slFlip: boolean; slDual: boolean; slInvert: boolean;
  /**
   * Shock wave (2905, `triggerShockWave` m1 0x34e520, case 0x10fb08): speed
   * 175, thickness 180, strength 176, wave width 179, fade in/out 181/182,
   * inner (+0x75c) and outer 191 sizes, max size (+0x760), time offset 177,
   * screen offsets 290/291; invert 184; the centre is group key 51's object
   * when key 188 is set. `swT` is its clock.
   */
  swT: number; swSpeed: number; swThick: number; swStrength: number; swWave: number;
  swFadeIn: number; swFadeOut: number; swInner: number; swOuter: number; swMax: number;
  swTimeOff: number; swOffX: number; swOffY: number; swInvert: boolean; swTarget: number;
  /**
   * Glitch (2909, `triggerShaderCommand` case win 0x221386): strength key
   * 176 eases linearly (action 0x31); speed 175 (at least 0.001), slice
   * height 179, max slice x offset 191, max colour x/y offsets 181/182 and
   * relative 514 are set at once.
   */
  glStrength: number; glSpeed: number; glSlice: number; glSliceX: number; glColX: number; glColY: number; glRel: boolean;
  /**
   * Pixelate (2912, case win 0x2215c5): block size in design points, x key
   * 180 when key 188 is set (action 9), y key 189 when key 190 is (action
   * 10); snap grid 194, hard edges 515, relative 514. Never under 1.
   */
  pxX: number; pxY: number; pxSnap: boolean; pxHard: boolean; pxRel: boolean;
  /** split screen (2924, case win 0x222104): extra columns key 180 (flag 188), extra rows key 189 (flag 190) */
  splitCols: number; splitRows: number;
  /**
   * Motion blur (2915, case win 0x221888): x key 180 (flag 188) / y key 189
   * (flag 190) with the trigger's easing; fade key 181 and intensity key 176
   * ease linearly; dual 194, only-empty 515, relative 514, follow target
   * key 51 / P1 / P2.
   */
  mbX: number; mbY: number; mbFade: number; mbIntensity: number;
  mbDual: boolean; mbEmpty: boolean; mbRel: boolean; mbTargetX: number; mbTargetY: number;
  /**
   * Pinch (2917, case win 0x221ce5 → `triggerPinchX/Y` win 0x487250 /
   * 0x487470): x key 180 when key 190 is set, y key 189 when key 194 is;
   * screen offsets 290/291, radius key 512, modifier key 179, centre on the
   * target (key 188, group 51 / P1 / P2), relative 514.
   */
  piX: number; piY: number; piOffX: number; piOffY: number; piRadius: number; piModX: number; piModY: number;
  piTargetOn: boolean; piTarget: number; piRel: boolean;
}
export function freshShaderState(): ShaderState {
  return {
    gray: 0, grayLum: false, grayTint: -1, sepia: 0,
    invert: 0, invR: 1, invG: 1, invB: 1, invClamp: false, hue: 0,
    cr: 0, cg: 0, cb: 0, br: 0, bg: 0, bb: 0,
    lensSize: 0, lensFade: 0, lensStrength: 0, lensOffX: 0, lensOffY: 0, lensTarget: -1, lensTint: 0,
    chromX: 0, chromY: 0,
    cgOn: false, cgRGB: 0, cgStrength: 0, cgHeight: 0, cgLine: 0, cgSeg: 0, cgSpeed: 0, cgTime: 0,
    rbSize: 0, rbFade: 0, rbEmpty: false, bulge: 0, bulgeRadius: 0,
    slT: 0, slSpeed: 0, slThick: 0, slStrength: 0, slWave: 0, slFadeIn: 0, slFadeOut: 0, slCenter: 0,
    slOffset: 0, slMax: 0, slAxis: false, slFlip: false, slDual: false, slInvert: false,
    swT: 0, swSpeed: 0, swThick: 0, swStrength: 0, swWave: 0, swFadeIn: 0, swFadeOut: 0, swInner: 0,
    swOuter: 0, swMax: 0, swTimeOff: 0, swOffX: 0, swOffY: 0, swInvert: false, swTarget: -1,
    glStrength: 0, glSpeed: 0, glSlice: 0, glSliceX: 0, glColX: 0, glColY: 0, glRel: false,
    pxX: 1, pxY: 1, pxSnap: false, pxHard: false, pxRel: false, splitCols: 0, splitRows: 0,
    mbX: 0, mbY: 0, mbFade: 0, mbIntensity: 0, mbDual: false, mbEmpty: false, mbRel: false, mbTargetX: 0, mbTargetY: 0,
    piX: 0, piY: 0, piOffX: 0, piOffY: 0, piRadius: 0, piModX: 0, piModY: 0, piTargetOn: false, piTarget: 0, piRel: false,
  };
}

/**
 * A pulse trigger (1006) in flight: a temporary colour laid *over* a channel or
 * a group, which keeps animating underneath.
 *
 * Property keys. 45/46 and 65/66/86 are pinned in `customObjectSetup`; 47, 48,
 * 51 and 52 are pinned by their value domains across the 1,186 pulses in the
 * shipped levels — a key holding 1000 and 109 cannot be a fade time, and key 48
 * appears in exactly the triggers that carry an HSV (49) and no RGB (7/8/9) —
 * cross-checked against the argument list of `runPulseEffect` (m1 0x280244).
 *
 * | key | 45 | 46 | 47 | 48 | 49 | 50 | 51 | 52 | 65 | 66 | 86 |
 * |---|---|---|---|---|---|---|---|---|---|---|---|
 * | | fade in | hold | fade out | HSV mode | HSV | copy channel | target | target is a group | main only | detail only | exclusive |
 */
export interface Pulse {
  /** the starting trigger's groups and control id, and a Stop trigger's pause — as on `Eased` */
  src?: number[]; ctl?: number; paused?: boolean;
  /** colour channel id, or group id when `isGroup` */
  target: number;
  isGroup: boolean;
  fadeIn: number; hold: number; fadeOut: number;
  /** seconds since it started */
  t: number;
  /**
   * This pulse's place in `rt.pulses` order — 1-based and increasing.
   *
   * Pulses stack: each mixes over what the previous one left, so *order*
   * decides the result when two cover the same target. The per-target lookups
   * (`pulseIndex` / `groupPulseIndex`) are keyed by target and would lose it,
   * so the merge in `applyGroupPulses` sorts on this. Assigned in `fire` from
   * the last live pulse.
   */
  seq: number;
  /** HSV mode (key 48): bend the target's own colour rather than replace it */
  hsv: HSV | null;
  /** key 210: the HSV shift grows with the pulse (`scaledHSV`) */
  legacyHSV?: boolean;
  r: number; g: number; b: number;
  /** key 50: take the pulse colour from this channel instead, 0 for none */
  copyChannel: number;
  /** for a group target: tint only the base, or only the detail, sprite */
  mainOnly: boolean; detailOnly: boolean;
}

/**
 * A count trigger (1611) waiting on an item.
 *
 * `GJEffectManager::runCountTrigger` (m1 `0x281888`) appends one of these per
 * item, remembering the item's value at registration (`prev`), and
 * `updateCountForItem` (`0x281c48` +976..1196) fires it when the value
 * **crosses** the target from either side, then removes it unless key 104
 * (multi-activate) is set.
 */
export interface CountListener {
  /** the spawn remap the trigger was fired under (`m_remapKeys`), handed to the group it toggles */
  remap?: ReadonlyMap<number, number>;
  /** the registering trigger's groups and control id, and a Stop trigger's pause — as on `Eased` */
  src?: number[]; ctl?: number; paused?: boolean;
  item: number;
  target: number;
  prev: number;
  group: number;
  activate: boolean;
  multi: boolean;
}

/**
 * A collision trigger (1815) armed by being passed or touched —
 * `GJEffectManager::registerCollisionTrigger` (m1 `0x27a014`). `a`/`b` are the
 * two collision blocks' ids (key 80 on each 1816), and
 * `handleObjectCollision` (`0x279cb4`) fires every registration whose pair
 * matches when the blocks start (or, with key 93, stop) overlapping.
 */
export interface CollisionListener {
  /** the spawn remap the trigger was fired under (`m_remapKeys`), handed to the group it toggles */
  remap?: ReadonlyMap<number, number>;
  /** the registering trigger's groups and control id, and a Stop trigger's pause — as on `Eased` */
  src?: number[]; ctl?: number; paused?: boolean;
  a: number;
  b: number;
  onExit: boolean;
  group: number;
  activate: boolean;
}

/**
 * A Rotate Gameplay trigger (2900) activation, for the sim to apply to the
 * player (`PlayerObject::rotateGameplay`). Directions use the trigger's own
 * encoding: 1 up, 2 down, 3 left, 4 right.
 */
export interface RotateRequest {
  /** key 166 — where gravity pulls (the binding calls it `m_moveDirection`) */
  ground: number;
  /** key 167 — the direction of travel (`m_groundDirection` in the binding) */
  move: number;
  /** key 169 `m_editVelocity`: scale the carried velocity by `modY` */
  edit: boolean;
  /** key 584 `m_overrideVelocity`: replace it with `modY` */
  override: boolean;
  /** key 583 `m_velocityModY` (absent: 0 — see `fire`) */
  modY: number;
  /** key 585 (+0x75d): the hand-off leaves the launch flag down */
  noLaunch?: boolean;
  /** Reverse trigger (1917): flip the direction of travel, nothing else */
  reverse?: boolean;
}

/** a player colour, 0..255 per component */
export interface PlayerRgb { r: number; g: number; b: number }

export interface TriggerRuntime {
  colors: Map<number, ColorState>;
  groups: Map<number, GroupState>;
  /** counts the times `groups` was emptied and refilled: its entries are the same objects until then */
  groupsGen?: number;
  /** channel 0's cursor: index of its next unpassed position trigger in the sorted list */
  next: number;
  /** the active trigger channel (key 170); a Rotate Gameplay trigger changes it */
  channel: number;
  /**
   * The channels whose position triggers are passed backwards (`[0x388]`): set
   * by the Rotate Gameplay trigger that switches to the channel, when its move
   * direction (key 167) is down or left (win 0x2181ef-0x218217).
   */
  flipped: Set<number>;
  /** the other channels' cursors (`[0x348]`), each into its own sorted list */
  cursors: Map<number, number>;
  /** player 1 moves along y (`[0x9c3]`), which `checkSpawnObjects` tests the triggers on (set by the sim) */
  playerSideways?: boolean;
  /** Rotate Gameplay activations for the sim to apply, oldest first */
  rotations: RotateRequest[];
  /** Gravity triggers (2066) fired this step, for the sim to hand to the players */
  gravityMods: { v: number; p1: boolean; p2: boolean }[];
  /** which player's touch is firing triggers right now: 2 for player 2, else player 1 */
  activator?: number;
  /** camera mode triggers (2925) fired this step, for the sim to apply to the player */
  camModes: { free: boolean; edit: boolean; easing: number; padding: number }[];
  /**
   * Time Warp (1935, key 120): the rate the game's clock runs at. Dash's
   * native run at x=4535 (0.2): from the next step the player covers 0.2 of
   * its normal distance, and its fall slows by 0.2 squared.
   */
  timeWarp: number;
  /**
   * Camera Static (1914) on the y axis: the camera eases onto group `group`'s
   * y, and the free-fly band with it (the sim reads this). `from` is filled
   * by the sim with the band centre it started from.
   */
  /** an End trigger (3600) has been passed — the sim ends the level */
  endHit: boolean;
  /** the End trigger (3600) that set `endHit`, by its index in the trigger list */
  endBy?: number;
  /**
   * The ghost trail (objects 32 on / 33 off → `PlayLayer::toggleGhostEffect`
   * m1 0xabc14, see `gd/ghostTrail.ts`). Off at the start of every attempt
   * (`PlayerObject::resetObject` toggles it to 0) and restored with a
   * checkpoint (`loadFromCheckpoint`), so it lives in the runtime.
   */
  ghost: boolean;
  /** Hide / Show player triggers (1612 / 1613): the icons are not drawn while set */
  playerHidden: boolean;
  /** the Options trigger's (2899) switches; see `freshOptions` */
  options: LevelOptions;
  /** set by the sim each step: a second player exists (`[layer + 0x422]`) */
  dualActive?: boolean;
  /** BG Effect Off (1819) is in force: the flying modes' glitter is stopped until BG Effect On (1818) */
  bgEffectOff: boolean;
  /**
   * Options trigger (2899, `GameOptionsTrigger`) keys 165/199: player 1's and
   * player 2's controls switched off. `GameOptionsSetting` is On 1, Off −1,
   * 0 leaves it as it is. Dash turns both off over its cutscenes (x 15255 →
   * 15765, and from 21435 to the end).
   */
  controlsOff: [boolean, boolean];
  /**
   * Change BG (3029, key 533 → `GJBaseGameLayer::swapBackground` m1 0xef3c4):
   * the background art in use, `game_bg_NN`; null is the level's own (kA6).
   */
  bgIndex: number | null;
  /**
   * Change Ground (3030) / Change MG (3031), key 533
   * (`ArtTriggerGameObject::triggerObject` win 0x4c23f0): the ground is kept
   * within 1..22; a middle ground of 0 is taken away, else kept within 1..3.
   */
  groundIndex: number | null;
  mgIndex: number | null;
  /**
   * The middle ground's y offset (MG trigger 2999 → `updateMGOffsetY` m1
   * 0x121034: key 29 is the target, eased over key 10 with 30/85).
   */
  mgOffsetY: number;
  /**
   * Camera Edge (2062 → `updateCameraEdge` m1 0x120e5c): per direction (key
   * 164: 1 left, 2 right, 3 bottom, 4 top) the group (key 51) whose object
   * bounds the camera; 0 clears it. `updateCamera` (m1 0x124838) keeps the
   * view inside it.
   */
  camEdges: [number, number, number, number];
  /**
   * Spawn Particle (3608 → `spawnParticleTrigger` m1 0x12b938) requests not
   * yet taken by the scene: copy group `group`'s particle objects (2065) at
   * group `posGroup`'s object, or at the trigger itself when that is 0.
   */
  /**
   * Spawn Particle requests: the trigger's spot (or the position group's
   * object, plus its rotation under `matchRot`), moved by the rolled offset,
   * turned by `rot` degrees and scaled by `scale`
   */
  particleSpawns: { group: number; posGroup: number; x: number; y: number; dx: number; dy: number; rot: number; scale: number; matchRot: boolean }[];
  /**
   * Area Tint (3010) effects in force: group `target`'s objects within
   * `length` of the centre (player 1 for special target −1, else group
   * `centerGroup`'s object) take channel `tintCh`'s colour — `GJBaseGameLayer::
   * processAreaTintGroupAction` m1 0x116a18 mixes tint and own colour by
   * v·amount + (1 − amount), v from `getAreaObjectValue` m1 0x117708 (radial
   * distance / length, past a deadzone, flipped when inbound). `t0` is when it
   * started; it eases in over `dur`.
   */
  /**
   * Timers (Time trigger 3614): the value runs at `mod` per second while
   * active; reaching `target` with `stop` set halts it and spawns `group`.
   */
  timers: Map<number, { t: number; active: boolean; mod: number; target: number; stop: boolean; group: number; ignoreWarp: boolean; remap?: ReadonlyMap<number, number> }>;
  /** Time Event triggers (3615) armed: spawn `group` when timer `id` crosses `at` */
  timeEvents: { id: number; at: number; group: number; multi: boolean; last: number; remap?: ReadonlyMap<number, number> }[];
  /** the points an Item Edit can write (target type 3) */
  points: number;
  /**
   * Player 1's y history for Follow Player Y's delay: a 200-slot ring
   * (player+0xac0) whose index (+0xabc) moves on once per 0.01 s of a float
   * clock (+0xad8) while every step overwrites the current slot
   * (`GJBaseGameLayer::update` win 0x2384a4-0x23850b).
   */
  yRing: { acc: number; idx: number; buf: number[] };
  /**
   * The session's attempt count, layer+0x3084, which item type 5 reads. Set
   * by the browser each step (a headless run is on its first attempt); it is
   * not part of a snapshot.
   */
  attempts?: number;
  /** the game's `rand()` state (MSVC LCG), for the random triggers */
  rng: number;
  /** Sequence triggers' (3607) progress by trigger index: last fire time and position */
  seq: Map<number, { last: number; idx: number }>;
  /** Area Move / Rotate / Scale / Fade effects in force; the scene applies them per object */
  areaFx: AreaFx[];
  /** Advanced Follow actions in force (`m_advanceFollowInstances`), and each follower's physics by its hidden group */
  advFollow: AdvFollow[];
  advPhys: Map<number, AdvPhys>;
  /** steps taken, the clock the follow physics stamps itself with */
  advTick: number;
  /**
   * Event trigger (3604) listeners, `m_eventTriggers`: by "event:extra" (extra
   * is material·10000 + player) the groups to spawn; and the step each key
   * last fired on, since a key fires once a step
   */
  eventListeners: Map<string, { group: number; src?: number[]; ctl?: number; paused?: boolean; remap?: ReadonlyMap<number, number> }[]>;
  eventFired: Map<string, number>;
  areaTints: { target: number; centerGroup: number; length: number; deadzone: number; tintCh: number;
    amount: number; inbound: boolean; detailOnly: boolean; t0: number; dur: number }[];
  /**
   * Zoom camera trigger (1913, key 371): the view shows 1/zoom of the usual
   * area about the unzoomed view's centre (native Dash x=2300, zoom 0.833:
   * ~685 of 571 units across, framing matching a centre anchor).
   */
  zoom: number;
  /**
   * Camera offset (1916) and rotation (2015), in world units / degrees:
   * `GJBaseGameLayer::updateCameraOffsetX/Y` (m1 0x120cc4/0x120d90) ease
   * [+0x1b0]/[+0x1b4] to the target, and `updateCamera` moves the view by the
   * change each frame (+0x124bf8); `updateScreenRotation` (0x120af4) eases the
   * screen angle [+0x324] toward [+0x328].
   */
  camOffset: { x: number; y: number };
  camAngle: number;
  camAngleTarget: number;
  /**
   * Active gradient triggers (2903) by gradient ID (key 209): the trigger's
   * properties, drawn every frame by the scene (`updateGradientLayers`,
   * m1 0x10e7c0). Key 208 removes one, 508 removes all
   * (`triggerGradientCommand` m1 0x10e12c).
   */
  gradients: Map<number, Map<number, string>>;
  /** screen shader colour state (2919–2923) */
  shader: ShaderState;
  /**
   * The layers the screen shaders take (Shader Setup 2904, keys 196/197 →
   * `ShaderLayer` m1 0x34c140): 1 BG, 2 MG, 3–7 B5–B1, 8 the player's layer,
   * 9–12 T1–T4, 13 the ground, 14 UI, 15 the top. `GJBaseGameLayer::
   * updateShaderLayer` (m1 0x11002c) moves each layer node into the shader
   * layer when its index is in range and back out when not.
   */
  shaderZ: [number, number];
  /**
   * The player's colours 1 and 2 (0..255), which a colour trigger with key
   * 15/16 fades to instead of its own RGB (`ColorAction::m_playerColor`).
   * The scene sets them from the icon kit; the default kit's are the fallback.
   */
  playerColors: readonly [PlayerRgb, PlayerRgb];
  cameraStatic: { group: number; dur: number; type: number; rate: number; t: number; from: number | null } | null;
  /**
   * Camera Static (1914) for the **view**, every axis (key 101: 0 both, 1 x,
   * 2 y): the view centre eases from where it was onto group `group`'s
   * object over `dur` (keys 10/30/85) and stays there; an exit (key 110)
   * eases back to the ordinary follow over its own duration. The scene fills
   * `fromX/fromY` with the centre it started from. Native Dash (vseek camera
   * log 2026-10-03, steps 18400–21957): the view parks on the 2016 guide of
   * group 345 at x 21855 while the player wanders ±650 around it.
   */
  viewStatic: ViewStatic | null;
  /**
   * The static on the other axis, still live while `viewStatic` is set: a y-only
   * and an x-only static fired together both hold, since GD keeps one state per
   * axis (`updateStaticCameraPosToGroup` writes the x and y halves separately).
   */
  viewStaticOther: ViewStatic | null;
  tweens: Tween[];
  /** player 1's rotation this step, degrees clockwise, for a follow-mode Rotate trigger aimed at the player (set by the sim) */
  playerRot?: number;
  /**
   * Spawn-trigger activations still counting down (`GJEffectManager`'s queue,
   * win 0x261cb0): `t` starts at 0 and gains each step's float32 dt, and the
   * spawn is due once it reaches `dur`, the delay as a float32
   * (`updateSpawnTriggers` 0x261e29-0x261e45).
   */
  pending: {
    t: number; dur: number; group: number; src?: number[]; ctl?: number; paused?: boolean; remap?: ReadonlyMap<number, number>;
    /** the spawning trigger's index, part of the loop guard's key under 2.2 changes */
    uid?: number;
    /** an ordered spawn's members go one by one: fire just this trigger (`group` is its source) */
    only?: Trigger; ordered?: boolean;
  }[];
  /**
   * Spawn-triggered triggers (key 62) without multi-trigger (key 87) that a
   * spawn has already activated, by index: `GJBaseGameLayer::spawnObject` (win
   * 0x21b06a-0x21b081) skips one whose `hasBeenActivated` (`[0x5b4] ||
   * [0x5b5]`, set by `triggerActivated` 0x4a8790) is true.
   */
  activated: Set<number>;
  /**
   * `m_spawnTuples` (win 0x21ac0a-0x21ad4d): the (group, trigger, remap) keys
   * spawned this step. A second spawn under the same key is dropped, which is
   * what stops an instant spawn loop; cleared once a step (0x237fb3).
   */
  spawnGuard: Set<string>;
  /** groups a Stop trigger named while the due spawns of this step are being run */
  stopped?: number[];
  /**
   * The level runs with 2.2 changes (`[0x887]`, win 0x23b2e8-0x23b324): header
   * kA40, or a main level that is a platformer or is level 22.
   */
  uid22: boolean;
  /** the trigger list and player position of the running update — not snapshot state */
  lastTriggerX?: number;
  ctx?: { list: Trigger[]; x: number; y: number; over?: number; uid22: boolean };
  /** seconds since the attempt began, for spawn delays */
  time: number;
  /**
   * M8: the shake trigger (1520) in flight. `strength` is the trigger's own
   * key-75 value; the scene turns it into a camera offset. Zero when nothing is
   * shaking.
   */
  shake: { strength: number; remaining: number; interval: number };
  /** pulse triggers still running, oldest first */
  pulses: Pulse[];
  /**
   * `pulses` by target, so resolving one sprite's colour is a keyed get rather
   * than a scan of every live pulse. Channel pulses are keyed by colour channel
   * here, group pulses by group in `groupPulseIndex`; both are *derived* from
   * `pulses` and rebuilt by `reindexPulses` wherever that array changes, so
   * neither needs its own clone/restore entry — only `pulses` is state.
   */
  pulseIndex: Map<number, Pulse[]>;
  groupPulseIndex: Map<number, Pulse[]>;
  /** item counters (`GJEffectManager::countForItem` / `updateCountForItem`) */
  items: Map<number, number>;
  /** items and timers a Persistent Item trigger (3641) keeps across attempts */
  persistItems: Set<number>;
  persistTimers: Set<number>;
  /** count triggers (1611) that have been armed */
  counters: CountListener[];
  /** collision triggers (1815) that have been armed */
  collisions: CollisionListener[];
  /** collision-block pairs overlapping as of the last check, keyed by `pairKey` */
  collidingPairs: Set<number>;
  /** Touch triggers (1595) armed this attempt, and the button state they last saw */
  touchActions: { group: number; hold: boolean; type: number; control: number; dual: boolean }[];
  touchHeld: boolean;
  /** Teleport triggers (3022) fired this step: their properties, for the sim */
  teleports: Map<number, string>[];
  /** Song triggers (1934) fired this step, for the scene's audio to play */
  songs: SongRequest[];
  /** groups a Reset trigger (3618) fired on this step, for the sim to re-arm */
  resets: number[];
  /** a Player Control trigger (1932) released player 1's / player 2's jump button: ignored until it is let go */
  jumpCut: [boolean, boolean];
  /** Player Control stop slide for player 1 / 2, taken by the sim this step */
  slideStop: [boolean, boolean];
  /** the level has an Instant Collision trigger (3609): keep the pairs current without listeners */
  wantPairs: boolean;
  /** BG / MG scroll rates set by 3606 / 3612 (null: the defaults, never changed) */
  bgSpeed: [number, number] | null;
  mgSpeed: [number, number] | null;
  /** Gameplay Offset (2901): the camera's lead and its no-zoom flags (null: 75, 75) */
  gameplayOffset: { x: number; y: number; fx: boolean; fy: boolean } | null;
  /** groups the on-death triggers (1812) armed so far will fire */
  onDeath: { group: number; activate: boolean }[];
  /** touch triggers (key 11) already fired, by index into the trigger list */
  touched: Set<number>;
  /**
   * Animate trigger (1585): group -> the clock reading when it last fired.
   * An object with key **123** (`m_animateOnTrigger`) holds its first frame
   * until one of its groups appears here, and then runs from that instant —
   * `EnhancedGameObject::triggerAnimation` (m1 `0x201c00`) sets
   * `m_animationTriggered` and re-bases the start offset to `-totalTime`.
   * Presentation only: every target measured in FIDELITY §4.2 is decoration.
   */
  animated: Map<number, number>;
  /**
   * The key-76 animation of that latest fire: an `AnimatedGameObject` in the
   * group plays `animationForID(key 76)` (`playAnimation` win 0x4a5200).
   */
  animIds: Map<number, number>;
}

/**
 * Legacy colour triggers name their target channel through their object id.
 * SOURCED from the shipping 2.2081 binary (arm64 slice, geode m1 addresses) —
 * see ARCHITECTURE-REFERENCE.md §3. Three functions together settle the table:
 *
 * - `EffectGameObject::customSetup` (0x1572dc) writes `m_targetColorID` (+0x400)
 *   for 29 -> 1000, 30 -> 1001, 105 -> 1004, 744 -> 1003, 900 -> 1009 and
 *   915 -> 1002, and sets `m_blending` (+0x5cf) for 915 alone.
 * - the object factory (0x4f10cc) *remaps the id at creation*: 104 becomes a
 *   915 and 221/717/718/743 become an 899, each remembering its original id;
 *   its tail switch (0x4f2124) then writes `m_targetColorID` 1/2/3/4 for
 *   221/717/718/743 and sets `m_blending` for 104.
 * - `EffectGameObject::triggerObject` (0x172da4) reaches its one `updateColor`
 *   call (0x173398) from exactly {29, 30, 105, 744, 899, 900, 915} — the set
 *   that survives that remap — which is what proves the table complete.
 *
 * 743 is sourced but appears in none of the 22 levels.
 */
const LEGACY_COLOR_TARGET: Record<number, number> = {
  29: 1000, 30: 1001, 104: 1002, 105: 1004,
  221: 1, 717: 2, 718: 3, 743: 4,
  744: 1003, 900: 1009, 915: 1002,
};

/** the legacy colour ids whose setup ends with blending off and opacity 1.0 (win 0x4a9ce5-0x4a9d0d) */
const FIXED_BLEND_OPACITY = new Set([29, 30, 105, 900]);

/** parsed and intentionally inert this milestone */
/** parsed and intentionally inert — see FIDELITY.md 4.x for the reason each one has */
const UNIMPLEMENTED = new Set([
  1816, // collision block: it *is* a block, not a trigger (`triggerObject` +516 returns)
]);

const TRIGGER_IDS = new Set<number>([
  1595, 1917, 1932, 2925, 3640, 3030, 3031, 3011, 3012, 3013, 3014, 3015, 3016, 3660, 3661, 3604, 1934, 3605, 3602, 3603, 1818, 1819, 1931, 3618, 3022, 2909, 2912, 2915, 2917, 2924, 2066, 3641, 3609, 3606, 3612, 2901,
  ...Object.keys(LEGACY_COLOR_TARGET).map(Number),
  32, 33,
  899, 901, 1006, 1007, 1049, 1268, 1346, 1347, 1814, 1912, 2068, 3607, 3619, 3614, 3615, 3617, 1520, 1612, 1613,
  1585, 1611, 1616, 1811, 1812, 1815, 1817, 3620, 1913, 1914, 1916, 1935, 2015, 2067, 2903, 2904, 2910, 2911, 2905, 2907, 2913, 2914, 2916, 2919, 2920, 2921, 2922, 2923, 2900, 2899, 2999, 3029, 2062, 3006, 3007, 3008, 3009, 3024, 3033, 3608, 3010, 3600,
  ...UNIMPLEMENTED,
]);

export function isTrigger(id: number): boolean {
  return TRIGGER_IDS.has(id);
}

/**
 * One key for an unordered pair of collision-block ids.
 *
 * Block ids come from key 80 and nothing bounds them, so the old `lo * 10000 +
 * hi` packing aliased as soon as an id reached 10 000 — two different pairs
 * could share a key and one of them would never fire. 21 bits each keeps the
 * key an exact double (2^42) for any id the editor can produce.
 */
/** the players' ids as collision blocks (`0x2710`, `0x2711`) */
export const PLAYER1_BLOCK = 10000, PLAYER2_BLOCK = 10001;
const PAIR_SHIFT = 2 ** 21;
export function pairKey(a: number, b: number): number {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  return lo * PAIR_SHIFT + hi;
}
export function pairA(key: number): number { return Math.floor(key / PAIR_SHIFT); }
export function pairB(key: number): number { return key % PAIR_SHIFT; }

/** "1.2.3" -> [1,2,3] */
export function parseGroups(o: LevelObject): number[] {
  const raw = o.props.get(P.GROUP_IDS);
  if (!raw) return [];
  const out: number[] = [];
  for (const part of raw.split(".")) {
    const n = parseInt(part, 10);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

/**
 * The centre of a group, or null when nothing carries it.
 *
 * SOURCED: `GJBaseGameLayer::getGroupCenter` (m1 `0x33fa4`). One object returns
 * **that object's position** (+60..104); more than one returns the centre of
 * their **bounding box** (+164.., which accumulates min/max against +-1e6
 * sentinels), not their mean. A rotate trigger names one of these as its centre
 * (key 71) and a move trigger in target mode names two.
 */
/**
 * Every group's objects, in file order, built once per level. Looking a group
 * up by walking the whole level per trigger was triggers x objects: Orbit
 * (310 000 objects) never finished loading.
 */
const groupIndexes = new WeakMap<Level, Map<number, LevelObject[]>>();
export function groupIndex(level: Level): Map<number, LevelObject[]> {
  let idx = groupIndexes.get(level);
  if (idx) return idx;
  idx = new Map();
  for (const o of level.objects) {
    for (const g of parseGroups(o)) {
      let list = idx.get(g);
      if (!list) idx.set(g, list = []);
      // an object naming a group twice is still one member
      if (list[list.length - 1] !== o) list.push(o);
    }
  }
  groupIndexes.set(level, idx);
  return idx;
}

function groupMembers(level: Level, group: number): GroupPoint[] {
  return (groupIndex(level).get(group) ?? []).map((o) => ({ x: o.x, y: o.y, groups: parseGroups(o), rot: propFloat(o.props, 6, 0) }));
}

/**
 * Where a linked teleport portal (2902) or Teleport trigger (3022) sends the
 * player: an object in `group`, at its current place — the first, or with
 * `pick` one at random as the game does on the teleport itself. `GJBaseGameLayer::getPortalTarget` (m1
 * 0xfa084) looks the exit up by the portal's key 51.
 */
export function groupAnchor(
  level: Level, rt: TriggerRuntime | undefined, group: number, pick = false,
): { x: number; y: number } | null {
  if (!(group > 0)) return null;
  let byGroup = anchorCache.get(level);
  if (!byGroup) anchorCache.set(level, byGroup = new Map());
  let all = byGroup.get(group);
  if (all === undefined) byGroup.set(group, all = groupMembers(level, group));
  if (!all.length) return null;
  // `teleportPlayer` (win 0x20fe8a) takes one of the group's objects at
  // random: `(int)(count * rand() / 32767)`, with a roll of exactly 1 read
  // as 0. A group of one never rolls.
  let i = 0;
  if (pick && rt && all.length > 1) {
    const r = rand01(rt);
    i = r === 1 ? 0 : Math.trunc(all.length * r);
  }
  return centreOfPoints([all[i]], rt);
}
/** a level's members per group — the sim asks every step under a static camera */
const anchorCache = new WeakMap<Level, Map<number, GroupPoint[]>>();

/**
 * The centre of a set of group members, with each member moved to where its
 * groups have put it. `rt` omitted gives the static centre.
 */
function centreOfPoints(
  pts: GroupPoint[], rt?: TriggerRuntime,
): { x: number; y: number } | null {
  if (!pts.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    let x = p.x, y = p.y;
    if (rt) {
      for (const g of p.groups) { const gs = groupState(rt, g); x += gs.dx; y += gs.dy; }
    }
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  // one object is its own position; more than one is the bounding-box centre
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/** every trigger in the level, sorted by x so firing is a single moving index */
/**
 * A counter label's (1615) text. Decoded from `updateCounters` (win
 * 0x233ec0), `updateTimerLabels` (0x235240) and `refreshCounterLabels`
 * (0x2355b0):
 * - an item count prints as an integer, at most 999999999;
 * - a timer (key 466) prints `[-]S.CC`, CC the hundredths rounded (a rounded
 *   100 carries into S); with seconds-only (389) it is `S`, without a sign;
 * - a special value (390 < 0) is only kept live in a platformer level; in a
 *   classic one the reset leaves it showing item 0's count.
 *
 * APPROXIMATION: every label is treated as a classic level's, and the text is
 * read every frame rather than queued on change (the same string either way).
 */
export function counterText(
  rt: TriggerRuntime,
  c: { item: number; timer: boolean; secondsOnly: boolean; special: number },
): string {
  if (c.special < 0) return String(Math.min(itemCount(rt, 0), 999999999));
  if (!c.timer) return String(Math.min(itemCount(rt, c.item), 999999999));
  const t = rt.timers.get(c.item)?.t ?? 0;
  const a = Math.abs(t);
  let sec = Math.floor(a);
  if (c.secondsOnly) return String(sec);
  let cc = Math.round(Math.fround(a - sec) * 100);
  if (cc >= 100) { sec++; cc -= 100; }
  return `${t < 0 ? "-" : ""}${sec}.${String(cc).padStart(2, "0")}`;
}

/**
 * An SFX / Song trigger's proximity volume, `GJBaseGameLayer::
 * volumeForProximityEffect` (win 0x2425f0) with `getMinDistance` (0x2429c0).
 * The listener is the camera centre (key 428), player 1 (138, and the nearer
 * of both under 200 in a dual), player 2 (200), else group 71's main object;
 * the sources are group 51's objects that are not toggled off. Keys 424-426
 * are three stacked distances (×3 units) and 421-423 the volumes at them,
 * linear between in single precision; 458 picks the distance: 0 straight
 * line, 1 |dx|, 2 dx, 3 −dx, 4 |dy|, 5 dy, 6 −dy.
 */
export function proximityVolume(
  rt: TriggerRuntime, t: Trigger,
  at: { p1: { x: number; y: number }; p2: { x: number; y: number } | null; cam: { x: number; y: number } },
): number {
  const f = Math.fround;
  const objs = t.proxSrc;
  if (!objs || !objs.length) return 1;
  const p = t.props;
  let L: { x: number; y: number } | null = null, both = false;
  if (propBool(p, 428)) L = at.cam;
  else if (propBool(p, 138)) { L = at.p1; both = propBool(p, 200) && !!at.p2; }
  else if (propBool(p, 200)) L = at.p2 ?? at.p1;
  else if (t.followLeader) L = pointNow(t.followLeader, rt);
  if (!L) return 1;
  const k = (key: number) => Math.max(0, propInt(p, key, 0));
  const a = f(3 * k(424)), b = f(f(3 * k(425)) + a), c = f(f(3 * k(426)) + b);
  const mode = propInt(p, 458, 0);
  const minDist = (l: { x: number; y: number }) => {
    let m = 2147483648;
    if (mode < 0 || mode > 6) return m;
    for (const o of objs) {
      if (o.groups.some((g) => !groupState(rt, g).enabled)) continue;
      const q = pointNow(o, rt);
      const dx = f(q.x - l.x), dy = f(q.y - l.y);
      const v = mode === 0 ? f(Math.hypot(dx, dy)) : mode === 1 ? Math.abs(dx) : mode === 2 ? dx
        : mode === 3 ? f(l.x - q.x) : mode === 4 ? Math.abs(dy) : mode === 5 ? dy : f(l.y - q.y);
      m = Math.min(v, m);
      if (m <= a) break;
    }
    return m;
  };
  let d = minDist(L);
  if (both && d > a) { const d2 = minDist(at.p2!); if (!(d2 > d)) d = d2; }
  const vN = propFloat(p, 421, 0), vM = propFloat(p, 422, 0), vF = propFloat(p, 423, 0);
  let lo = vN, hi = vF, tt: number;
  if (d <= a) tt = 0;
  else if (d >= c) tt = 1;
  else {
    let s0 = a, e = c;
    if (b > 0) {
      if (d >= b) { lo = vM; hi = vF; s0 = b; }
      else { lo = vN; hi = vM; e = b; }
    }
    tt = s0 === e ? 0 : f(f(d - s0) / f(e - s0));
  }
  return f(f(f(f(hi) - f(lo)) * tt) + f(lo));
}

/** `GJBaseGameLayer::getItemValue` (win 0x2341c0): 1 item, 2 timer, 3 points, 4 level time, 5 attempts */
function itemValue(rt: TriggerRuntime, type: number, id: number): number {
  switch (type) {
    case 1: return itemCount(rt, id);
    case 2: return rt.timers.get(id)?.t ?? 0;
    case 3: return rt.points;
    case 4: return rt.time;
    case 5: return rt.attempts ?? 1;
    default: return 0;
  }
}

function itemRound(v: number, mode: number): number {
  return mode === 1 ? Math.round(v) : mode === 2 ? Math.floor(v) : mode === 3 ? Math.ceil(v) : v;
}
function itemSign(v: number, mode: number): number {
  return mode === 1 ? Math.abs(v) : mode === 2 ? -Math.abs(v) : v;
}

/** advance the timers by one step and fire what they cross */
function stepTimers(rt: TriggerRuntime, dt: number) {
  // `updateTimers` (win 0x263340). A running timer adds dt × its rate; with
  // "stop at target" it clamps to the target on crossing it either way, stops
  // and spawns its group. Its events are then checked **whether or not it is
  // running**: each remembers the time it last saw (0 at first) and fires when
  // the timer has passed its target since — upward only with a positive rate,
  // downward only with a negative one — and a one-shot event is removed.
  if (!rt.timers.size) return;
  for (const [id, tm] of rt.timers) {
    if (tm.active) {
      const from = tm.t;
      // APPROXIMATION: how "ignore timewarp" reaches the step was not read
      // the step is a float product added to a double (`mulss`, `cvtss2sd`,
      // `addsd`): kept, since events compare against float targets and a
      // double step lands a hair under them (0.15 after 36 steps of 1/240)
      let to = from + Math.fround(Math.fround(dt) * tm.mod * (tm.ignoreWarp && rt.timeWarp > 0 ? 1 / rt.timeWarp : 1));
      if (tm.stop && ((tm.target > from && to >= tm.target) || (from > tm.target && tm.target >= to))) {
        to = tm.target;
        tm.active = false;
        if (tm.group > 0) spawnNow(rt, { group: tm.group, remap: tm.remap });
      }
      tm.t = to;
    }
    for (let i = 0; i < rt.timeEvents.length; i++) {
      const e = rt.timeEvents[i];
      if (e.id !== id) continue;
      if ((e.at > e.last && tm.t >= e.at && tm.mod > 0) || (e.last > e.at && e.at >= tm.t && tm.mod < 0)) {
        if (e.group > 0) spawnNow(rt, { group: e.group, remap: e.remap });
        if (!e.multi) { rt.timeEvents.splice(i--, 1); continue; }
      }
      e.last = Math.fround(tm.t);
    }
  }
}

/** the game's `rand() / 32767`: 0..1 */
function rand01(rt: TriggerRuntime): number {
  rt.rng = (Math.imul(rt.rng, 214013) + 2531011) | 0;
  return ((rt.rng >>> 16) & 0x7fff) / 32767;
}

/** a "group.count.group.count" list (keys 152 and 435) */
function chanceList(raw: string | undefined): { group: number; n: number }[] {
  const v = (raw ?? "").split(".").map((x) => parseInt(x, 10));
  const out: { group: number; n: number }[] = [];
  for (let i = 0; i + 1 < v.length; i += 2) if (!isNaN(v[i]) && !isNaN(v[i + 1])) out.push({ group: v[i], n: v[i + 1] });
  return out;
}

/** the first entry whose running total reaches `at` (0 = none) */
function chancePick(list: { group: number; n: number }[], at: number): number {
  let sum = 0;
  for (const e of list) { sum += e.n; if (sum >= at) return e.group; }
  return 0;
}

function followLeader(level: Level, group: number): GroupPoint | undefined {
  if (!(group > 0)) return undefined;
  const members = groupIndex(level).get(group) ?? [];
  const parent = members.find((o) => (o.props.get(274) ?? "").split(".").includes(String(group)));
  const o = parent ?? (members.length === 1 ? members[0] : undefined);
  return o && { x: o.x, y: o.y, groups: parseGroups(o), rot: propFloat(o.props, 6, 0) };
}

/**
 * A group's one object as `sub_224590` gives it: its parent or only member,
 * else — with 2.2 changes on — a random member.
 */
function pickOne(rt: TriggerRuntime, lead: GroupPoint | undefined, all: GroupPoint[] | undefined): GroupPoint | undefined {
  if (lead || !rt.uid22 || !all?.length) return lead;
  const r = rand01(rt);
  return all[Math.trunc(all.length * (r === 1 ? 0 : r))];
}

/** an object's rotation now, degrees clockwise: its key 6 and whatever its groups have turned it by */
function rotNow(p: GroupPoint, rt: TriggerRuntime): number {
  let spin = 0;
  for (const g of p.groups) spin += groupState(rt, g).spin;
  return (p.rot ?? 0) - (orbitGroups(rt, p.groups, p.x, p.y).face + spin) * 180 / Math.PI;
}

const samePoint = (a: GroupPoint, b: GroupPoint | undefined) =>
  !!b && (a === b || (a.x === b.x && a.y === b.y && a.groups.join() === b.groups.join()));

/**
 * The degrees an aim / follow Rotate trigger turns by (`sub_21efb0`). Angles
 * are the game's: clockwise from straight up, `90 − atan2(dy, dx)`.
 *
 * Where the object points now is its bearing from the pivot, or its own
 * rotation when it is the pivot (or sits within 0.01 of it). Where it should
 * point is the bearing of the target from the pivot (aim, the target first
 * held inside the bound objects) or the target's own rotation (follow); a
 * target that is the pivot is 0. The difference plus key 402 is folded into
 * ±180, so the turn is always the short way round.
 */
function aimAngle(rt: TriggerRuntime, a: AimRefs, playerX: number, playerY: number): number {
  const bearing = (dx: number, dy: number) => 90 - Math.atan2(dy, dx) * 57.29578;
  const pivot = pointNow(a.pivot, rt);
  let cur: number;
  if (samePoint(a.pivot, a.obj)) cur = rotNow(a.pivot, rt);
  else {
    const o = pointNow(a.obj, rt), dx = o.x - pivot.x, dy = o.y - pivot.y;
    cur = Math.hypot(dx, dy) < 0.01 ? rotNow(a.obj, rt) : bearing(dx, dy);
  }
  let want = 0;
  if (!samePoint(a.pivot, a.target)) {
    if (a.aim) {
      const t = a.target ? pointNow(a.target, rt) : { x: playerX, y: playerY };
      const [minX, minY, maxX, maxY] = a.bounds.map((b) => b && pointNow(b, rt));
      if (minX && minX.x > t.x) t.x = minX.x;
      if (minY && minY.y > t.y) t.y = minY.y;
      if (maxX && t.x > maxX.x) t.x = maxX.x;
      if (maxY && t.y > maxY.y) t.y = maxY.y;
      const dx = t.x - pivot.x, dy = t.y - pivot.y;
      want = Math.hypot(dx, dy) < 0.01 ? 0 : bearing(dx, dy);
    } else want = a.target ? rotNow(a.target, rt) : rt.playerRot ?? 0;
  }
  return wrapAngle(want - cur + a.offset, 180);
}

/**
 * Turn a group by `rad` (CCW) about where its pivot object is **now**. The
 * per-step rotation (win 0x22b940-0x22c04b) reads the pivot object's position
 * every step and swings each object about it, so a pivot carried by a Move
 * trigger takes the group's orbit with it, and a group moved away from a
 * pivot that stayed behind swings its whole offset round.
 *
 * A group's objects sit at `c + R(rot)(p − c) + d`, with `c` where the pivot
 * was placed. Turning that about a point `q` by `rad` is the same form with
 * `rot + rad` and `d` swung about `q − c`.
 */
function turnGroup(
  rt: TriggerRuntime, s: GroupState, rad: number,
  centre: { x: number; y: number; groups?: readonly number[]; rel?: readonly number[] }, lockRot: boolean,
) {
  // a group not yet turned sits at `p + d` whatever `c` is: take this pivot's
  if (s.rot === 0) { s.cx = centre.x; s.cy = centre.y; }
  // (`rel`: only what moves the pivot against the group's objects — see `buildTriggers`)
  const via = centre.rel ?? centre.groups;
  const q = via ? pointNow({ x: centre.x, y: centre.y, groups: via as number[] }, rt) : centre;
  const ux = q.x - s.cx, uy = q.y - s.cy;
  if (ux !== s.dx || uy !== s.dy) {
    const ca = Math.cos(rad), sa = Math.sin(rad), vx = s.dx - ux, vy = s.dy - uy;
    s.dx = ux + vx * ca - vy * sa;
    s.dy = uy + vx * sa + vy * ca;
  }
  s.rot += rad;
  s.lockRot = lockRot;
  if (centre.groups) s.pivotGroups = centre.groups;
}

/**
 * Scale a group by a step's factors about where its centre object is **now**
 * (`processTransformActions`, win 0x22c680, reads the centre object's
 * position and rotation each step). Like `turnGroup`: the group's objects sit
 * at `sc + S(p − sc) + d`, and scaling that about a point `q` scales `d`
 * about `q − sc`. With no centre each object scales in place.
 * APPROXIMATION (both this and `turnGroup`): one transform a group, so an
 * object that is also in a moving group the others are not in is placed as
 * the others are.
 * APPROXIMATION: a group that is also turned about a pivot of its own keeps
 * `d` when the centre rides in it; the two do not commute in the game.
 */
function scaleGroup(
  rt: TriggerRuntime, group: number, mx: number, my: number,
  centre: { x: number; y: number; groups?: readonly number[]; rot?: number; rel?: readonly number[] } | undefined, relRot: boolean,
) {
  const s = groupState(rt, group);
  if (!centre) { s.scaleOwn = true; s.sAng = 0; s.sx *= mx; s.sy *= my; return; }
  if ((s.sx === 1 && s.sy === 1) || s.scaleOwn) { s.scx = centre.x; s.scy = centre.y; }
  s.scaleOwn = false;
  const live = centre.groups && { x: centre.x, y: centre.y, groups: centre.groups as number[], rot: centre.rot };
  s.sAng = relRot && live ? -rotNow(live, rt) * Math.PI / 180 : 0;
  if (!(s.rot && centre.groups?.includes(group))) {
    const via = centre.rel ?? centre.groups;
    const q = via ? pointNow({ x: centre.x, y: centre.y, groups: via as number[] }, rt) : centre;
    const ux = q.x - s.scx, uy = q.y - s.scy;
    if (ux !== s.dx || uy !== s.dy) {
      const v = scalePoint(s.dx, s.dy, ux, uy, mx, my, s.sAng);
      s.dx = v.x; s.dy = v.y;
    }
  }
  s.sx *= mx; s.sy *= my;
}

/** what an End trigger (3600) asks of the ending */
export interface EndTriggerInfo {
  /** where the player is sent */
  x: number; y: number;
  /** key 460 (+0x740), key 461 (+0x741), key 487 (+0x742) */
  noEffects: boolean; noSFX: boolean; instant: boolean;
}

/**
 * `PlayLayer::activatePlatformerEndTrigger` (win 0x3ac35f-0x3ac3c5): the
 * target is the trigger's own position, or — with a group in key 71 that has
 * a main object — that object's, both as they stand now.
 */
export function endTriggerInfo(rt: TriggerRuntime, t: Trigger): EndTriggerInfo {
  const at = t.centre?.groups
    ? pointNow({ x: t.centre.x, y: t.centre.y, groups: t.centre.groups as number[] }, rt)
    : pointNow({ x: t.x, y: t.y, groups: t.groups as number[] }, rt);
  return {
    x: at.x, y: at.y,
    noEffects: propBool(t.props, 460), noSFX: propBool(t.props, 461), instant: propBool(t.props, 487),
  };
}

const TWEEN_PHASE: Partial<Record<Tween["kind"], number>> = { dynRotate: 0, scale: 1, rotate: 2, dynMove: 3 };

/** where a placed point is now: scaled and turned about its groups' centres, then moved */
function pointNow(p: GroupPoint, rt: TriggerRuntime): { x: number; y: number } {
  pointInto(p, rt);
  return { x: PX, y: PY };
}
/** `pointNow` without the object: the answer is left in `PX`, `PY` (for loops over thousands of points) */
let PX = 0, PY = 0;
function pointInto(p: GroupPoint, rt: TriggerRuntime): void {
  // One pass: each scaling group scales the point in turn (`scalePoint`, written
  // out), while the moves and the turn are summed in the same order `orbitGroups`
  // sums them. With at most one turning group that is its plain case.
  const groups = p.groups;
  let x = p.x, y = p.y, dx = 0, dy = 0, rot = 0, cx = 0, cy = 0, turning = 0;
  for (let i = 0; i < groups.length; i++) {
    const s = groupState(rt, groups[i]);
    if ((s.sx !== 1 || s.sy !== 1) && !s.scaleOwn) {
      const a = s.sAng;
      if (!a) { x = s.scx + (x - s.scx) * s.sx; y = s.scy + (y - s.scy) * s.sy; }
      else {
        const c = Math.cos(a), sn = Math.sin(a), qx = x - s.scx, qy = y - s.scy;
        const u = (qx * c + qy * sn) * s.sx, v = (-qx * sn + qy * c) * s.sy;
        x = s.scx + u * c - v * sn; y = s.scy + u * sn + v * c;
      }
    }
    dx += s.dx; dy += s.dy;
    if (s.rot) { rot += s.rot; cx = s.cx; cy = s.cy; turning++; }
  }
  if (turning < 2) {
    if (rot) {
      const ca = Math.cos(rot), sa = Math.sin(rot), px = x - cx, py = y - cy;
      x = cx + px * ca - py * sa;
      y = cy + px * sa + py * ca;
    }
    PX = x + dx; PY = y + dy;
    return;
  }
  // several turning groups: the scaled point goes through the general path
  const o = orbitGroups(rt, groups, x, y);
  PX = o.x + o.dx; PY = o.y + o.dy;
}

/** `pointInto` for a caller that already holds the point's group states, in the order of its groups */
function pointIntoStates(p: GroupPoint, states: GroupState[], rt: TriggerRuntime): void {
  let x = p.x, y = p.y, dx = 0, dy = 0, rot = 0, cx = 0, cy = 0, turning = 0;
  for (let i = 0; i < states.length; i++) {
    const s = states[i];
    if ((s.sx !== 1 || s.sy !== 1) && !s.scaleOwn) {
      const a = s.sAng;
      if (!a) { x = s.scx + (x - s.scx) * s.sx; y = s.scy + (y - s.scy) * s.sy; }
      else {
        const c = Math.cos(a), sn = Math.sin(a), qx = x - s.scx, qy = y - s.scy;
        const u = (qx * c + qy * sn) * s.sx, v = (-qx * sn + qy * c) * s.sy;
        x = s.scx + u * c - v * sn; y = s.scy + u * sn + v * c;
      }
    }
    dx += s.dx; dy += s.dy;
    if (s.rot) { rot += s.rot; cx = s.cx; cy = s.cy; turning++; }
  }
  if (turning < 2) {
    if (rot) {
      const ca = Math.cos(rot), sa = Math.sin(rot), px = x - cx, py = y - cy;
      x = cx + px * ca - py * sa;
      y = cy + px * sa + py * ca;
    }
    PX = x + dx; PY = y + dy;
    return;
  }
  const o = orbitGroups(rt, p.groups, x, y);
  PX = o.x + o.dx; PY = o.y + o.dy;
}

function advRefs(level: Level, o: LevelObject): Map<number, GroupPoint> | undefined {
  const g = propInt(o.props, 565, 0), lead = followLeader(level, g);
  return lead ? new Map([[g, lead]]) : undefined;
}

function advMembers(level: Level, group: number): { g: number; pt: GroupPoint; rot: number }[] {
  const out: { g: number; pt: GroupPoint; rot: number }[] = [];
  if (!(group > 0)) return out;
  for (const o of groupIndex(level).get(group) ?? []) {
    const groups = parseGroups(o);
    const g = groups.find((x) => x >= ADV_GROUP_BASE);
    if (g !== undefined) out.push({ g, pt: { x: o.x, y: o.y, groups }, rot: propFloat(o.props, 6, 0) });
  }
  return out;
}

export function buildTriggers(level: Level): Trigger[] {
  const out: Trigger[] = [];
  const members = new Map<number, GroupPoint[]>();
  const shared = new Map<number, Set<number>>();
  for (const o of level.objects) {
    if (!isTrigger(o.id)) continue;
    const d = deriveTrigger(o), self = o;
    function deriveTrigger(o: typeof self): Partial<Trigger> {
    let centre: { x: number; y: number; groups?: readonly number[]; rot?: number; rel?: readonly number[] } | undefined;
    const membersOf = (g: number) => {
      if (!(g > 0)) return undefined;
      if (!members.has(g)) members.set(g, groupMembers(level, g));
      const m = members.get(g)!;
      return m.length ? m : undefined;
    };
    // The groups that move a pivot *relative to* the objects it turns or
    // scales: the target group itself, and any group of the pivot's that the
    // target's objects are not all in. A group they all share carries pivot
    // and objects alike, and is no movement between them.
    const relGroups = (lead: GroupPoint) => {
      const target = propInt(o.props, P.TARGET_GROUP_ID, -1);
      if (!shared.has(target)) {
        let common: Set<number> | undefined;
        for (const m of membersOf(target) ?? []) {
          common = common ? new Set(m.groups.filter((g) => common!.has(g))) : new Set(m.groups);
          if (common.size <= 1) break;
        }
        shared.set(target, common ?? new Set());
      }
      const common = shared.get(target)!;
      return lead.groups.filter((g) => g === target || !common.has(g));
    };
    if (o.id === 1346 || o.id === 3033) {
      // The pivot is one object: the centre group's parent, or its only
      // member; a group of several with no parent gives no pivot (win
      // 0x22b972-0x22b9c4).
      const lead = followLeader(level, propInt(o.props, P.SECONDARY_GROUP_ID, -1));
      if (lead) centre = { x: lead.x, y: lead.y, groups: lead.groups, rel: relGroups(lead) };
    }
    if (o.id === 3600) {
      // the spot the player is sent to: the main object of group 71 (win 0x3ac370-0x3ac385)
      const lead = followLeader(level, propInt(o.props, P.SECONDARY_GROUP_ID, -1));
      if (lead) centre = { x: lead.x, y: lead.y, groups: lead.groups };
    }
    if (o.id === 2067) {
      // the pivot is the centre group's main object — its parent, or its
      // only member; several with no parent is no centre at all, and the
      // objects scale in place (`processTransformActions` win 0x22c680)
      const lead = followLeader(level, propInt(o.props, P.SECONDARY_GROUP_ID, -1));
      if (lead) centre = { x: lead.x, y: lead.y, groups: lead.groups, rot: lead.rot, rel: relGroups(lead) };
    }
    let moveTo: GroupPoint[] | undefined;
    let moveFrom: GroupPoint[] | undefined;
    let moveToLead: GroupPoint | undefined, moveFromLead: GroupPoint | undefined;
    if (o.id === 901 && (propBool(o.props, P.MOVE_USE_TARGET) || propBool(o.props, 394))) {
      const to = propInt(o.props, P.SECONDARY_GROUP_ID, -1);
      // the point that is moved there is key 395's group, or the moved group
      // itself when there is none (win 0x21ec67-0x21ec79)
      const centre = propInt(o.props, P.MOVE_TARGET_CENTER, 0);
      const from = centre > 0 ? centre : propInt(o.props, P.TARGET_GROUP_ID, -1);
      moveTo = membersOf(to);
      moveFrom = membersOf(from);
      moveToLead = followLeader(level, to);
      moveFromLead = followLeader(level, from);
    }
    let aimSrc: Trigger["aimSrc"];
    if (o.id === 1346 && (propBool(o.props, 100) || propBool(o.props, 394))) {
      const of = (g: number): [GroupPoint | undefined, GroupPoint[] | undefined] => [followLeader(level, g), membersOf(g)];
      const turned = propInt(o.props, P.TARGET_GROUP_ID, -1), c = propInt(o.props, P.SECONDARY_GROUP_ID, 0);
      aimSrc = { pivot: of(c > 0 ? c : turned), obj: of(turned), target: of(propInt(o.props, 401, 0)), bounds: [516, 517, 518, 519].map((k) => of(propInt(o.props, k, 0))) };
    }
    return {
      centre, moveTo, moveFrom, moveToLead, moveFromLead, aimSrc,
      followLeader: o.id === 1347 || o.id === 3016 || o.id === 3661 || o.id === 1934 || o.id === 3602 ? followLeader(level, propInt(o.props, 71, -1)) : undefined,
      proxSrc: (o.id === 1934 || o.id === 3602) && propInt(o.props, P.TARGET_GROUP_ID, 0) > 0 ? membersOf(propInt(o.props, P.TARGET_GROUP_ID, 0)) : undefined,
      advRefs: o.id === 3016 || o.id === 3660 ? advRefs(level, o) : undefined,
      adv: o.id === 3016 || o.id === 3660 ? advMembers(level, propInt(o.props, P.TARGET_GROUP_ID, -1)) : undefined,
      followYOf: o.id === 1814 ? membersOf(propInt(o.props, P.TARGET_GROUP_ID, -1)) : undefined,
      keyframeAnims: o.id === 3033 ? buildKeyframeAnims(level, o) : undefined,
    };
    }
    // the object rect a touch trigger is hit against: the editor sprite is one
    // 30x30 block, scaled by key 32 and (2.2) the per-axis keys 128/129
    const scale = propFloat(o.props, P.SCALE, 1);
    const sx = o.props.has(128) ? propFloat(o.props, 128, 1) : scale;
    const sy = o.props.has(129) ? propFloat(o.props, 129, 1) : scale;
    out.push({
      id: o.id, index: 0, x: o.x, y: o.y, props: o.props,
      // a state block (3640) is a block the player touches, never passes
      touch: propBool(o.props, P.TOUCH_TRIGGERED) || o.id === 3640,
      multi: propBool(o.props, P.MULTI_TRIGGER),
      singleTouch: propBool(o.props, 284),
      hw: 15 * sx, hh: 15 * sy,
      spawnTriggered: propBool(o.props, P.SPAWN_TRIGGERED),
      channel: propInt(o.props, P.TRIGGER_CHANNEL, 0),
      ord: propInt(o.props, 115, 0),
      groups: parseGroups(o),
      ...d,
      // the same fields for a copy whose ids a spawn remap has swapped
      rederive: (props) => deriveTrigger({ ...self, props }),
    });
  }
  // `orderSpawnObjects` (win 0x245d70 -> 0x32d6b0): each channel's x list is
  // sorted by ORD, then trunc(ORD + x) as a float, then creation order, which
  // is file order (comparator 0x324c80; Array.prototype.sort is stable). A
  // channel that a passed-type Rotate Gameplay trigger switches to is sorted
  // along the way that trigger's object faces instead — the first such trigger
  // decides (0x32d710-0x32d756): ORD - x for left (0x324d20), ORD + y for up
  // (0x324dc0), ORD - y for down (0x324e60).
  const inX = (t: Trigger) => !t.spawnTriggered && !t.touch;
  const facing = new Map<number, number>();
  for (const t of out) {
    if (t.id !== 2900 || !inX(t) || !propBool(t.props, P.ROTATE_CHANGE_CHANNEL)) continue;
    const ch = propInt(t.props, P.ROTATE_TARGET_CHANNEL, 0);
    if (!facing.has(ch)) facing.set(ch, objectDirection(t.props));
  }
  const key = (t: Trigger, dir: number) => Math.trunc(Math.fround(
    dir === 1 ? t.ord + Math.fround(t.y) : dir === 2 ? t.ord - Math.fround(t.y) : dir === 3 ? t.ord - Math.fround(t.x) : t.ord + Math.fround(t.x)));
  const by = (dir: number) => (a: Trigger, b: Trigger) => a.ord - b.ord || key(a, dir) - key(b, dir);
  out.sort(by(4));
  // the one list holds every channel's: a channel sorted another way keeps its slots
  for (const [ch, dir] of facing) {
    if (dir === 4) continue;
    const slots: number[] = [];
    out.forEach((t, i) => { if (t.channel === ch && inX(t)) slots.push(i); });
    const sorted = slots.map((i) => out[i]).sort(by(dir));
    slots.forEach((i, k) => { out[i] = sorted[k]; });
  }
  out.forEach((t, i) => { t.index = i; });
  return out;
}

/**
 * The way an object faces as `GameObject::getObjectDirection` has it (win
 * 0x19c520, from the orientation `0x19c2c0` works out): right as placed, the
 * rotation (key 6, truncated, mod 360) turning it clockwise and a flip in x
 * reversing it; any other angle reads as right. 1 up, 2 down, 3 left, 4 right.
 */
function objectDirection(props: Map<number, string>): number {
  const r = Math.trunc(propFloat(props, P.ROTATION, 0)) % 360, flip = propBool(props, P.FLIP_X);
  if (r === 0) return flip ? 3 : 4;
  if (Math.abs(r) === 180) return flip ? 4 : 3;
  if (r === 90 || r === -270) return flip ? 1 : 2;
  if (r === -90 || r === 270) return flip ? 2 : 1;
  return 4;
}

/**
 * The collision blocks (1816) of a level, in x order. Each carries the block
 * id a collision trigger names (key 80), whether it moves with its groups
 * (key 94), and its rect.
 */
export interface CollisionBlock {
  block: number;
  x: number;
  y: number;
  hw: number;
  hh: number;
  dynamic: boolean;
  groups: number[];
  /**
   * Degrees clockwise when the block has an oriented box (`[0x2e8]`), which is
   * when its rotation, truncated, is no multiple of 90 (win 0x1a1763-0x1a179f).
   */
  rot?: number;
}

export function buildCollisionBlocks(level: Level): CollisionBlock[] {
  const out: CollisionBlock[] = [];
  for (const o of level.objects) {
    if (o.id !== 1816) continue;
    const scale = propFloat(o.props, P.SCALE, 1);
    const sx = o.props.has(128) ? propFloat(o.props, 128, 1) : scale;
    const sy = o.props.has(129) ? propFloat(o.props, 129, 1) : scale;
    // the rect is the upright one, its sides swapped for a quarter turn
    // (`[0x390]`, set by `setRotation` 0x197f00-0x197f3e; 0x197795)
    const rot = propFloat(o.props, P.ROTATION, 0), side = Math.abs(rot) === 90 || Math.abs(rot) === 270;
    out.push({
      block: propInt(o.props, P.ITEM_ID, 0),
      x: o.x, y: o.y, hw: 15 * (side ? sy : sx), hh: 15 * (side ? sx : sy),
      dynamic: propBool(o.props, P.DYNAMIC_BLOCK),
      groups: parseGroups(o),
      rot: Math.trunc(rot) % 90 !== 0 ? rot : undefined,
    });
  }
  return out;
}

/** groups any move/alpha/toggle/rotate trigger can affect — these colliders must be dynamic */
export function movableGroups(triggers: Trigger[]): Set<number> {
  const s = new Set<number>();
  for (const t of triggers) {
    if (t.id === 901 || t.id === 1347 || t.id === 1814 || t.id === 1007 || t.id === 1049 || t.id === 1346 || t.id === 2067) {
      const g = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (g >= 0) s.add(g);
    }
    for (const a of t.keyframeAnims ?? []) s.add(a.target);
    for (const m of t.adv ?? []) s.add(m.g);
  }
  // a spawn remap hands a mover's target to another group
  for (const t of triggers) {
    const remap = t.id === 1268 ? spawnRemap(t.props) : undefined;
    if (remap) for (const [from, to] of remap) if (s.has(from)) s.add(to);
  }
  return s;
}

/**
 * Groups whose **positions** a trigger can change — move (901), rotate (1346)
 * and scale (2067), followed through spawn remaps. Unlike `movableGroups`
 * (collision), alpha and toggle do not count: they never move a sprite. The
 * scene indexes every sprite outside these by x.
 */
export function positionedGroups(triggers: Trigger[]): Set<number> {
  const s = new Set<number>();
  for (const t of triggers) {
    if (t.id === 901 || t.id === 1347 || t.id === 1814 || t.id === 1346 || t.id === 2067) {
      const g = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (g >= 0) s.add(g);
    }
    for (const a of t.keyframeAnims ?? []) s.add(a.target);
    for (const m of t.adv ?? []) s.add(m.g);
    // an area effect moves sprites too, so its targets must not be culled by their placed x
    if (t.id === 3006 || t.id === 3008) { const g = propInt(t.props, P.TARGET_GROUP_ID, -1); if (g >= 0) s.add(g); }
  }
  for (const t of triggers) {
    const remap = t.id === 1268 ? spawnRemap(t.props) : undefined;
    if (remap) for (const [from, to] of remap) if (s.has(from)) s.add(to);
  }
  return s;
}

function has22Changes(level: Level): boolean {
  const h = level.rawHeader ?? "";
  if (/(?:^|,)kA40,1(?:,|$)/.test(h)) return true;
  return level.mainLevelId !== undefined && (level.mainLevelId === 22 || /(?:^|,)kA22,1(?:,|$)/.test(h));
}

export function createRuntime(level: Level): TriggerRuntime {
  const rt: TriggerRuntime = {
    colors: new Map(), groups: new Map(), next: 0, tweens: [], pending: [], activated: new Set(), spawnGuard: new Set(), uid22: has22Changes(level), time: 0,
    channel: 0, flipped: new Set(), cursors: new Map(), rotations: [], gravityMods: [], camModes: [], timeWarp: 1, cameraStatic: null, viewStatic: null, viewStaticOther: null, endHit: false, controlsOff: [false, false], bgIndex: null, groundIndex: null, mgIndex: null, mgOffsetY: 0, camEdges: [0, 0, 0, 0], particleSpawns: [], areaTints: [], areaFx: [], advFollow: [], advPhys: new Map(), advTick: 0, eventListeners: new Map(), eventFired: new Map(), rng: (Date.now() ^ 0x5bd1e995) | 0, seq: new Map(), timers: new Map(), timeEvents: [], points: 0, yRing: { acc: 0, idx: 0, buf: new Array(200).fill(0) }, zoom: 1, camOffset: { x: 0, y: 0 }, camAngle: 0, camAngleTarget: 0, gradients: new Map(), shader: freshShaderState(), shaderZ: [1, 15], ghost: false, playerHidden: false, options: freshOptions(), bgEffectOff: false,
    playerColors: [{ r: 125, g: 255, b: 0 }, { r: 0, g: 255, b: 255 }],
    shake: { strength: 0, remaining: 0, interval: 0 }, pulses: [], pulseIndex: new Map(), groupPulseIndex: new Map(),
    items: new Map(), persistItems: new Set(), persistTimers: new Set(), counters: [], collisions: [], collidingPairs: new Set(), touchActions: [], touchHeld: false, teleports: [], songs: [], resets: [], jumpCut: [false, false], slideStop: [false, false], wantPairs: level.objects.some((o) => o.id === 3609), bgSpeed: null, mgSpeed: null, gameplayOffset: null,
    onDeath: [], touched: new Set(), animated: new Map(), animIds: new Map(),
  };
  resetRuntime(rt, level);
  return rt;
}

/** back to the level's start-of-attempt state */
export function resetRuntime(rt: TriggerRuntime, level: Level) {
  rt.colors.clear();
  rt.groups.clear();
  rt.groupsGen = (rt.groupsGen ?? 0) + 1;
  rt.tweens.length = 0;
  rt.pending.length = 0;
  rt.activated.clear();
  rt.spawnGuard.clear();
  rt.lastTriggerX = undefined;
  rt.next = 0;
  rt.channel = 0;
  rt.flipped.clear();
  rt.cursors.clear();
  rt.rotations.length = 0;
  rt.gravityMods.length = 0;
  rt.camModes.length = 0;
  rt.timeWarp = 1;
  rt.cameraStatic = null;
  rt.viewStatic = null;
  rt.viewStaticOther = null;
  rt.zoom = 1;
  rt.camOffset = { x: 0, y: 0 }; rt.camAngle = 0; rt.camAngleTarget = 0;
  rt.gradients = new Map();
  rt.shader = freshShaderState();
  rt.shaderZ = [1, 15];
  rt.endHit = false;
  rt.endBy = undefined;
  rt.ghost = false;
  rt.playerHidden = false;
  rt.options = freshOptions();
  rt.bgEffectOff = false;
  rt.controlsOff = [false, false];
  rt.bgIndex = null;
  rt.groundIndex = null;
  rt.mgIndex = null;
  rt.mgOffsetY = 0;
  rt.camEdges = [0, 0, 0, 0];
  rt.particleSpawns = [];
  rt.areaTints = [];
  rt.areaFx = [];
  rt.advFollow = []; rt.advPhys = new Map(); rt.advTick = 0;
  rt.eventListeners = new Map(); rt.eventFired = new Map();
  rt.seq.clear();
  for (const k of [...rt.timers.keys()]) if (!rt.persistTimers.has(k)) rt.timers.delete(k);
  rt.timeEvents = [];
  rt.points = 0;
  rt.yRing = { acc: 0, idx: 0, buf: new Array(200).fill(0) };
  rt.time = 0;
  rt.shake.strength = 0;
  rt.shake.remaining = 0;
  rt.shake.interval = 0;
  rt.pulses.length = 0;
  rt.pulseIndex.clear();
  rt.groupPulseIndex.clear();
  for (const k of [...rt.items.keys()]) if (!rt.persistItems.has(k)) rt.items.delete(k);
  rt.counters.length = 0;
  rt.collisions.length = 0;
  rt.bgSpeed = rt.mgSpeed = null;
  rt.touchActions = [];
  rt.touchHeld = false;
  rt.teleports = [];
  rt.songs = [];
  rt.resets = [];
  rt.jumpCut = [false, false];
  rt.slideStop = [false, false];
  rt.gameplayOffset = null;
  rt.collidingPairs.clear();
  rt.onDeath.length = 0;
  rt.touched.clear();
  rt.animated.clear();
  rt.animIds.clear();
  for (const [ch, c] of level.colors) {
    rt.colors.set(ch, {
      r: c.r, g: c.g, b: c.b, opacity: c.opacity, blending: c.blending,
      copyChannel: c.copyChannel, copyHSV: c.hsv, copyOpacity: c.copyOpacity,
    });
  }
}

/**
 * Overwrite `rt` with a copy of `snap`, in place.
 *
 * For practice checkpoints: the renderer and the collision world both hold this
 * exact runtime object, so a checkpoint restore cannot swap in a new one. The
 * contents are re-copied (not aliased) so the same snapshot can be restored any
 * number of times.
 */
export function restoreRuntime(rt: TriggerRuntime, snap: TriggerRuntime) {
  rt.colors.clear();
  for (const [k, v] of snap.colors) rt.colors.set(k, { ...v });
  rt.groups.clear();
  rt.groupsGen = (rt.groupsGen ?? 0) + 1;
  for (const [k, v] of snap.groups) rt.groups.set(k, { ...v });
  rt.tweens.length = 0;
  for (const w of snap.tweens) {
    rt.tweens.push(w.kind === "color"
      ? { ...w, from: { ...w.from }, to: { ...w.to } } : { ...w });
  }
  rt.pending.length = 0;
  for (const p of snap.pending) rt.pending.push({ ...p });
  rt.activated.clear();
  for (const i of snap.activated) rt.activated.add(i);
  rt.spawnGuard.clear();
  for (const k of snap.spawnGuard) rt.spawnGuard.add(k);
  rt.lastTriggerX = snap.lastTriggerX;
  rt.next = snap.next;
  rt.channel = snap.channel;
  rt.flipped = new Set(snap.flipped);
  rt.cursors = new Map(snap.cursors);
  rt.rotations.length = 0;
  rt.gravityMods.length = 0;
  rt.camModes.length = 0;
  for (const r of snap.rotations) rt.rotations.push({ ...r });
  rt.timeWarp = snap.timeWarp;
  rt.cameraStatic = snap.cameraStatic && { ...snap.cameraStatic };
  rt.viewStatic = snap.viewStatic && { ...snap.viewStatic };
  rt.viewStaticOther = snap.viewStaticOther && { ...snap.viewStaticOther };
  rt.zoom = snap.zoom;
  rt.camOffset = { ...snap.camOffset }; rt.camAngle = snap.camAngle; rt.camAngleTarget = snap.camAngleTarget;
  rt.gradients = new Map(snap.gradients);
  rt.shader = { ...snap.shader };
  rt.shaderZ = [...snap.shaderZ];
  rt.endHit = snap.endHit;
  if (!snap.endHit) rt.endBy = undefined;
  rt.ghost = snap.ghost;
  rt.playerHidden = snap.playerHidden;
  rt.options = { ...snap.options };
  rt.bgEffectOff = snap.bgEffectOff;
  rt.controlsOff = [...snap.controlsOff];
  rt.bgIndex = snap.bgIndex;
  rt.groundIndex = snap.groundIndex;
  rt.mgIndex = snap.mgIndex;
  rt.mgOffsetY = snap.mgOffsetY;
  rt.camEdges = [...snap.camEdges];
  rt.particleSpawns = [];
  rt.areaTints = snap.areaTints.map((a) => ({ ...a }));
  rt.areaFx = snap.areaFx.slice();
  rt.advFollow = snap.advFollow.map((a) => ({ ...a, hist: a.hist.slice() }));
  rt.advPhys = new Map([...snap.advPhys].map(([k, v]) => [k, { ...v }]));
  rt.advTick = snap.advTick;
  rt.eventListeners = new Map([...snap.eventListeners].map(([k, v]) => [k, v.slice()]));
  rt.eventFired = new Map(snap.eventFired);
  rt.rng = snap.rng;
  rt.timers = new Map([...snap.timers].map(([k, v]) => [k, { ...v }]));
  rt.persistItems = new Set(snap.persistItems);
  rt.persistTimers = new Set(snap.persistTimers);
  rt.timeEvents = snap.timeEvents.map((e) => ({ ...e }));
  rt.points = snap.points;
  rt.yRing = { ...snap.yRing, buf: snap.yRing.buf.slice() };
  rt.seq = new Map([...snap.seq].map(([k, v]) => [k, { ...v }]));
  rt.time = snap.time;
  rt.shake.strength = snap.shake.strength;
  rt.shake.interval = snap.shake.interval;
  rt.shake.remaining = snap.shake.remaining;
  rt.pulses.length = 0;
  for (const p of snap.pulses) rt.pulses.push({ ...p });
  // the lookups are derived: a restored `pulses` must not leave a stale index
  reindexPulses(rt);
  rt.items.clear();
  for (const [k, v] of snap.items) rt.items.set(k, v);
  rt.counters.length = 0;
  for (const c of snap.counters) rt.counters.push({ ...c });
  rt.collisions.length = 0;
  for (const c of snap.collisions) rt.collisions.push({ ...c });
  rt.collidingPairs.clear();
  for (const k of snap.collidingPairs) rt.collidingPairs.add(k);
  rt.touchActions = snap.touchActions.map((a) => ({ ...a }));
  rt.touchHeld = snap.touchHeld;
  rt.jumpCut = [...snap.jumpCut];
  rt.slideStop = [...snap.slideStop];
  rt.bgSpeed = snap.bgSpeed && [...snap.bgSpeed];
  rt.mgSpeed = snap.mgSpeed && [...snap.mgSpeed];
  rt.gameplayOffset = snap.gameplayOffset && { ...snap.gameplayOffset };
  rt.onDeath.length = 0;
  for (const d of snap.onDeath) rt.onDeath.push({ ...d });
  rt.touched.clear();
  for (const i of snap.touched) rt.touched.add(i);
  rt.animated.clear();
  for (const [k, v] of snap.animated) rt.animated.set(k, v);
  rt.animIds = new Map(snap.animIds);
}

/** deep copy so an autopilot branch cannot write into its parent's state */
export function cloneRuntime(rt: TriggerRuntime): TriggerRuntime {
  const colors = new Map<number, ColorState>();
  for (const [k, v] of rt.colors) colors.set(k, { ...v });
  const groups = new Map<number, GroupState>();
  for (const [k, v] of rt.groups) groups.set(k, { ...v });
  const out: TriggerRuntime = {
    colors, groups, lastTriggerX: rt.lastTriggerX, next: rt.next, time: rt.time,
    channel: rt.channel, flipped: new Set(rt.flipped), cursors: new Map(rt.cursors), playerSideways: rt.playerSideways,
    rotations: rt.rotations.map((r) => ({ ...r })), gravityMods: [], camModes: [], timeWarp: rt.timeWarp,
    cameraStatic: rt.cameraStatic && { ...rt.cameraStatic }, viewStatic: rt.viewStatic && { ...rt.viewStatic }, viewStaticOther: rt.viewStaticOther && { ...rt.viewStaticOther }, endHit: rt.endHit, endBy: rt.endBy, ghost: rt.ghost, playerHidden: rt.playerHidden, options: { ...rt.options }, bgEffectOff: rt.bgEffectOff, controlsOff: [...rt.controlsOff], bgIndex: rt.bgIndex, groundIndex: rt.groundIndex, mgIndex: rt.mgIndex, mgOffsetY: rt.mgOffsetY, camEdges: [...rt.camEdges], particleSpawns: [], areaTints: rt.areaTints.map((a) => ({ ...a })), areaFx: rt.areaFx.slice(), rng: rt.rng, timers: new Map([...rt.timers].map(([k, v]) => [k, { ...v }])), timeEvents: rt.timeEvents.map((e) => ({ ...e })), points: rt.points, yRing: { ...rt.yRing, buf: rt.yRing.buf.slice() }, seq: new Map([...rt.seq].map(([k, v]) => [k, { ...v }])), zoom: rt.zoom,
    camOffset: { ...rt.camOffset }, camAngle: rt.camAngle, camAngleTarget: rt.camAngleTarget,
    gradients: new Map(rt.gradients),
    shader: { ...rt.shader },
    shaderZ: [...rt.shaderZ],
    playerColors: rt.playerColors,
    shake: { ...rt.shake },
    tweens: rt.tweens.map((w) => (w.kind === "color"
      ? { ...w, from: { ...w.from }, to: { ...w.to } } : { ...w })),
    pending: rt.pending.map((p) => ({ ...p })),
    activated: new Set(rt.activated), spawnGuard: new Set(rt.spawnGuard), uid22: rt.uid22,
    pulses: rt.pulses.map((p) => ({ ...p })),
    pulseIndex: new Map(),
    groupPulseIndex: new Map(),
    items: new Map(rt.items), persistItems: new Set(rt.persistItems), persistTimers: new Set(rt.persistTimers),
    counters: rt.counters.map((c) => ({ ...c })),
    collisions: rt.collisions.map((c) => ({ ...c })),
    collidingPairs: new Set(rt.collidingPairs), touchActions: rt.touchActions.map((a) => ({ ...a })), touchHeld: rt.touchHeld, teleports: [], songs: [], resets: [], jumpCut: [...rt.jumpCut], slideStop: [...rt.slideStop], wantPairs: rt.wantPairs, bgSpeed: rt.bgSpeed && [...rt.bgSpeed], mgSpeed: rt.mgSpeed && [...rt.mgSpeed], gameplayOffset: rt.gameplayOffset && { ...rt.gameplayOffset },
    onDeath: rt.onDeath.map((d) => ({ ...d })),
    touched: new Set(rt.touched),
    animated: new Map(rt.animated), animIds: new Map(rt.animIds),
    advFollow: rt.advFollow.map((x) => ({ ...x, hist: x.hist.slice() })),
    advPhys: new Map([...rt.advPhys].map(([k, v]) => [k, { ...v }])), advTick: rt.advTick,
    eventListeners: new Map([...rt.eventListeners].map(([k, v]) => [k, v.slice()])), eventFired: new Map(rt.eventFired),
  };
  // the copies above, not the originals, are what the clone resolves against
  reindexPulses(out);
  return out;
}

/** `orbitGroupsInto`'s answer: the same fields `orbitGroups` returns, reused from call to call */
export const ORBIT = { x: 0, y: 0, rot: 0, face: 0, dx: 0, dy: 0 };
/**
 * `orbitGroups` for a loop over thousands of sprites: the answer goes into
 * `ORBIT` and nothing is made. The plain case (at most one turning group) is
 * worked here with the same sums in the same order; nested turns go through
 * `orbitGroups` itself.
 */
export function orbitGroupsInto(rt: TriggerRuntime, groups: readonly number[], x: number, y: number): void {
  let dx = 0, dy = 0, rot = 0, cx = 0, cy = 0, lockRot = false, turning = 0;
  for (let i = 0; i < groups.length; i++) {
    const s = groupState(rt, groups[i]);
    dx += s.dx; dy += s.dy;
    if (s.rot) { rot += s.rot; cx = s.cx; cy = s.cy; lockRot = s.lockRot; turning++; }
  }
  if (turning < 2) {
    if (rot) {
      const ca = Math.cos(rot), sa = Math.sin(rot), px = x - cx, py = y - cy;
      x = cx + px * ca - py * sa;
      y = cy + px * sa + py * ca;
    }
    ORBIT.x = x; ORBIT.y = y; ORBIT.rot = rot; ORBIT.face = lockRot ? 0 : rot; ORBIT.dx = dx; ORBIT.dy = dy;
    return;
  }
  const o = orbitGroups(rt, groups, x, y);
  ORBIT.x = o.x; ORBIT.y = o.y; ORBIT.rot = o.rot; ORBIT.face = o.face; ORBIT.dx = o.dx; ORBIT.dy = o.dy;
}

/**
 * Where a point of an object in `groups` is turned to by the groups' centred
 * rotations, and what is left of their moves to add on top.
 *
 * The game turns each object a step at a time about the pivot object's
 * **current** position (win 0x22b940-0x22c04b). When the pivot rides with
 * another of the object's groups — ReTraY's chain link swings about its ball
 * while the whole crane, ball included, swings about the top — those steps
 * add up to the inner group's whole turn about the pivot where it was placed,
 * followed by the outer group's. So the rotating groups apply innermost first
 * (a group before any group its pivot belongs to), each followed by its own
 * move. One rotating group is the plain case: turn, then all the moves.
 * APPROXIMATION: a pivot moved by groups the object is not in stays put.
 */
export function orbitGroups(
  rt: TriggerRuntime, groups: readonly number[], x: number, y: number,
): { x: number; y: number; rot: number; face: number; dx: number; dy: number } {
  let dx = 0, dy = 0, rot = 0, cx = 0, cy = 0, lockRot = false, turning = 0;
  for (const g of groups) {
    const s = groupState(rt, g);
    dx += s.dx; dy += s.dy;
    if (s.rot) { rot += s.rot; cx = s.cx; cy = s.cy; lockRot = s.lockRot; turning++; }
  }
  if (turning < 2) {
    if (rot) {
      const ca = Math.cos(rot), sa = Math.sin(rot), px = x - cx, py = y - cy;
      x = cx + px * ca - py * sa;
      y = cy + px * sa + py * ca;
    }
    return { x, y, rot, face: lockRot ? 0 : rot, dx, dy };
  }
  const left = groups.filter((g) => groupState(rt, g).rot !== 0);
  let face = 0;
  dx = 0; dy = 0;
  for (const g of groups) { const s = groupState(rt, g); if (!s.rot) { dx += s.dx; dy += s.dy; } }
  while (left.length) {
    let i = left.findIndex((g) => !left.some((f) => f !== g && groupState(rt, f).pivotGroups?.includes(g)));
    if (i < 0) i = 0;
    const s = groupState(rt, left.splice(i, 1)[0]);
    const ca = Math.cos(s.rot), sa = Math.sin(s.rot), px = x - s.cx, py = y - s.cy;
    x = s.cx + px * ca - py * sa + s.dx;
    y = s.cy + px * sa + py * ca + s.dy;
    if (!s.lockRot) face += s.rot;
  }
  return { x, y, rot, face, dx, dy };
}

export function groupState(rt: TriggerRuntime, group: number): GroupState {
  let s = rt.groups.get(group);
  if (!s) {
    rt.groups.set(group, (s = {
      dx: 0, dy: 0, alpha: 1, enabled: true, rot: 0, cx: 0, cy: 0, lockRot: false, spin: 0,
      sx: 1, sy: 1, scx: 0, scy: 0, scaleOwn: false,
    }));
  }
  return s;
}

function colorState(rt: TriggerRuntime, ch: number): ColorState {
  let c = rt.colors.get(ch);
  if (!c) {
    rt.colors.set(ch, (c = {
      // the player colours blend by default (see `playerChannel`)
      r: 255, g: 255, b: 255, opacity: 1, blending: ch === 1005 || ch === 1006,
      copyChannel: 0, copyHSV: NO_HSV, copyOpacity: false,
    }));
  }
  return c;
}

/**
 * `PulseEffectAction::valueForDelta` (m1 0x273a74) — 0..1, and strictly linear.
 * The `t < fadeIn` test is a strict compare, so a zero fade-in starts at full
 * strength rather than dividing zero by zero.
 */
export function pulseValue(t: number, fadeIn: number, hold: number, fadeOut: number): number {
  if (t < fadeIn) return t / fadeIn;
  if (fadeIn + hold >= t) return 1;
  if (fadeOut <= 0) return 0;
  return 1 - (t - fadeIn - hold) / fadeOut;
}

export function pulseDuration(p: Pulse): number {
  return p.fadeIn + p.hold + p.fadeOut;
}

/**
 * `GJEffectManager::getMixedColor` (m1 0x28475c) — `a * ratio + b * (1 - ratio)`,
 * clamped to 0..255 and **truncated**, so `a` is the colour the ratio favours.
 */
function mixChannel(a: number, b: number, ratio: number): number {
  return Math.trunc(Math.max(0, Math.min(255, a * ratio + b * (1 - ratio))));
}

/** a copy chain longer than this is a cycle; stop and use what we have */
const MAX_COPY_DEPTH = 8;

/**
 * Rebuild `pulseIndex` / `groupPulseIndex` from `pulses`.
 *
 * Called wherever `rt.pulses` changes — a pulse firing, one expiring, a
 * snapshot being restored, a clone being made. It is O(pulses) once per
 * change, which is the whole point: the alternative is the O(visible objects ×
 * live pulses) scan that made Deadlocked 46 % slower per frame than it needs
 * to be (G1), since every sprite of every object resolved its colour that way
 * once a frame. Fingerdash has 652 pulses live over its course and Deadlocked
 * 173 against ~20-27 k objects.
 */
export function reindexPulses(rt: TriggerRuntime) {
  rt.pulseIndex.clear();
  rt.groupPulseIndex.clear();
  for (const p of rt.pulses) {
    const m = p.isGroup ? rt.groupPulseIndex : rt.pulseIndex;
    let l = m.get(p.target);
    if (!l) m.set(p.target, (l = []));
    l.push(p);
  }
}

/**
 * The colour to actually draw a channel with, following its copy source.
 *
 * `activeColorForIndex` (m1 0x278138) resolves 0 and 1011 to white and 1010 to
 * black before it looks a channel up at all, so those three are answered here
 * too. Everything else follows `copyChannel` — live, because the source is
 * still being animated by its own triggers — and the channel's newest live
 * pulse then lays over the result.
 *
 * Channel pulses do not stack. `GJEffectManager`'s pass over
 * `m_pulseEffectVector` (win 0x261510) gives every pulse the channel's
 * *unpulsed* colour (the action's +0x147, 0x2615ca) and writes the result to a
 * scratch field (+0x150, 0x261635); the scratch is copied back only after the
 * whole vector has run (0x2616d0). So of several pulses on one channel the
 * last in the vector decides alone, even while it has barely faded in. Group
 * pulses are different: `colorForGroupID` feeds each one the previous result.
 */
export function resolveColor(rt: TriggerRuntime, ch: number): ColorState {
  const base = resolveChannel(rt, ch);
  const list = rt.pulseIndex.get(ch);
  if (!list) return base;
  const p = list[list.length - 1];
  const v = pulseValue(p.t, p.fadeIn, p.hold, p.fadeOut);
  if (v <= 0) return base;
  // a copy: `base` is the live channel state the tweens write to
  const out = { ...base };
  const to = pulseColor(rt, p, out, v);
  out.r = mixChannel(to.r, out.r, v);
  out.g = mixChannel(to.g, out.g, v);
  out.b = mixChannel(to.b, out.b, v);
  return out;
}

/**
 * The colour a pulse lays over `under`: an HSV-mode pulse bends what is already
 * there, a copy pulse takes another channel's colour, and otherwise it is the
 * trigger's own RGB. `amount` is the pulse's current strength (`pulseValue`).
 */
export function pulseColor(
  rt: TriggerRuntime, p: Pulse, under: { r: number; g: number; b: number }, amount = 1,
): { r: number; g: number; b: number } {
  const hsv = p.hsv && p.legacyHSV ? scaledHSV(p.hsv, amount) : p.hsv;
  if (p.copyChannel) {
    const src = resolveChannel(rt, p.copyChannel);
    return hsv ? transformColor(src, hsv) : { r: src.r, g: src.g, b: src.b };
  }
  if (hsv) return transformColor(under, hsv);
  return { r: p.r, g: p.g, b: p.b };
}

/**
 * Legacy HSV (key 210, `m_legacyHSV`): before the usual blend by the pulse's
 * strength `f`, the shift itself is scaled by `f` — hue times `f`, saturation
 * and brightness `x·f + (1 − f)`, or just `x·f` when absolute
 * (`colorForPulseEffect` win 0x261996-0x2619fe; at `f` = 1 exactly the shift is
 * used as it is, 0x26192d).
 */
export function scaledHSV(hsv: HSV, f: number): HSV {
  if (f === 1) return hsv;
  return {
    ...hsv,
    h: Math.fround(hsv.h * f),
    s: Math.fround(hsv.sAbsolute ? hsv.s * f : hsv.s * f + (1 - f)),
    v: Math.fround(hsv.vAbsolute ? hsv.v * f : hsv.v * f + (1 - f)),
  };
}

/**
 * `applyGroupPulses`' work list, reused so a per-sprite call allocates nothing.
 * A group pulse never resolves another colour (see `pulseColor`), so this
 * function cannot re-enter itself.
 */
const GROUP_HITS: Pulse[] = [];

/**
 * Whether the one colour of a single-colour object whose art is detail-typed
 * counts as its detail colour — what Main Only / Detail Only pulses go by.
 * `GameObject::getRelativeSpriteColor` (win 0x1a1ab0), kept in +0x416 by
 * `setupCustomSprites` (0x1c2222) and read by `colorForMode` (0x1a205b): it
 * does, unless the object's Custom Colour Type (key 497, `m_customColorType`
 * +0x418) is 1, "Base".
 * APPROXIMATION: with the type left at 0 the game asks a per-object flag
 * (+0x514, set for a few ids in `customSetup`) that is not ported; those ids
 * are taken as detail.
 */
export function soleColourIsDetail(props: Map<number, string>): boolean {
  return propInt(props, 497, 0) !== 1;
}

/**
 * Every live group pulse laid over a colour, in 0..255.
 *
 * `mainOnly` (key 65) and `detailOnly` (key 66) choose which of an object's two
 * sprites a pulse reaches, so the caller says which one it is drawing. A pulse
 * aimed at a *colour channel* never applies here even when the numbers match:
 * groups and channels are separate id spaces.
 */
export function applyGroupPulses(
  rt: TriggerRuntime, groups: number[], detail: boolean,
  c: { r: number; g: number; b: number },
): { r: number; g: number; b: number } {
  if (!rt.pulses.length || !groups.length) return c;
  // The object's pulses, gathered from the per-group lookup and put back into
  // `rt.pulses` order (`seq`) — an object in two pulsed groups has to mix them
  // in the order the game applies them, not in group order.
  let n = 0;
  for (const g of groups) {
    const l = rt.groupPulseIndex.get(g);
    if (!l) continue;
    for (const p of l) {
      // a group id repeated in the object's list must not apply the pulse twice
      let dup = false;
      for (let k = 0; k < n; k++) if (GROUP_HITS[k] === p) { dup = true; break; }
      if (dup) continue;
      let k = n;
      while (k > 0 && GROUP_HITS[k - 1].seq > p.seq) { GROUP_HITS[k] = GROUP_HITS[k - 1]; k--; }
      GROUP_HITS[k] = p;
      n++;
    }
  }
  let out = c;
  for (let i = 0; i < n; i++) {
    const p = GROUP_HITS[i];
    if (p.mainOnly && detail) continue;
    if (p.detailOnly && !detail) continue;
    const v = pulseValue(p.t, p.fadeIn, p.hold, p.fadeOut);
    if (v <= 0) continue;
    if (out === c) out = { ...c };
    const to = pulseColor(rt, p, out, v);
    out.r = mixChannel(to.r, out.r, v);
    out.g = mixChannel(to.g, out.g, v);
    out.b = mixChannel(to.b, out.b, v);
  }
  return out;
}

/**
 * 1005 and 1006 are the player's own colours 1 and 2
 * (`GJEffectManager::activeColorForIndex`, m1 0x278138, answers them from the
 * game manager's icon colours, not the colour table): Theory of Everything's
 * floor half-wheels and orb rings default to 1006 and are magenta in a 2.2
 * playthrough whose colour 2 is magenta, white in the 2026-09-29 native
 * capture whose colour 2 was white — and white here, while the port left 1006
 * to the table, whatever the kit said.
 */
function playerChannel(rt: TriggerRuntime, ch: number): ColorState {
  const self = colorState(rt, ch);
  // `activeColorForIndex` answers 1010 (Black) and 1011 (White) before any
  // table lookup, so a header entry or colour trigger on them changes
  // nothing — and a channel copying them copies the fixed colour
  if (ch === 1010 || ch === 1011) {
    const v = ch === 1010 ? 0 : 255;
    return self.r === v && self.g === v && self.b === v ? self : { ...self, r: v, g: v, b: v };
  }
  if (ch !== 1005 && ch !== 1006) return self;
  const pc = rt.playerColors[ch - 1005];
  // …and they **blend** (additive batch) by default:
  // Hexagon Force 45% in a 4K 2.2 recording (YouTube 2htgtTtviZw, the same
  // green/cyan kit as the port's default) has the 1005 pillar stripes (451)
  // at (106–123, 252, 180) over a (0, 80, 180) background — background +
  // (125, 255, 0) clamped, i.e. added, not laid over (which gives the lime the
  // port drew).
  // (`colorState` starts 1005/1006 blending; a trigger that sets them wins)
  return { ...self, r: pc.r, g: pc.g, b: pc.b };
}

/** the channel's own colour, following its copy source but ignoring pulses */
function resolveChannel(rt: TriggerRuntime, ch: number): ColorState {
  // LBG is recomputed from BG and player colour 1 every frame (`lightBgColor`)
  if (ch === 1007) {
    const self = colorState(rt, ch);
    return { ...self, ...lightBgColor(resolveChannel(rt, 1000), rt.playerColors[0]) };
  }
  const self = playerChannel(rt, ch);
  let src = self;
  // most channels copy nothing; and the chain is at most MAX_COPY_DEPTH long,
  // so a scan of the channels visited replaces a per-call Set
  if (!self.copyChannel) return self;
  const seen: number[] = [ch];
  for (let i = 0; i < MAX_COPY_DEPTH && src.copyChannel; i++) {
    if (seen.includes(src.copyChannel)) break;
    seen.push(src.copyChannel);
    src = playerChannel(rt, src.copyChannel);
  }
  if (src === self) return self;
  const t = transformColor(src, self.copyHSV);
  return {
    r: t.r, g: t.g, b: t.b,
    // `copyOpacity` is its own argument to updateColor, separate from the
    // colour, so it is the only thing a copy takes beyond the RGB
    opacity: self.copyOpacity ? src.opacity : self.opacity,
    blending: self.blending,
    copyChannel: self.copyChannel, copyHSV: self.copyHSV, copyOpacity: self.copyOpacity,
  };
}

/** set a channel now, or tween it over `dur`, replacing any tween in flight */
function applyColor(
  rt: TriggerRuntime, ch: number, to: ColorState, dur: number, ease: Eased,
) {
  const cur = colorState(rt, ch);
  // a later trigger on the same channel replaces the one in flight — an
  // instant one too: Fingerdash x=13521 snaps the background red while the
  // 8 s fade from x=11055 is still running, and the old fade must not go on
  // writing over it (the native 50% frame is red, the port's was purple)
  rt.tweens = rt.tweens.filter((w) => !(w.kind === "color" && w.ch === ch));
  if (dur <= 0) {
    Object.assign(cur, to);
    return;
  }
  // APPROXIMATION: the copy *routing* is not a colour, so it takes effect at
  // once rather than at the end of the fade. Of the 17 copy-setting triggers in
  // the 22 levels, 13 have no duration at all and the rest are under 0.5 s.
  cur.copyChannel = to.copyChannel;
  cur.copyHSV = to.copyHSV;
  cur.copyOpacity = to.copyOpacity;
  // the blending goes onto the channel's action at once (`updateColor` win
  // 0x223a16 writes it before the first step), not at the end of the fade
  cur.blending = to.blending;
  rt.tweens.push({ kind: "color", ch, from: { ...cur }, to, t: 0, dur, ...ease });
}

/** key 30 / key 85 off a trigger; the rate guard lives in `easedValue` */
function easing(t: Trigger): Eased {
  return {
    ease: propInt(t.props, P.EASING, 0),
    rate: propFloat(t.props, P.EASING_RATE, 0),
    src: t.groups.length ? t.groups : undefined,
    ctl: propInt(t.props, 534, 0) || undefined,
  };
}

/**
 * `GJBaseGameLayer::toggleGroupTriggered` (m1 `0x11179c`): enable or disable
 * the group, and — only when enabling — spawn it as well (+48..104 tail-calls
 * `spawnGroup`). Every trigger whose editor has an "activate group" checkbox
 * goes through this: count, instant count, collision, on death, and the
 * custom ring. The plain toggle trigger (1049) does **not** — `triggerObject`
 * +1820 tail-calls the bare `toggleGroup`.
 */
function toggleGroupTriggered(rt: TriggerRuntime, group: number, activate: boolean, remap?: ReadonlyMap<number, number>) {
  if (group <= 0) return;
  groupState(rt, group).enabled = activate;
  if (activate) spawnNow(rt, { group, remap });
}

/**
 * A player's button went down or up: run the Touch triggers armed so far
 * (`GJEffectManager::playerButton`, win 0x262190). A release only reaches the
 * hold-mode ones. "Dual mode" ones ignore player 1; control 1 is player 1
 * only, 2 player 2 only. The group is toggled — or, by type, switched on /
 * off (in hold mode: on while held / off while held).
 */
export function playerButton(rt: TriggerRuntime, down: boolean, player1: boolean) {
  for (const a of rt.touchActions) {
    if (a.dual && player1) continue;
    if (a.control === 1 ? !player1 : a.control === 2 ? player1 : a.control !== 0) continue;
    if (!down && !a.hold) continue;
    let on = !groupState(rt, a.group).enabled;
    if (a.hold) { if (a.type !== 0) on = a.type === 1 ? down : !down; }
    else if (a.type !== 0) on = a.type === 1;
    toggleGroupTriggered(rt, a.group, on);
  }
}

/** a value rounded to 3 decimals, half away from zero (the binary's `* 1000`, `frinta`, `/ 1000`) */
function roundThousandth(v: number): number {
  // in float32, as the game does it: `roundf(m * 1000.0f) / 1000.0f` (win
  // 0x234279-0x234312), m being the trigger's float field
  const x = Math.fround(Math.fround(v) * 1000);
  return Math.fround(Math.sign(x) * Math.round(Math.abs(x)) / 1000);
}

/** the item operators: 1 add, 2 sub, 3 mul, 4 div (a zero divisor gives 0) */
function applyItemOp(a: number, b: number, op: number): number {
  switch (op) {
    case 1: return a + b;
    case 2: return a - b;
    case 3: return a * b;
    case 4: return b === 0 ? 0 : a / b;
    default: return 0;
  }
}

/** `GJEffectManager::countForItem` (m1 `0x281adc`) */
export function itemCount(rt: TriggerRuntime, item: number): number {
  return rt.items.get(item) ?? 0;
}

/**
 * `GJEffectManager::updateCountForItem` (m1 `0x281c48`): store the value, then
 * fire every count listener on that item whose target the value has just
 * crossed (+976..1008 — `prev < target <= now`, or the same downwards), and
 * drop the ones that are not multi-activate (+1036..1192).
 */
export function setItemCount(rt: TriggerRuntime, item: number, count: number) {
  rt.items.set(item, count);
  const fired: CountListener[] = [];
  rt.counters = rt.counters.filter((c) => {
    if (c.item !== item) return true;
    // a paused listener keeps counting from where the item is, but does not fire
    if (c.paused) { c.prev = count; return true; }
    const prev = c.prev;
    c.prev = count;
    const crossed = (prev < c.target && c.target <= count)
      || (prev > c.target && c.target >= count);
    if (!crossed) return true;
    fired.push(c);
    return c.multi;
  });
  for (const c of fired) toggleGroupTriggered(rt, c.group, c.activate, c.remap);
}

/**
 * A collectible (object type 30) was picked up: `EffectGameObject::triggerObject`
 * win 0x4a5f77-0x4a6135. Three independent parts, by the object's own flags
 * (`customObjectSetup` 0x4a8df3-0x4a8f51):
 * - pickup item (key 381, or legacy key 79 = 1): item key 80, kept in 0..9999,
 *   goes up by exactly one — down with key 78. Key 77 is not read.
 * - toggle trigger (key 382, or legacy key 79 = 2): `toggleGroupTriggered` on
 *   group 51 with key 56.
 * - points (key 383): added to the level's points.
 */
export function collectPickup(rt: TriggerRuntime, props: Map<number, string>) {
  let pickup = propBool(props, 381), toggle = propBool(props, 382);
  if (props.has(79)) {
    const legacy = propInt(props, 79, 0);
    pickup = legacy === 1;
    if (legacy === 2) toggle = true;
  }
  if (pickup) {
    const item = Math.min(9999, Math.max(0, propInt(props, P.ITEM_ID, 0)));
    addItemCount(rt, item, propBool(props, P.SUBTRACT_COUNT) ? -1 : 1);
  }
  if (toggle) toggleGroupTriggered(rt, propInt(props, P.TARGET_GROUP_ID, 0), propBool(props, P.ACTIVATE_GROUP));
  const points = propInt(props, 383, 0);
  if (points) rt.points += points;
}

/** `GJEffectManager::addCountToItem` (m1 `0x281bd4`) */
export function addItemCount(rt: TriggerRuntime, item: number, delta: number) {
  setItemCount(rt, item, itemCount(rt, item) + delta);
}

/**
 * The player died: every on-death trigger armed so far fires
 * (`EffectGameObject::triggerObject` +388 for id 1812 is the ordinary
 * activate-group path; arming is what passing the trigger does).
 */
export function fireOnDeath(rt: TriggerRuntime) {
  for (const d of rt.onDeath) toggleGroupTriggered(rt, d.group, d.activate);
}

/**
 * `GJBaseGameLayer::activateCustomRing` (m1 `0x10b030`), reached from
 * `PlayerObject::ringJump` +632 for a `CustomRing` (type 36, id 1594): with
 * key 504 it only spawns the target group, otherwise it toggles-and-spawns it.
 * The ring gives the player no velocity at all.
 */
export function activateCustomRing(rt: TriggerRuntime, props: Map<number, string>) {
  const group = propInt(props, P.TARGET_GROUP_ID, -1);
  if (group < 0) return;
  if (propBool(props, P.RING_SPAWN_ONLY)) spawnNow(rt, { group });
  else toggleGroupTriggered(rt, group, propBool(props, P.ACTIVATE_GROUP));
}

/**
 * Collision blocks A and B are overlapping (or, with key 93, have stopped):
 * fire every matching registration. `GJEffectManager::handleObjectCollision`
 * (m1 `0x279cb4`) walks the registered triggers and calls the delegate's
 * `toggleGroupTriggered` for each whose pair and exit flag match.
 */
export function handleBlockCollision(
  rt: TriggerRuntime, a: number, b: number, onExit: boolean,
) {
  for (const c of rt.collisions) {
    if (c.onExit !== onExit || c.paused) continue;
    if ((c.a === a && c.b === b) || (c.a === b && c.b === a)) {
      toggleGroupTriggered(rt, c.group, c.activate, c.remap);
    }
  }
}

/**
 * `TriggerControlGameObject::triggerObject` (m1 `0x19eb18`) with command 0:
 * stop everything the triggers of `group` started —
 * `GJBaseGameLayer::controlTriggersInGroup` (`0x10b0e4`) walks that group and
 * calls `GJEffectManager::controlActionsForTrigger` on each. In this port a
 * tween or a pending spawn remembers the groups of the trigger that made it,
 * which is the same relation.
 */
/**
 * `GJActionCommand`, key 580 of a Stop trigger: what it does to the actions
 * it addresses (`GJEffectManager::controlActionsForTrigger`, win 0x25e3b0 —
 * command 0 removes or finishes the action, 1 sets its paused flag, 2 clears it).
 */
const CMD_STOP = 0, CMD_PAUSE = 1, CMD_RESUME = 2;

/**
 * `TriggerControlGameObject::triggerObject` (win 0x4c3320): with key 535 the
 * target (key 51) is a **control id** and goes to `controlTriggersWithControlID`
 * (0x21e720), which reaches every action whose trigger carries that id in key
 * 534; otherwise it is a group and goes to `controlTriggersInGroup` (0x21e190),
 * which reaches the actions started by the triggers *in* that group. Either way
 * moves, rotations, scales, colour fades, alpha fades, pulses and waiting
 * spawns are all addressed (the id switch at 0x25e3f3-0x25e487).
 */
function controlActions(rt: TriggerRuntime, target: number, byControlId: boolean, cmd: number) {
  const hit = (a: { src?: number[]; ctl?: number }) => byControlId ? a.ctl === target : !!a.src?.includes(target);
  if (cmd === CMD_STOP) {
    rt.tweens = rt.tweens.filter((w) => !hit(w));
    rt.pending = rt.pending.filter((p) => !hit(p));
    const live = rt.pulses.filter((p) => !hit(p));
    if (live.length !== rt.pulses.length) { rt.pulses = live; reindexPulses(rt); }
    if (!byControlId) rt.stopped?.push(target);
    // listeners and area effects are ended the same way (the list walks at
    // 0x25e559 and `controlAreaEffect`, 0x2279f0, called per trigger at 0x21e346)
    rt.counters = rt.counters.filter((c) => !hit(c));
    rt.collisions = rt.collisions.filter((c) => !hit(c));
    for (const [key, list] of rt.eventListeners) {
      const live = list.filter((l) => !hit(l));
      if (live.length !== list.length) rt.eventListeners.set(key, live);
    }
    rt.areaFx = rt.areaFx.filter((e) => !(byControlId ? e.ctl === target : e.srcGroups.includes(target)));
    return;
  }
  if (cmd !== CMD_PAUSE && cmd !== CMD_RESUME) return;
  const paused = cmd === CMD_PAUSE ? true : undefined;
  for (const w of rt.tweens) if (hit(w)) w.paused = paused;
  for (const p of rt.pending) if (hit(p)) p.paused = paused;
  for (const p of rt.pulses) if (hit(p)) p.paused = paused;
  for (const c of rt.counters) if (hit(c)) c.paused = paused;
  for (const c of rt.collisions) if (hit(c)) c.paused = paused;
  for (const list of rt.eventListeners.values()) for (const l of list) if (hit(l)) l.paused = paused;
}

function lockModifier(props: Map<number, string>, key: number): number {
  const v = propFloat(props, key, 0);
  return v === 0 ? 1 : v;
}

/** run one trigger now */
function fire(rt: TriggerRuntime, t: Trigger, playerX: number, playerY: number) {
  const dur = propFloat(t.props, P.DURATION, 0);
  const ease = easing(t);

  if (UNIMPLEMENTED.has(t.id)) return;

  // Animate (1585). `EffectGameObject::triggerObject` walks the target group and
  // calls `triggerAnimation` on each member; an `AnimatedGameObject` plays the
  // animation key **76** names, an `EnhancedGameObject` with key 123 simply
  // starts its synced loop from now (the monsters: `gd/beastAnim.ts`).
  if (t.id === 1585) {
    const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
    if (group >= 0) { rt.animated.set(group, rt.time); rt.animIds.set(group, propInt(t.props, 76, 0)); }
    return;
  }

  // Rotate Gameplay (2900): queued for the sim, which owns the player
  // (`GJBaseGameLayer::rotateGameplay` -> `PlayerObject::rotateGameplay`).
  // Key 171 changes the active channel to key 173's; key 172 ("channel only")
  // does that without turning anything.
  if (t.id === 1935) {
    // `PlayLayer::updateTimeWarp` (win 0x3ab9a0) clamps the value to 0.1..2
    // (0x622a10, 0x622e58) before storing it
    rt.timeWarp = Math.min(2, Math.max(0.1, propFloat(t.props, P.TIME_WARP, 1)));
    return;
  }
  // 2.2's End trigger (3600): activating it ends the level where it stands
  // (Dash (21853, 2707): the real player locks at x 21853.89, 2230 short of
  // the level's last object). `PlayLayer::activatePlatformerEndTrigger` (win
  // 0x3ac2d0): nothing once the level has ended (`[0x3570]`, 0x3ac2f4);
  // otherwise group 51 is spawned first (0x3ac308-0x3ac33b), then the level is
  // marked complete. Where the player is sent and the trigger's three options
  // are `endTriggerInfo`, for the scene.
  if (t.id === 3600) {
    if (rt.endHit) return;
    const g = propInt(t.props, P.TARGET_GROUP_ID, 0);
    if (g > 0) spawnNow(rt, { group: g, src: t.groups.length ? t.groups : undefined, remap: childRemap(t), uid: t.index });
    rt.endHit = true;
    rt.endBy = t.index;
    return;
  }
  // (1931 reaches `activateEndTrigger`, win branch 0x4a6f13)
  if (t.id === 1931) { rt.endHit = true; return; }
  // Ghost trail on (32) / off (33): `EffectGameObject::triggerObject` m1
  // 0x172da4 +1680 / +320 -> `PlayLayer::toggleGhostEffect(1 / 0)` m1 0xabc14
  // (`gd/ghostTrail.ts`). The object's own keys are not read.
  if (t.id === 32 || t.id === 33) { rt.ghost = t.id === 32; return; }
  if (t.id === 1914) {
    const dur = Math.max(0, propFloat(t.props, P.DURATION, 0));
    const ease = { type: propInt(t.props, P.EASING, 0), rate: propFloat(t.props, P.EASING_RATE, 2) };
    if (propBool(t.props, P.CAMERA_EXIT_STATIC)) {
      // `exitStaticCamera` (m1 0x12b6b0): the exit releases only the axes its
      // key 101 names — exitX = axis != 2, exitY = axis != 1 — and an axis
      // that has no static keeps none. The other axis's static stays in place.
      const axis = propInt(t.props, P.CAMERA_AXIS, 0);
      const mask = (axis !== 2 ? 1 : 0) | (axis !== 1 ? 2 : 0);
      // the physics band (`cameraStatic`) is released by any exit: keeping it
      // after an x-only exit faults Dash's replay at f15767 (macro-compare)
      rt.cameraStatic = null;
      // key 465 is `m_exitInstant` (Geode bindings, CameraTriggerGameObject); 453 is `m_smoothVelocity`
      const instant = propBool(t.props, 465);
      if (rt.viewStatic) {
        rt.viewStatic = { ...rt.viewStatic, ...ease, dur: instant ? 0 : dur, t: 0, exit: true,
          exitAxis: rt.viewStatic.exitAxis | mask, fromX: null, fromY: null,
          // the exit's own smooth velocity (453): the release is a Bezier from the view's speed
          smooth: propBool(t.props, 453), velMod: propFloat(t.props, 454, 0), vx: undefined, vy: undefined, gx: undefined, gy: undefined };
      }
      if (rt.viewStaticOther && (rt.viewStaticOther.axis & mask) !== 0) {
        rt.viewStaticOther = { ...rt.viewStaticOther, ...ease, dur: instant ? 0 : dur, t: 0, exit: true,
          exitAxis: rt.viewStaticOther.exitAxis | mask, fromX: null, fromY: null,
          smooth: propBool(t.props, 453), velMod: propFloat(t.props, 454, 0), vx: undefined, vy: undefined, gx: undefined, gy: undefined };
      }
      return;
    }
    const vGroup = propInt(t.props, P.SECONDARY_GROUP_ID, -1);
    if (vGroup > 0) {
      // a static on the other axis stays live beside the new one; a both-axis
      // static, or one on the same axis, is replaced as before
      const axis = propInt(t.props, P.CAMERA_AXIS, 0);
      const old = rt.viewStatic;
      rt.viewStaticOther = old && old.axis !== 0 && axis !== 0 && old.axis !== axis && !old.exit ? old
        : rt.viewStaticOther && rt.viewStaticOther.axis !== axis && axis !== 0 ? rt.viewStaticOther : null;
      rt.viewStatic = { group: vGroup, axis, dur, ...ease, t: 0,
        exit: false, exitAxis: 0, fromX: null, fromY: null,
        follow: propBool(t.props, 212) ? Math.max(1, propFloat(t.props, 213, 1)) : 0,
        smooth: propBool(t.props, 453), velMod: propFloat(t.props, 454, 0) };
    }
    const group = propInt(t.props, P.SECONDARY_GROUP_ID, -1);
    if (group <= 0 || propInt(t.props, P.CAMERA_AXIS, 0) !== 2) return;
    rt.cameraStatic = {
      group, dur: Math.max(0, propFloat(t.props, P.DURATION, 0)),
      type: propInt(t.props, P.EASING, 0), rate: propFloat(t.props, P.EASING_RATE, 2),
      t: 0, from: null,
    };
    return;
  }
  // **Reverse** (1917, `GJBaseGameLayer::reverseDirection` win 0x218160):
  // `doReversePlayer(!m_isGoingLeft)` on player 1, and on player 2 in dual —
  // a plain toggle of the direction of travel (win 0x398510 writes the flag
  // `[0x9c2]` and mirrors the sprites; no velocity is touched).
  // **Gravity** (2066, `EffectGameObject::triggerObject` +0xeec): key 148
  // goes straight into the player's `m_gravityMod` — player 1 unless "P2"
  // (200), player 2 unless "P1" (138); with "PT" (201) only the player that
  // touched the trigger (taken as player 1 here: APPROXIMATION for a spawned
  // or dual-touched one).
  if (t.id === 2925) {
    // **Camera Mode** (`CameraTriggerGameObject::triggerObject`, win
    // 0x4bda75): free mode is key 111; with "edit camera settings" (112) the
    // easing (113) is kept within 1..40 and the padding (114) within 0..1.
    rt.camModes.push({
      free: propBool(t.props, 111), edit: propBool(t.props, 112),
      easing: Math.min(40, Math.max(1, propFloat(t.props, 113, 0))),
      padding: Math.min(1, Math.max(0, propFloat(t.props, 114, 0))),
    });
    return;
  }
  if (t.id === 3604) {
    // **Event trigger** (`activateEventTrigger`, win 0x232110): for every
    // event id of key 430, under the extras of keys 447 (material) and 525
    // (player), group 51 joins the listeners — every firing adds one more.
    // With key 431 the group's listeners for those events are removed instead.
    const g = propInt(t.props, 51, 0), extra = propInt(t.props, 447, 0) * 10000 + propInt(t.props, 525, 0);
    for (const part of (t.props.get(430) ?? "").split(".")) {
      const ev = parseInt(part, 10);
      if (!(ev > 0)) continue;
      const key = `${ev}:${extra}`, list = rt.eventListeners.get(key);
      if (propBool(t.props, 431)) { if (list) rt.eventListeners.set(key, list.filter((l) => l.group !== g)); }
      else rt.eventListeners.set(key, [...(list ?? []), { group: g, src: t.groups.length ? t.groups : undefined, ctl: propInt(t.props, 534, 0) || undefined, remap: t.inRemap }]);
    }
    return;
  }
  if (t.id === 3640) {
    // **State block**: touching it spawns group 51 (`triggerObject` branch
    // win 0x4a7d83) and registers it; the "off" half is in `fireTouchTriggers`
    const g = propInt(t.props, 51, 0);
    if (g > 0) spawnNow(rt, { group: g, src: t.groups.length ? t.groups : undefined, remap: childRemap(t), uid: t.index });
    return;
  }
  if (t.id === 2066) {
    // `customObjectSetup` (win 0x4aa616-0x4aa680): the stored value is key 148,
    // 0 when absent; from 0 up it is clamped to 0.1..2, below 0 to -2..-0.1
    const raw = propFloat(t.props, 148, 0);
    const v = raw >= 0 ? Math.min(2, Math.max(0.1, raw)) : Math.max(-2, Math.min(-0.1, raw));
    const pt = propBool(t.props, 201);
    // win 0x4a6e1c: with Player Touch (201) it goes to the player that touched
    // the trigger and no other; otherwise to P1 unless key 200, P2 unless key 138
    const second = rt.activator === 2;
    rt.gravityMods.push({ v, p1: pt ? !second : !propBool(t.props, 200), p2: pt ? second : !propBool(t.props, 138) });
    return;
  }
  if (t.id === 1917) {
    rt.rotations.push({ ground: 0, move: 0, edit: false, override: false, modY: 0, reverse: true });
    return;
  }
  if (t.id === 2900) {
    if (!propBool(t.props, P.ROTATE_CHANNEL_ONLY)) {
      const ground = propInt(t.props, P.ROTATE_GROUND_DIR, 2);
      const move = propInt(t.props, P.ROTATE_MOVE_DIR, 4);
      rt.rotations.push({
        ground, move,
        edit: propBool(t.props, P.ROTATE_EDIT_VELOCITY),
        override: propBool(t.props, P.ROTATE_OVERRIDE_VELOCITY),
        // absent reads as 0, not the constructor's 1.0: Dash (6735, 309) has
        // key 169 and no 583, and the native cube starts its new gravity axis
        // from rest (f5222: +11.45, one step of gravity). Levels do write 1
        // out explicitly (582 = 1 on every other edit trigger).
        modY: propFloat(t.props, P.ROTATE_VELOCITY_MOD_Y, 0),
        noLaunch: propBool(t.props, P.ROTATE_NO_LAUNCH),
      });
    }
    if (propBool(t.props, P.ROTATE_CHANGE_CHANNEL)) {
      rt.channel = propInt(t.props, P.ROTATE_TARGET_CHANNEL, 0);
      // the channel's triggers are passed backwards when the move is down or left (win 0x2181ef-0x218217)
      const move = propInt(t.props, P.ROTATE_MOVE_DIR, 4);
      if (move === 2 || move === 3) rt.flipped.add(rt.channel); else rt.flipped.delete(rt.channel);
    }
    return;
  }

  // --- Task 4: items, collisions, on death, stop ---
  switch (t.id) {
    case 1611: { // count: arm a listener on the item (`runCountTrigger`)
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0) return;
      const item = propInt(t.props, P.ITEM_ID, 0);
      rt.counters.push({
        item,
        target: propInt(t.props, P.COUNT, 0),
        prev: itemCount(rt, item),
        group,
        activate: propBool(t.props, P.ACTIVATE_GROUP),
        multi: propBool(t.props, P.MULTI_ACTIVATE_TRIGGER),
        src: t.groups.length ? t.groups : undefined, ctl: propInt(t.props, 534, 0) || undefined, remap: t.inRemap,
      });
      return;
    }
    case 1811: { // instant count: compare now (`testInstantCountTrigger`)
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0) return;
      const have = itemCount(rt, propInt(t.props, P.ITEM_ID, 0));
      const want = propInt(t.props, P.COUNT, 0);
      // +64..164: mode 0 equal, 1 "larger" (have > want), 2 "smaller"
      const mode = propInt(t.props, P.INSTANT_COUNT_COMPARISON, 0);
      const hit = mode === 1 ? have > want : mode === 2 ? have < want : have === want;
      if (hit) toggleGroupTriggered(rt, group, propBool(t.props, P.ACTIVATE_GROUP), t.inRemap);
      return;
    }
    case 3620: {
      // **Item Compare** (`activateItemCompareTrigger`, win 0x234630; keys from
      // `customObjectSetup`): A = round/sign(item 1 [480] mod 1), B the same of
      // item 2 [481] mod 2 — or mod 2 alone when there is no second item (mode
      // 477 = 0, or a counter/timer mode without an id) — compared by 482
      // within the tolerance 484, then **spawn** group 51 if true, else 71
      // (`spawnGroup`, the delegate's second slot, with the caller's remaps).
      // Modes: 1 counter, 2 timer, 3 points, 4 time (the last two need no id);
      // an absent mode 1 reads as a counter, an absent operator as multiply.
      const thousandth = (k: number) => roundThousandth(propFloat(t.props, k, 0));
      const operator = (k: number) => { const v = propInt(t.props, k, 0); return v < 1 ? 3 : v; };
      const mode1 = Math.max(1, propInt(t.props, 476, 0)), mode2 = propInt(t.props, 477, 0);
      const id2 = propInt(t.props, 95, 0);
      const has2 = mode2 !== 0 && (id2 > 0 || mode2 === 3 || mode2 === 4);
      const shape = (v: number, round: number, sign: number) => itemSign(itemRound(v, propInt(t.props, round, 0)), propInt(t.props, sign, 0));
      const a = shape(applyItemOp(itemValue(rt, mode1, propInt(t.props, 80, 0)), thousandth(479), operator(480)), 485, 578);
      const b = shape(has2 ? applyItemOp(itemValue(rt, mode2, id2), thousandth(483), operator(481)) : thousandth(483), 486, 579);
      const tol = thousandth(484);
      let ok = false;
      switch (propInt(t.props, 482, 0)) {
        case 0: ok = Math.abs(a - b) <= tol; break; // ==
        case 1: ok = a + tol > b; break; // >
        case 2: ok = a + tol >= b; break; // >=
        case 3: ok = a - tol < b; break; // <
        case 4: ok = a - tol <= b; break; // <=
        case 5: ok = Math.abs(a - b) > tol; break; // !=
      }
      const group = propInt(t.props, ok ? 51 : 71, 0);
      if (group > 0) spawnNow(rt, { group, src: t.groups.length ? t.groups : undefined, remap: childRemap(t), uid: t.index });
      return;
    }
    case 3641: {
      // **Persistent Item** (`activatePersistentItemTrigger`, win 0x234a40):
      // item 80 (or every item, 492) — a timer with 494 — is marked to keep
      // its value across attempts (491), or unmarked; 493 also zeroes it.
      const all = propBool(t.props, 492), keep = propBool(t.props, 491), zero = propBool(t.props, 493);
      const id = propInt(t.props, 80, 0);
      // "All" acts on the persistent set itself (0x234a80 / 0x234c10): reset
      // zeroes the ids already in it, then without persistent the set is
      // emptied; with persistent nothing is added
      const timer = propBool(t.props, 494);
      const set = timer ? rt.persistTimers : rt.persistItems;
      const clear = (i: number) => {
        if (!timer) setItemCount(rt, i, 0);
        else { const tm = rt.timers.get(i); if (tm) tm.t = 0; }
      };
      if (all) {
        if (zero) for (const i of [...set]) clear(i);
        if (!keep) set.clear();
      } else {
        if (keep) set.add(id); else set.delete(id);
        if (zero) clear(id);
      }
      return;
    }
    case 1817: { // pickup: change the item (`GJBaseGameLayer::addPickupTrigger`)
      const item = propInt(t.props, P.ITEM_ID, 0);
      if (!item) return;
      const mode = propInt(t.props, P.INSTANT_COUNT_COMPARISON, 0);
      const mult = propFloat(t.props, P.PICKUP_MULTIPLIER, 0);
      const count = propInt(t.props, P.COUNT, 0);
      if (mode === 1) setItemCount(rt, item, Math.round(itemCount(rt, item) * mult));
      else if (mode === 2) {
        if (mult !== 0) setItemCount(rt, item, Math.round(itemCount(rt, item) / mult));
      } else if (propBool(t.props, P.PICKUP_OVERRIDE)) setItemCount(rt, item, count);
      else addItemCount(rt, item, propBool(t.props, P.SUBTRACT_COUNT) ? -count : count);
      return;
    }
    case 1812: { // on death: arm it; the sim fires it when the player dies
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0) return;
      rt.onDeath.push({ group, activate: propBool(t.props, P.ACTIVATE_GROUP) });
      return;
    }
    case 1815: {
      // collision: register the block pair (`registerCollisionTrigger`). Block
      // A is player 1 (id 10000) with "P1" (138), else player 2 (10001) with
      // "P2" (200), else key 80; both flags register the pair twice, once per
      // player; "PT" (201) is the two players against each other
      // (`EffectGameObject::triggerObject` +0x101b).
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0) return;
      const p1 = propBool(t.props, 138), p2 = propBool(t.props, 200);
      const b = propInt(t.props, P.BLOCK_B_ID, 0);
      const add = (a: number, bb: number) => rt.collisions.push({
        a, b: bb, onExit: propBool(t.props, P.TRIGGER_ON_EXIT), group, activate: propBool(t.props, P.ACTIVATE_GROUP),
        src: t.groups.length ? t.groups : undefined, ctl: propInt(t.props, 534, 0) || undefined, remap: t.inRemap,
      });
      if (propBool(t.props, 201)) add(PLAYER1_BLOCK, PLAYER2_BLOCK);
      else {
        add(p1 ? PLAYER1_BLOCK : p2 ? PLAYER2_BLOCK : propInt(t.props, P.ITEM_ID, 0), b);
        if (p1 && p2) add(PLAYER2_BLOCK, b);
      }
      return;
    }
    case 3609: {
      // **Instant Collision** (`EffectGameObject::triggerObject` +0x1c6c): are
      // the two blocks touching right now (`0x219090`, a lookup in the set the
      // collision step keeps)? Spawn group 51 if so, else 71. Block A as for
      // the collision trigger; with both player flags either player counts.
      const p1 = propBool(t.props, 138), p2 = propBool(t.props, 200);
      const b = propInt(t.props, P.BLOCK_B_ID, 0);
      let hit: boolean;
      if (propBool(t.props, 201)) hit = rt.collidingPairs.has(pairKey(PLAYER1_BLOCK, PLAYER2_BLOCK));
      else {
        hit = rt.collidingPairs.has(pairKey(p1 ? PLAYER1_BLOCK : p2 ? PLAYER2_BLOCK : propInt(t.props, P.ITEM_ID, 0), b));
        if (!hit && p1 && p2) hit = rt.collidingPairs.has(pairKey(PLAYER2_BLOCK, b));
      }
      const group = propInt(t.props, hit ? P.TARGET_GROUP_ID : P.SECONDARY_GROUP_ID, 0);
      if (group > 0) spawnNow(rt, { group, src: t.groups.length ? t.groups : undefined, remap: childRemap(t), uid: t.index });
      return;
    }
    case 3016: {
      // **Advanced Follow** (`triggerObject` branch win 0x4a73fa): an instance
      // of (trigger, group 51, target) joins `m_advanceFollowInstances`; one
      // already there is only resumed. The target is key 71's group, or the
      // players / corner by keys 138 / 200 / 201.
      if (!t.adv?.length) return;
      const target = propBool(t.props, 138) ? -1 : propBool(t.props, 200) ? -2 : propBool(t.props, 201) ? -3 : propInt(t.props, 71, 0);
      if (!rt.advFollow.some((a) => a.t === t && a.target === target)) rt.advFollow.push({ t, target, lead: t.followLeader, init: false, hist: [] });
      return;
    }
    case 3660: {
      // **Edit Advanced Follow** (`triggerAdvancedFollowEditCommand`, win
      // 0x22eac0 → `modifyGroupPhysics` 0x22ee00): every follower that already
      // has physics gets its velocity scaled by keys 566 / 568 (+ variance) and
      // a start-speed kick added. Key 535 addresses the followers of the
      // instances whose control id (534) is key 51, rather than group 51.
      const g = propInt(t.props, P.TARGET_GROUP_ID, 0);
      const sets = propBool(t.props, 535)
        ? rt.advFollow.filter((a) => propInt(a.t.props, 534, 0) === g).map((a) => a.t.adv ?? [])
        : [t.adv ?? []];
      const xOnly = propBool(t.props, 306), yOnly = propBool(t.props, 307);
      for (const set of sets) for (const m of set) {
        const ph = rt.advPhys.get(m.g);
        if (!ph) continue;
        ph.vx *= rand01(rt) * propFloat(t.props, 567, 0) + propFloat(t.props, 566, 1);
        ph.vy *= rand01(rt) * propFloat(t.props, 569, 0) + propFloat(t.props, 568, 1);
        const speed = rand01(rt) * propFloat(t.props, 301, 0) + propFloat(t.props, 300, 0);
        if (speed === 0) continue;
        const kick = advStartVelocity(rt, t, m, speed, rand01(rt) * propFloat(t.props, 564, 0) + propFloat(t.props, 563, 0));
        if (!xOnly) ph.vy += kick.y;
        if (!yOnly) ph.vx += kick.x;
      }
      return;
    }
    case 3661: {
      // **Retarget Advanced Follow** (same routine, id 0xe4d): the instances
      // named by control id (key 535), or those of the 3016 triggers in group
      // 51, chase the new target from now on
      const target = propBool(t.props, 138) ? -1 : propBool(t.props, 200) ? -2 : propBool(t.props, 201) ? -3 : propInt(t.props, 71, 0);
      if (target === 0) return;
      const g = propInt(t.props, P.TARGET_GROUP_ID, 0), byId = propBool(t.props, 535);
      for (const a of rt.advFollow) {
        if (byId ? propInt(a.t.props, 534, 0) !== g : !a.t.groups.includes(g)) continue;
        a.target = target; a.lead = t.followLeader; a.hist = [];
      }
      return;
    }
    case 3022: {
      // **Teleport** (`triggerObject` +0x14b7 → `teleportPlayer(object, null)`,
      // win 0x20fdb0): the linked teleport portal's own routine run on player
      // 1, to group 51's object (one at random when the group holds several —
      // the first here: APPROXIMATION). The sim moves the player.
      rt.teleports.push(t.props);
      return;
    }
    case 3618: {
      // **Reset** (`EffectGameObject::triggerObject` +0x1f72): every
      // collectible or breakable object in group 51 forgets that it was taken
      // (`removeTriggeredID`, then the object's own reset), so it can be
      // picked up again; the sim does the forgetting. (Checkpoints in the
      // group are reset too — not modelled.)
      const group = propInt(t.props, P.TARGET_GROUP_ID, 0);
      if (group > 0) rt.resets.push(group);
      return;
    }
    case 1932: {
      // **Player Control** (`activatePlayerControlTrigger`, win 0x2174e0):
      // "stop jump" (540) lets go of the jump button — the held state is
      // dropped (ending a dash too) and stays off until the next real press.
      // Its players: P1 (138) alone player 1, P2 (200) alone player 2, both
      // or neither both (0x2174f6-0x217535). Stop slide (543) ends a
      // push's lift of the ship/UFO clamp. Stop move (541, platformer) and
      // stop rotation (542, player +0x668/+0x720/+0x728) are not modelled.
      const p1 = propBool(t.props, 138), p2 = propBool(t.props, 200);
      const who = [p1 || !p2, p2 || !p1];
      if (propBool(t.props, 540)) for (const i of [0, 1]) if (who[i]) rt.jumpCut[i] = true;
      if (propBool(t.props, 543)) for (const i of [0, 1]) if (who[i]) rt.slideStop[i] = true;
      return;
    }
    case 1595: {
      // **Touch** (a `TouchToggleAction` in the effect manager): from now on a
      // button event toggles group 51 — see `playerButton`. 81 hold mode, 82
      // toggle / on / off, 198 both players / P1 / P2, 89 dual mode.
      rt.touchActions.push({
        group: propInt(t.props, P.TARGET_GROUP_ID, 0), hold: propBool(t.props, 81),
        type: propInt(t.props, 82, 0), control: propInt(t.props, 198, 0), dual: propBool(t.props, 89),
      });
      return;
    }
    case 3606: case 3612: {
      // **BG / MG speed** (`triggerObject` +0x207e / +0x20d8): keys 72 and 73
      // become the art's scroll rate against the camera in x and y; a value
      // past ±999 falls back to the default (0.1, 0.1 — 0.3, 0.5 for the MG).
      const dflt = t.id === 3606 ? [0.1, 0.1] : [0.3, 0.5];
      const v = [propFloat(t.props, 72, 0), propFloat(t.props, 73, 0)].map((x, i) => Math.abs(x) > 999 ? dflt[i] : x) as [number, number];
      if (t.id === 3606) rt.bgSpeed = v; else rt.mgSpeed = v;
      return;
    }
    case 2901: {
      // **Gameplay Offset** (`triggerObject` +0x16e2): keys 28 / 29 (whole
      // units) replace the camera's lead in x / y, with 58 / 59 as each one's
      // "don't divide by zoom" flag; key 101 = 1 leaves y alone, 2 leaves x.
      const mode = propInt(t.props, 101, 0);
      const g = rt.gameplayOffset ?? { x: 75, y: 75, fx: false, fy: false };
      if (mode !== 2) { g.x = Math.trunc(propFloat(t.props, 28, 0)); g.fx = propBool(t.props, 58); }
      if (mode !== 1) { g.y = Math.trunc(propFloat(t.props, 29, 0)); g.fy = propBool(t.props, 59); }
      rt.gameplayOffset = g;
      return;
    }
    case 1616: { // stop (`TriggerControlGameObject::triggerObject`)
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0) return;
      controlActions(rt, group, propBool(t.props, P.STOP_USE_CONTROL_ID), propInt(t.props, P.STOP_COMMAND, 0));
      return;
    }
  }

  // --- shake (M8) ---
  // `EffectGameObject::triggerObject` (win 0x4a6916): duration (key 10) and
  // strength (key 75) must both be above zero, or nothing happens. Then
  // `GJBaseGameLayer::shakeCamera(duration, strength, interval)` (win 0x23bc50)
  // replaces whatever shake was running: strength is capped at 100 (0x6232bc),
  // the interval is key 84. The camera's side of it is `gd/effects.ts`
  // `CameraShake`.
  if (t.id === 1520) {
    const strength = propFloat(t.props, P.SHAKE_STRENGTH, 0);
    if (!(dur > 0) || !(strength > 0)) return;
    rt.shake.strength = Math.min(strength, 100);
    rt.shake.interval = propFloat(t.props, P.SHAKE_INTERVAL, 0);
    rt.shake.remaining = dur;
    return;
  }

  // --- colour ---
  const legacy = LEGACY_COLOR_TARGET[t.id];
  if (legacy !== undefined || t.id === 899) {
    const ch = legacy ?? propInt(t.props, P.TARGET_COLOR_ID, 1);
    // "Player Color 1/2" (keys 15/16) fade to the player's own colour, not the
    // trigger's RGB: Electrodynamix x=8223 turns the background to colour 1
    // (grey in the native capture) though its RGB says red
    const pc = propBool(t.props, P.PLAYER_COLOR_1) ? rt.playerColors[0]
      : propBool(t.props, P.PLAYER_COLOR_2) ? rt.playerColors[1] : null;
    const to: ColorState = {
      r: pc ? pc.r : propInt(t.props, P.RED, 255),
      g: pc ? pc.g : propInt(t.props, P.GREEN, 255),
      b: pc ? pc.b : propInt(t.props, P.BLUE, 255),
      // The trigger carries its own fields (`EffectGameObject::customObjectSetup`):
      // - opacity is key 35 only when key 36 is 1 or more — 0 if 35 is then
      //   absent — and 1.0 otherwise (win 0x4a9b55-0x4a9bbd);
      // - blending is key 17, off when absent (0x4a9ab8-0x4a9ae8);
      // - ids 29, 30, 105 and 900 end with blending off and opacity 1 whatever
      //   their keys say (0x4a9ce5-0x4a9d0d);
      // - 104, loaded as a 915, is forced to blend (`objectFromVector` 0x19e4df -> 0x19e528).
      opacity: FIXED_BLEND_OPACITY.has(t.id) ? 1
        : propInt(t.props, 36, 0) >= 1 ? propFloat(t.props, P.OPACITY, 0) : 1,
      blending: t.id === 104 ? true : FIXED_BLEND_OPACITY.has(t.id) ? false : propBool(t.props, P.BLENDING),
      // updateColor takes the copy source, its HSV and the copy-opacity flag
      // as arguments, so every colour trigger sets all three — one without
      // them clears whatever copy the channel had
      copyChannel: propInt(t.props, P.COPIED_COLOR_ID, 0),
      copyHSV: t.props.has(P.COPIED_COLOR_HSV) ? parseHSV(t.props.get(P.COPIED_COLOR_HSV)!) : NO_HSV,
      copyOpacity: propBool(t.props, P.COPY_OPACITY),
    };
    applyColor(rt, ch, to, dur, ease);
    // A background trigger with tint-ground makes a second updateColor call
    // (0x1733f0) for the ground channel with `fmov s1, #1.0` / `mov w3, #0`:
    // same colour and fade, but opacity 1 and blending off, always.
    if (t.id === 29 && propBool(t.props, P.TINT_GROUND)) {
      applyColor(rt, 1001, { ...to, opacity: 1, blending: false }, dur, ease);
    }
    return;
  }

  if (t.id === 1006) { // pulse
    const p: Pulse = {
      target: propInt(t.props, P.TARGET_GROUP_ID, 0),
      isGroup: propBool(t.props, P.PULSE_TARGET_TYPE),
      fadeIn: propFloat(t.props, P.PULSE_FADE_IN, 0),
      hold: propFloat(t.props, P.PULSE_HOLD, 0),
      fadeOut: propFloat(t.props, P.PULSE_FADE_OUT, 0),
      t: 0,
      hsv: propBool(t.props, P.PULSE_MODE)
        ? parseHSV(t.props.get(P.COPIED_COLOR_HSV) ?? "")
        : null,
      legacyHSV: propBool(t.props, 210),
      r: propInt(t.props, P.RED, 255),
      g: propInt(t.props, P.GREEN, 255),
      b: propInt(t.props, P.BLUE, 255),
      copyChannel: propInt(t.props, P.COPIED_COLOR_ID, 0),
      mainOnly: propBool(t.props, P.PULSE_MAIN_ONLY),
      detailOnly: propBool(t.props, P.PULSE_DETAIL_ONLY),
      // filled in below, once the exclusive filter has settled the array
      seq: 0,
    };
    if (!p.target) return;
    // key 86: an exclusive pulse replaces whatever is already on this target
    if (propBool(t.props, P.PULSE_EXCLUSIVE)) {
      rt.pulses = rt.pulses.filter((o) => o.isGroup !== p.isGroup || o.target !== p.target);
    }
    // the array is only ever appended to and filtered, never reordered, so the
    // last live pulse carries the highest `seq`
    p.seq = rt.pulses.length ? rt.pulses[rt.pulses.length - 1].seq + 1 : 1;
    if (t.groups.length) p.src = t.groups;
    p.ctl = propInt(t.props, 534, 0) || undefined;
    rt.pulses.push(p);
    // the lookups are rebuilt rather than appended to: an exclusive pulse has
    // just removed entries, and this runs once per pulse, not per frame
    reindexPulses(rt);
    return;
  }

  switch (t.id) {
    case 3619: { // Item Edit: `activateItemEditTrigger` (win 0x234250)
      const p = t.props;
      let mode1 = propInt(p, 476, 0), id1 = propInt(p, 80, 0);
      const mode2 = propInt(p, 477, 0), id2 = propInt(p, 95, 0);
      const target = propInt(p, P.TARGET_GROUP_ID, 0), targetMode = Math.max(1, propInt(p, 478, 0));
      if (target <= 0 && targetMode !== 3) return;
      const usable = (mode: number, id: number) => mode !== 0 && (id > 0 || mode === 3 || mode === 4);
      let has1 = usable(mode1, id1), has2 = usable(mode2, id2);
      if (!has1 && has2) { mode1 = mode2; id1 = id2; has1 = true; has2 = false; }
      let v = itemValue(rt, mode1, id1);
      if (has2) v = applyItemOp(v, itemValue(rt, mode2, id2), Math.max(1, propInt(p, 481, 0)));
      const mod = roundThousandth(propFloat(p, 479, 0));
      // the modifier can only multiply or divide (the operator is raised to 3)
      let res = has1 ? applyItemOp(v, mod, Math.max(3, propInt(p, 482, 0))) : mod;
      res = itemSign(itemRound(res, propInt(p, 485, 0)), propInt(p, 578, 0));
      const op = propInt(p, 480, 0);
      if (op !== 0) res = applyItemOp(itemValue(rt, targetMode, target), res, op);
      res = itemSign(itemRound(res, propInt(p, 486, 0)), propInt(p, 579, 0));
      if (targetMode === 1) setItemCount(rt, target, Math.trunc(res));
      else if (targetMode === 2) { const tm = rt.timers.get(target); if (tm) tm.t = res; else rt.timers.set(target, { t: res, active: false, mod: 1, target: 0, stop: false, group: 0, ignoreWarp: false }); }
      else if (targetMode === 3) rt.points = Math.trunc(res);
      return;
    }
    // APPROXIMATION for the three time triggers: the keys are the game's own
    // (`TimerTriggerGameObject`), the timer's stepping is not yet read from the binary
    case 3614: {
      // **Time** (`activateTimerTrigger` win 0x234e60 → `startTimer` 0x262f50):
      // 80 the timer's item id, 467 start, 473 target, 474 stop at the target,
      // 471 start paused, 470 rate, 469 ignore timewarp, 51 the group spawned
      // on stopping. An existing timer takes every setting again; only its
      // time is kept under "don't override" (468).
      const id = propInt(t.props, 80, 0);
      const old = rt.timers.get(id);
      rt.timers.set(id, {
        remap: t.inRemap,
        t: old && propBool(t.props, 468) ? old.t : Math.fround(propFloat(t.props, 467, 0)),
        active: !propBool(t.props, 471), mod: t.props.has(470) ? propFloat(t.props, 470, 1) : 1,
        target: Math.fround(propFloat(t.props, 473, 0)), stop: propBool(t.props, 474), group: propInt(t.props, P.TARGET_GROUP_ID, 0),
        ignoreWarp: propBool(t.props, 469),
      });
      return;
    }
    case 3615: { // time event: spawn 51 when timer 80 passes 473 (475 = every time); each firing adds one
      rt.timeEvents.push({ id: propInt(t.props, 80, 0), at: Math.fround(propFloat(t.props, 473, 0)),
        group: propInt(t.props, P.TARGET_GROUP_ID, 0), multi: propBool(t.props, 475), last: 0, remap: t.inRemap });
      return;
    }
    case 3617: { // time control: 472 = 0 starts timer 80, 1 stops it (an unknown timer is left alone)
      const tm = rt.timers.get(propInt(t.props, 80, 0));
      const mode = propInt(t.props, 472, 0);
      if (tm && (mode === 0 || mode === 1)) tm.active = mode === 0;
      return;
    }
    case 1912: case 2068: case 3607: { // random, advanced random, sequence: each spawns one group
      let group = 0;
      if (t.id === 1912) {
        // `EffectGameObject::triggerObject` +0x12f5: key 10 is the chance (%) of group 51, else group 71
        group = propFloat(t.props, P.DURATION, 0) >= rand01(rt) * 100
          ? propInt(t.props, P.TARGET_GROUP_ID, 0) : propInt(t.props, P.SECONDARY_GROUP_ID, 0);
      } else if (t.id === 2068) {
        // `RandTriggerGameObject::triggerObject` (win 0x4b41e0): a weighted pick from key 152
        const list = chanceList(t.props.get(152));
        group = chancePick(list, Math.round(rand01(rt) * list.reduce((a, e) => a + e.n, 0)));
      } else {
        // `SequenceTriggerGameObject::triggerObject` (win 0x4b4870): key 435 is
        // the sequence, 437 the least time between steps, 438/439 the reset
        // time and mode (0 full, else one step back per reset time), 436 what
        // happens past the end (0 stop, 1 loop, 2 stay on the last)
        const list = chanceList(t.props.get(435));
        const total = list.reduce((a, e) => a + e.n, 0);
        let st = rt.seq.get(t.index);
        if (!st) rt.seq.set(t.index, st = { last: -1, idx: 0 });
        const since = rt.time - st.last;
        const minInt = propFloat(t.props, 437, 0), reset = propFloat(t.props, 438, 0);
        if (minInt > 0 && st.last >= 0 && minInt > since) return;
        let idx = st.idx;
        if (idx > 0 && reset > 0 && st.last >= 0 && since > reset) {
          idx = propInt(t.props, 439, 0) === 0 ? 0 : Math.max(0, Math.trunc(idx - Math.floor(since / reset)));
        }
        st.last = rt.time;
        idx++;
        if (idx > total) {
          const mode = propInt(t.props, 436, 0);
          if (mode === 0) return;
          idx = mode === 1 ? 1 : mode === 2 ? total : idx;
        }
        st.idx = idx;
        group = chancePick(list, idx);
      }
      if (group > 0) spawnNow(rt, { group, src: t.groups.length ? t.groups : undefined, remap: childRemap(t), uid: t.index });
      return;
    }
    case 1814: { // follow player Y (`EffectGameObject` keys 90 speed, 91 delay, 92 offset, 105 max speed)
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0 || !t.followYOf) return;
      groupState(rt, group);
      rt.tweens = rt.tweens.filter((w) => !(w.kind === "followY" && w.group === group));
      rt.tweens.push({
        // `createPlayerFollowCommand` (win 0x25cbf0): the speed is capped at 500
        // an absent speed is 0 (the field's default), so the group holds
        kind: "followY", group, anchor: t.followYOf[0], speed: Math.max(0, Math.min(500, propFloat(t.props, 90, 0))),
        delay: propFloat(t.props, 91, 0), offset: propInt(t.props, 92, 0), maxSpeed: propFloat(t.props, 105, 0),
        t: 0, dur: dur <= 0 ? 1e-6 : dur, ...ease,
      });
      return;
    }
    case 1347: { // follow (keys 51 target, 71 the group followed, 72/73 the x/y share, 10 how long)
      // `processFollowActions` (win 0x230580): every step the targets move by
      // the modifiers times however far the leader object itself moved
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0 || !t.followLeader) return;
      const at = pointNow(t.followLeader, rt);
      groupState(rt, group);
      rt.tweens.push({
        kind: "follow", group, leader: t.followLeader, modX: propFloat(t.props, 72, 0), modY: propFloat(t.props, 73, 0),
        lastDx: at.x, lastDy: at.y, t: 0, dur: dur <= 0 ? 1e-6 : dur, ...ease,
      });
      return;
    }
    // BG Effect Off / On (`triggerObject` branches win 0x4a6d3b / 0x4a6db2):
    // the layer's flag at +0x39ed, and the glitter particle stopped or restarted
    case 1934: {
      // **Song** (`triggerSongCommand`-style handler, win 0x2415c0): the song
      // of key 392 starts on its channel through `FMODAudioEngine::playMusic`
      // with the trigger's volume, pitch, window, fades and loop
      const song = propInt(t.props, 392, 0);
      if (propBool(t.props, 400)) {
        rt.songs.push({ song: 0, channel: propInt(t.props, 432, 0), volume: 1, speed: 0, start: 0, end: 0, fadeIn: 0, fadeOut: 0, loop: false, prep: false, loadPrep: true });
        return;
      }
      if (song > 0) rt.songs.push({
        song, channel: propInt(t.props, 432, 0),
        volume: propFloat(t.props, 406, 0), speed: propInt(t.props, 404, 0),
        start: propInt(t.props, 408, 0), end: propInt(t.props, 410, 0),
        fadeIn: propInt(t.props, 409, 0), fadeOut: propInt(t.props, 411, 0),
        loop: propBool(t.props, 413), prep: propBool(t.props, 399),
        prox: t.proxSrc ? t : undefined,
      });
      return;
    }
    case 3602: {
      // **SFX** (win 0x241c50): the library sound of key 392 plays with the
      // trigger's volume (0 when key 406 is absent), pitch, window, fades
      // and loop; unique / override / min interval go by `sfx.key`. Its
      // proximity volume (`prox`) is applied by the scene, which also holds
      // back a sound that would start at ≤ 0.
      const id = propInt(t.props, 392, 0);
      if (id > 0) rt.songs.push({
        song: id, channel: -1,
        volume: propFloat(t.props, 406, 0), speed: propInt(t.props, 404, 0),
        start: propInt(t.props, 408, 0), end: propInt(t.props, 410, 0),
        fadeIn: propInt(t.props, 409, 0), fadeOut: propInt(t.props, 411, 0),
        loop: propBool(t.props, 413), prep: false,
        pitch: propInt(t.props, 405, 0) || undefined,
        // the unique / interval key is 416, else the trigger's own id
        sfx: {
          groups: t.groups, sfxGroup: propInt(t.props, 455, 0), uniqueId: propInt(t.props, 416, 0), unique: propBool(t.props, 415), byGroup: 0,
          key: propInt(t.props, 416, 0) || -(t.index + 1), override: propBool(t.props, 420), minInterval: propFloat(t.props, 434, 0),
        },
        prox: t.proxSrc ? t : undefined,
      });
      return;
    }
    case 3603: {
      // **Edit SFX** (win 0x241e50): the sounds started by the SFX triggers of
      // group 457, those of SFX group 455 and the one with unique id 416 are
      // stopped or have their volume / pitch eased, as Edit Song does
      rt.songs.push({
        song: 0, channel: -1, volume: 1, speed: 0, start: 0, end: 0, fadeIn: 0, fadeOut: 0, loop: false, prep: false,
        edit: {
          stop: propBool(t.props, 417) || propBool(t.props, 414),
          volume: propBool(t.props, 418) ? propFloat(t.props, 406, 1) : undefined,
          speed: propBool(t.props, 419) ? propInt(t.props, 404, 0) : undefined,
          dur: propFloat(t.props, 10, 0),
        },
        sfx: { groups: [], sfxGroup: propInt(t.props, 455, 0), uniqueId: propInt(t.props, 416, 0), unique: false, byGroup: propInt(t.props, 457, 0) },
      });
      return;
    }
    case 3605: {
      // **Edit Song** (win 0x241940 → `sub_242130`): key 417 (or 414, stop
      // loop) stops the channel; key 419 eases its pitch to key 404's speed and
      // key 418 its volume to key 406, both over key 10
      rt.songs.push({
        song: 0, channel: propInt(t.props, 432, 0), volume: 1, speed: 0, start: 0, end: 0, fadeIn: 0, fadeOut: 0, loop: false, prep: false,
        edit: {
          stop: propBool(t.props, 417) || propBool(t.props, 414),
          volume: propBool(t.props, 418) ? propFloat(t.props, 406, 1) : undefined,
          speed: propBool(t.props, 419) ? propInt(t.props, 404, 0) : undefined,
          dur: propFloat(t.props, 10, 0),
        },
      });
      return;
    }
    // (the game's id -> editor frame table: 1818 `edit_eBGEOn`, 1819 `edit_eBGEOff`)
    case 1818: rt.bgEffectOff = false; return;
    case 1819: rt.bgEffectOff = true; return;
    case 1612: rt.playerHidden = true; return;  // hide player
    case 1613: rt.playerHidden = false; return; // show player
    case 901: { // move
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0) return;
      const s = groupState(rt, group);
      let dx = propFloat(t.props, P.MOVE_OFFSET_X, 0);
      let dy = propFloat(t.props, P.MOVE_OFFSET_Y, 0);
      // "Move to target" (key 100): instead of an offset, the move is what
      // takes one object onto another (`triggerMoveCommand`, win 0x21ec51-0x21ed43).
      // Each group stands for a single object — its parent, or its only member;
      // with 2.2 changes on, a group of several with no parent gives a random
      // member (`0x224590`), without them it gives none. The target is player 1
      // with key 138, else key 71's object. Both are read where they are now.
      // No object on either side is no offset (the same object on both is none anyway).
      const useTarget = propBool(t.props, P.MOVE_USE_TARGET);
      // Direction mode (key 394, +0x605): the same two objects give only a
      // heading, and the move is key 396 units along it (0x21ed51-0x21ed88).
      const direction = propBool(t.props, 394);
      let lockX = propBool(t.props, P.LOCK_TO_PLAYER_X), lockY = propBool(t.props, P.LOCK_TO_PLAYER_Y);
      let camX = propBool(t.props, P.LOCK_TO_CAMERA_X), camY = propBool(t.props, P.LOCK_TO_CAMERA_Y);
      if (useTarget || direction) {
        const fromObj = pickOne(rt, t.moveFromLead, t.moveFrom);
        // APPROXIMATION: key 200 is player 2 while dual (0x21ecca); the runtime
        // has only player 1's position, so both flags read player 1.
        const toPlayer = propBool(t.props, 138) || propBool(t.props, 200);
        const toObj = toPlayer ? undefined : pickOne(rt, t.moveToLead, t.moveTo);
        // Dynamic (key 397, +0x610): the gap is measured again every step
        // (0x21eb1f-0x21ec4c hands both objects to `processDynamicObjectActions`).
        // An instant one is the plain move: its single step pays the whole gap.
        if (propBool(t.props, 397) && (dur > 0 || dur === -1)) {
          if (fromObj && (toPlayer || toObj)) {
            rt.tweens.push({
              kind: "dynMove", group, from: fromObj, to: toObj, direction,
              distance: propFloat(t.props, 396, 0), last: 0, t: 0, dur, ...ease,
            });
          }
          return;
        }
        const from = fromObj && pointNow(fromObj, rt);
        const to = toPlayer ? { x: playerX, y: playerY } : toObj && pointNow(toObj, rt);
        dx = 0; dy = 0;
        if (from && to) {
          dx = to.x - from.x;
          dy = to.y - from.y;
        }
        if (direction) {
          // `ccpNormalize` times the distance. APPROXIMATION: two objects on
          // one spot (a 0 / 0 there) move nothing.
          const len = Math.hypot(dx, dy), dist = propFloat(t.props, 396, 0);
          dx = len > 0 ? dx / len * dist : 0;
          dy = len > 0 ? dy / len * dist : 0;
        }
        // neither mode keeps a lock to the player or camera (0x21ed8e-0x21ed96)
        lockX = lockY = camX = camY = false;
        // key 101 (`m_moveTargetMode`): 1 keeps x only, 2 keeps y only
        const mode = useTarget ? propInt(t.props, P.MOVE_TARGET_MODE, 0) : 0;
        if (mode === 1) dy = 0;
        else if (mode === 2) dx = 0;
      }
      // Silent (key 544, +0x611): the whole offset at once, whatever the
      // duration, and no move action at all (0x21edc1-0x21eefe)
      if (propBool(t.props, 544)) { s.dx += dx; s.dy += dy; return; }
      // A duration of exactly -1 never ends (`GroupCommandObject2::step`, m1
      // 0x44722c, 0x4472dc..0x4472f0: finished when time >= duration unless the
      // duration is -1); only a stop trigger ends it. Dash's guide group 304 runs one.
      if (dur <= 0 && dur !== -1) {
        s.dx += dx; s.dy += dy;
      } else {
        // no filtering: moves stack (see the increment in `updateTriggers`)
        rt.tweens.push({
          kind: "move", group, fromX: 0, fromY: 0,
          toX: dx, toY: dy, t: 0, dur, ...ease,
          lockX, lockY, camX, camY,
          atX: playerX, atY: playerY,
          // `runMoveCommand` (m1 0x447558, 0x4475cc..0x4475dc): a modifier of 0 becomes 1.0
          modX: lockModifier(t.props, 143), modY: lockModifier(t.props, 144),
          kPrev: 0, lastX: playerX, lastY: playerY,
        });
      }
      return;
    }
    case 1346: { // rotate
      // The per-step rotation (win 0x22b940-0x22c04b). With a pivot object the
      // group orbits it, and each object also turns by the same angle unless
      // key 70 locks it (0x22bb00-0x22bb1a). Without one nothing moves: each
      // object turns in place, and a locked rotation does nothing at all
      // (0x22bf73-0x22bf7e). The pivot is read where its object is each step
      // (`turnGroup`).
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0) return;
      let deg = propFloat(t.props, P.ROTATE_DEGREES, 0)
        + propFloat(t.props, P.ROTATE_TIMES_360, 0) * 360;
      const lockRot = propBool(t.props, P.LOCK_OBJECT_ROTATION);
      const s = groupState(rt, group);
      // Aim (key 100) and follow (key 394): the angle is what points the group
      // at the target, or matches the target's rotation (0x4a6719-0x4a6828).
      // All three objects must exist, else the trigger's own degrees stand.
      // With Dynamic (key 397) and a duration the angle is found again every
      // step instead (0x4a66db-0x4a670f, `sub_21f2a0`).
      if (t.aimSrc) {
        const toPlayer = propBool(t.props, 138) || propBool(t.props, 200);
        const pivot = pickOne(rt, ...t.aimSrc.pivot), obj = pickOne(rt, ...t.aimSrc.obj);
        const target = toPlayer ? undefined : pickOne(rt, ...t.aimSrc.target);
        const refs: AimRefs | undefined = pivot && obj && (toPlayer || target) ? {
          pivot, obj, target, bounds: t.aimSrc.bounds.map((b) => pickOne(rt, ...b)),
          aim: propBool(t.props, 100), offset: propFloat(t.props, 402, 0),
        } : undefined;
        if (propBool(t.props, 397) && dur !== 0) {
          if (refs) {
            rt.tweens.push({
              kind: "dynRotate", group, refs, easing: Math.max(1, propInt(t.props, 403, 0)),
              centre: t.centre, lockRot, t: 0, dur, ...ease,
            });
          }
          return;
        }
        if (refs) deg = aimAngle(rt, refs, playerX, playerY);
      }
      // key 68 is degrees CW, like key 6; the world and the renderer are CCW
      const delta = (-deg * Math.PI) / 180;
      if (!t.centre) {
        if (lockRot) return;
        if (dur <= 0) s.spin += delta;
        else rt.tweens.push({ kind: "rotate", group, delta, t: 0, dur, ...ease, lockRot, kPrev: 0 });
        return;
      }
      if (dur <= 0) {
        turnGroup(rt, s, delta, t.centre, lockRot);
        return;
      }
      // rotations stack, exactly like moves
      rt.tweens.push({ kind: "rotate", group, delta, t: 0, dur, ...ease, centre: t.centre, lockRot, kPrev: 0 });
      return;
    }
    case 1913: { // zoom camera
      const to = propFloat(t.props, 371, 1);
      if (!(to > 0)) return;
      rt.tweens = rt.tweens.filter((w) => w.kind !== "zoom");
      if (dur <= 0) { rt.zoom = to; return; }
      rt.tweens.push({ kind: "zoom", group: -1, from: rt.zoom, to, t: 0, dur, ...ease });
      return;
    }
    case 3010: { // area tint (keys from `EnterEffectObject`: 222 length, 282 deadzone, 260/265 tint, 276 inbound, 66 detail only, 538/71 centre)
      const target = propInt(t.props, P.TARGET_GROUP_ID, 0);
      if (target <= 0) return;
      rt.areaTints = rt.areaTints.filter((a) => a.target !== target);
      rt.areaTints.push({
        target, centerGroup: propInt(t.props, 538, 0) === -1 ? -1 : propInt(t.props, P.SECONDARY_GROUP_ID, 0),
        length: Math.max(1, propFloat(t.props, 222, 0)), deadzone: propFloat(t.props, 282, 0),
        tintCh: propInt(t.props, 260, 0), amount: propFloat(t.props, 265, 0),
        inbound: propBool(t.props, 276), detailOnly: propBool(t.props, 66), t0: rt.time, dur: Math.max(0, dur),
      });
      return;
    }
    case 3006: case 3007: case 3008: case 3009: { // area move / rotate / scale / fade
      const a = parseAreaFx(t, t.id === 3006 ? "move" : t.id === 3007 ? "rotate" : t.id === 3008 ? "scale" : "fade");
      if (!a) return;
      rt.areaFx = rt.areaFx.filter((e) => e.src !== a.src);
      rt.areaFx.push(a);
      return;
    }
    case 3011: case 3012: case 3013: case 3014: case 3015: {
      // **Edit Area** (`triggerAreaEffect` win 0x227287): with "use effect
      // ID" (key 355) it takes the running effects whose effect id (225) is
      // key 51 — the first of each kind when the id is positive — and
      // otherwise the ones started by the area triggers in group 51. Every
      // value the edit trigger sets (not -99) eases there over key 10, with
      // the easing in keys 242/243.
      const target = propInt(t.props, P.TARGET_GROUP_ID, 0);
      let hit: AreaFx[];
      if (propBool(t.props, 355)) {
        const all = rt.areaFx.filter((e) => e.effectId === target);
        hit = target > 0 ? all.filter((e, i) => all.findIndex((o) => o.kind === e.kind) === i) : all;
      } else hit = rt.areaFx.filter((e) => e.srcGroups.includes(target));
      for (const e of hit) {
        for (const [key, field] of AREA_EDIT_KEYS) {
          if (!t.props.has(key)) continue;
          const to = propFloat(t.props, key, -99);
          if (to === -99) continue;
          rt.tweens = rt.tweens.filter((w) => !(w.kind === "areaEdit" && w.fxSrc === e.src && w.field === field));
          if (dur <= 0) { rt.areaFx = rt.areaFx.map((o) => (o.src === e.src ? { ...o, [field]: to } : o)); continue; }
          rt.tweens.push({
            kind: "areaEdit", fxSrc: e.src, field, group: -1, from: e[field], to, t: 0, dur,
            ease: propInt(t.props, 242, 0), rate: propFloat(t.props, 243, 2),
          });
        }
      }
      return;
    }
    case 3024: { // area stop: ends the effects carrying this effect id (key 225)
      const id = propInt(t.props, P.TARGET_GROUP_ID, 0);
      rt.areaFx = rt.areaFx.filter((e) => e.effectId !== id);
      return;
    }
    case 3033: { // animate keyframe (keys 520 time, 521/545 position, 522 rotation, 523/546 scale modifiers)
      for (const anim of t.keyframeAnims ?? []) {
        // `createKeyframeCommand` +0x7c: the time modifier has a floor; every duration is scaled by it
        const timeMod = Math.max(0.001, propFloat(t.props, 520, 1));
        rt.tweens.push({
          kind: "keyframe", group: anim.target, anim, t: 0, dur: anim.T[anim.T.length - 1] * timeMod, timeMod,
          modX: propFloat(t.props, 521, 1), modY: propFloat(t.props, 545, 1), modRot: propFloat(t.props, 522, 1),
          modSX: propFloat(t.props, 523, 1), modSY: propFloat(t.props, 546, 1), centre: t.centre,
          lastX: 0, lastY: 0, lastRot: 0, lastSX: 1, lastSY: 1, ease: 0, rate: 0, src: t.groups.length ? t.groups : undefined,
        });
      }
      return;
    }
    case 3608: {
      // **Spawn Particle** (`triggerObject` win 0x4a79ff-0x4a7b87): rotation
      // 552 ± 553 and scale 554 ± 555 roll first, then the offset 547/548
      // ± 549/550, each `base + var·(2·rand()/32767 − 1)` — four rolls
      // whatever the variances. The position group (51) takes over the
      // trigger's own spot; with Match Rotation (551) its object's rotation
      // is added. `spawnParticleTrigger` (win 0x23feb0) does the rest.
      const group = propInt(t.props, P.TARGET_GROUP_ID, 0);
      const roll = (base: number, v: number) => Math.fround(base + v * (rand01(rt) * 2 - 1));
      const rot = roll(propFloat(t.props, 552, 0), propFloat(t.props, 553, 0));
      const scale = roll(propFloat(t.props, 554, 0), propFloat(t.props, 555, 0));
      const dx = roll(propFloat(t.props, 547, 0), propFloat(t.props, 549, 0));
      const dy = roll(propFloat(t.props, 548, 0), propFloat(t.props, 550, 0));
      if (group > 0) rt.particleSpawns.push({
        group, posGroup: propInt(t.props, P.SECONDARY_GROUP_ID, 0), x: t.x, y: t.y, rot, scale,
        dx, dy, matchRot: propBool(t.props, 551),
      });
      return;
    }
    case 2062: { // camera edge
      const dir = propInt(t.props, 164, 0);
      if (dir >= 1 && dir <= 4) rt.camEdges[dir - 1] = Math.max(0, propInt(t.props, P.TARGET_GROUP_ID, 0));
      return;
    }
    case 2999: { // MG: ease the middle ground's y offset to key 29
      const to = propFloat(t.props, 29, 0);
      rt.tweens = rt.tweens.filter((w) => w.kind !== "mgOff");
      if (dur <= 0) rt.mgOffsetY = to;
      else rt.tweens.push({ kind: "mgOff", group: -1, from: rt.mgOffsetY, to, t: 0, dur, ...ease });
      return;
    }
    case 3030: rt.groundIndex = Math.max(1, Math.min(22, propInt(t.props, 533, 0))); return;
    case 3031: { const mg = propInt(t.props, 533, 0); rt.mgIndex = mg === 0 ? 0 : Math.max(1, Math.min(3, mg)); return; }
    case 3029: { // change BG
      const bg = propInt(t.props, 533, 0);
      if (bg > 0) rt.bgIndex = bg;
      return;
    }
    case 2899: { // options (`processOptionsTrigger` win 0x223d50)
      // each setting is 0 = leave as it is, 1 = on, anything else = off
      const set = (k: number, apply: (on: boolean) => void) => {
        const v = propInt(t.props, k, 0);
        if (v !== 0) apply(v === 1);
      };
      const o = rt.options;
      set(165, (on) => { rt.controlsOff[0] = on; });
      set(199, (on) => { rt.controlsOff[1] = on; });
      set(159, (on) => { o.streakAdditive = on; });
      set(160, (on) => { o.unlinkDualGravity = on; });
      set(161, (on) => { o.hideGround = on; });
      set(195, (on) => { o.hideMG = on; });
      set(162, (on) => { o.hideP1 = on; });
      // player 2 only while there is one (0x223e25)
      set(163, (on) => { if (rt.dualActive) o.hideP2 = on; });
      set(532, (on) => { o.hideAttempts = on; });
      set(575, (on) => { o.audioOnDeath = on; });
      set(576, (on) => { o.noDeathSFX = on; });
      set(593, (on) => { o.boostSlide = on; });
      // key 574 clamped to 1..10 s when on; off puts the default back (0x223efa-0x223f2c)
      set(573, (on) => { o.respawnTime = on ? Math.min(10, Math.max(1, propFloat(t.props, 574, 0))) : 0; });
      return;
    }
    case 2904: { // shader setup: key 192 resets every screen shader
      // the layer range first (0 or unset → 1 and 15), then the reset
      const zMin = propInt(t.props, 196, 0), zMax = propInt(t.props, 197, 0);
      rt.shaderZ = [Math.max(1, zMin), zMax < 1 ? 15 : zMax];
      if (propBool(t.props, 192)) {
        // the reset runs after the range is set and puts it back to 1..15
        // (`ShaderLayer::resetAllShaders`, win 0x489550)
        rt.tweens = rt.tweens.filter((w) => w.kind !== "shader");
        rt.shader = freshShaderState();
        rt.shaderZ = [1, 15];
      }
      return;
    }
    case 2909: case 2912: case 2915: case 2917: case 2924: case 2910: case 2911: case 2905: case 2907: case 2913: case 2914: case 2916: case 2919: case 2920: case 2921: case 2922: case 2923: { // screen shaders
      // (field keys per `triggerShaderCommand` m1 0x10f8e4: 176 strength,
      // 191 outer, 175 speed, 179 wave width, 180/189 target x/y, 188/190/194
      // the use-x/use-y/snap-grid flags, 51 the target id)
      const sh = rt.shader;
      const ease2 = (field: ShaderField, to: number) => {
        rt.tweens = rt.tweens.filter((w) => !(w.kind === "shader" && w.field === field));
        if (dur <= 0) { sh[field] = to; return; }
        rt.tweens.push({ kind: "shader", field, group: -1, from: sh[field], to, t: 0, dur, ...ease });
      };
      const f = (k: number) => propFloat(t.props, k, 0);
      // a field left at the editor's "unset" value is not touched (the
      // compares with -909190 at win 0x623b00); `lin` is the fields the game
      // eases with easing 0 whatever the trigger's own easing is
      const UNSET = -909190;
      const easeTo = (field: ShaderField, to: number, lin = false) => {
        if (to === UNSET) return;
        rt.tweens = rt.tweens.filter((w) => !(w.kind === "shader" && w.field === field));
        if (dur <= 0) { sh[field] = to; return; }
        rt.tweens.push({ kind: "shader", field, group: -1, from: sh[field], to, t: 0, dur, ...ease, ...(lin ? { ease: 0, rate: 0 } : {}) });
      };
      // the follow target `triggerShaderCommand` resolves first (win
      // 0x22104f): P1 -1, P2 -2, key 201 -3, else group key 51
      const target = propBool(t.props, 138) ? -1 : propBool(t.props, 200) ? -2 : propBool(t.props, 201) ? -3 : propInt(t.props, 51, 0);
      const rel = propBool(t.props, 514);
      if (t.id === 2909) {
        easeTo("glStrength", f(176), true);
        sh.glSlice = f(179); sh.glSliceX = f(191); sh.glColX = f(181); sh.glColY = f(182);
        sh.glRel = rel; sh.glSpeed = Math.max(0.001, f(175));
      } else if (t.id === 2912) {
        if (propBool(t.props, 188)) {
          sh.pxSnap = propBool(t.props, 194);
          if (sh.pxX < 1) sh.pxX = 1;
          easeTo("pxX", f(180));
          sh.pxRel = rel; sh.pxHard = propBool(t.props, 515);
        }
        if (propBool(t.props, 190)) {
          sh.pxSnap = propBool(t.props, 194);
          if (sh.pxY < 1) sh.pxY = 1;
          easeTo("pxY", f(189));
          sh.pxRel = rel; sh.pxHard = propBool(t.props, 515);
        }
      } else if (t.id === 2924) {
        if (propBool(t.props, 188)) easeTo("splitCols", f(180));
        if (propBool(t.props, 190)) easeTo("splitRows", f(189));
      } else if (t.id === 2915) {
        const ux = propBool(t.props, 188), uy = propBool(t.props, 190);
        if (ux || uy) {
          easeTo("mbFade", f(181), true); easeTo("mbIntensity", f(176), true);
          if (ux) { easeTo("mbX", f(180)); sh.mbTargetX = target; }
          if (uy) { easeTo("mbY", f(189)); sh.mbTargetY = target; }
          sh.mbDual = propBool(t.props, 194); sh.mbRel = rel; sh.mbEmpty = propBool(t.props, 515);
        }
      } else if (t.id === 2917) {
        const ux = propBool(t.props, 190), uy = propBool(t.props, 194);
        if (ux) { easeTo("piX", f(180)); easeTo("piOffX", f(290)); easeTo("piRadius", f(512)); easeTo("piModX", f(179)); }
        if (uy) { easeTo("piY", f(189)); easeTo("piOffY", f(291)); easeTo("piRadius", f(512)); easeTo("piModY", f(179)); }
        if (ux || uy) { sh.piTarget = target; sh.piTargetOn = propBool(t.props, 188); sh.piRel = rel; }
      } else if (t.id === 2910) {
        // key 188 sets x (key 180), key 190 sets y (key 189)
        if (propBool(t.props, 188)) ease2("chromX", f(180));
        if (propBool(t.props, 190)) ease2("chromY", f(189));
      } else if (t.id === 2911) {
        // (case at m1 0x10fb84: enable is key 192 clear; every field defaults
        // to 0 in `ShaderGameObject`, so an "off" twin eases them all down)
        sh.cgOn = !propBool(t.props, 192);
        ease2("cgSpeed", f(175)); ease2("cgSeg", 1 / Math.max(f(189), 0.1));
        ease2("cgStrength", f(176)); ease2("cgHeight", f(179));
        ease2("cgLine", f(191)); ease2("cgRGB", f(180));
      } else if (t.id === 2905) {
        const animate = propBool(t.props, 513);
        if (!animate) {
          sh.swT = 0;
          sh.swInvert = propBool(t.props, 184);
          sh.swTarget = propBool(t.props, 188) ? propInt(t.props, 51, -1) : -1;
        }
        const set = (field: ShaderField, v: number) => {
          if (animate) ease2(field, v);
          else { rt.tweens = rt.tweens.filter((w) => !(w.kind === "shader" && w.field === field)); sh[field] = v; }
        };
        set("swSpeed", f(175)); set("swThick", f(180)); set("swStrength", f(176)); set("swWave", f(179));
        set("swFadeIn", f(181)); set("swFadeOut", f(182)); set("swInner", f(183)); set("swOuter", f(191));
        // `triggerShockwave`: 183 the inner size, 512 the max size
        set("swMax", f(512)); set("swTimeOff", f(177)); set("swOffX", f(290)); set("swOffY", f(291));
      } else if (t.id === 2907) {
        // a non-animated (key 513) trigger restarts the line and sets its
        // fields at once; an animated one keeps the clock and eases them
        const animate = propBool(t.props, 513);
        if (!animate) {
          sh.slT = 0;
          sh.slAxis = propBool(t.props, 186); sh.slFlip = propBool(t.props, 185);
          sh.slDual = propBool(t.props, 187); sh.slInvert = propBool(t.props, 184);
        }
        const set = (field: ShaderField, v: number) => {
          if (animate) ease2(field, v);
          else { rt.tweens = rt.tweens.filter((w) => !(w.kind === "shader" && w.field === field)); sh[field] = v; }
        };
        set("slSpeed", f(175)); set("slThick", f(180)); set("slStrength", f(176)); set("slWave", f(179));
        set("slFadeIn", f(181)); set("slFadeOut", f(182)); set("slCenter", f(290)); set("slOffset", f(177));
        // `triggerShockLine` (win 0x4849f0): 177 is the time offset, 290 the
        // screen offset (one value for both axes), 512 the max size (0x2212c7)
        set("slMax", f(512));
      } else if (t.id === 2916) {
        ease2("bulge", f(176)); ease2("bulgeRadius", f(180));
      } else if (t.id === 2914) {
        sh.rbEmpty = propBool(t.props, 515);   // only-empty (+0x76a)
        ease2("rbSize", f(179)); ease2("rbFade", f(181));
      } else if (t.id === 2913) {
        rt.shader.lensTarget = propBool(t.props, 138) ? -1 : propInt(t.props, 51, 0);
        rt.shader.lensTint = propInt(t.props, 71, 0);
        ease2("lensStrength", f(176)); ease2("lensFade", f(181)); ease2("lensSize", f(179));
        ease2("lensOffX", f(290)); ease2("lensOffY", f(291));
      } else if (t.id === 2919) {
        sh.grayLum = propBool(t.props, 188);
        const tint = propBool(t.props, 190) ? propInt(t.props, 51, -1) : -1;
        if (tint >= 0) sh.grayTint = tint;
        ease2("gray", f(176));
      } else if (t.id === 2920) {
        ease2("sepia", f(176));
      } else if (t.id === 2921) {
        if (propBool(t.props, 188)) {
          sh.invClamp = propBool(t.props, 194);
          if (propBool(t.props, 190)) { ease2("invR", f(179)); ease2("invG", f(180)); ease2("invB", f(189)); }
          else { sh.invR = f(179); sh.invG = f(180); sh.invB = f(189); }
        }
        ease2("invert", f(176));
      } else if (t.id === 2922) {
        ease2("hue", f(176));
      } else {
        ease2("cr", f(176)); ease2("cg", f(191)); ease2("cb", f(175));
        ease2("br", f(179)); ease2("bg", f(180)); ease2("bb", f(189));
      }
      return;
    }
    case 2903: { // gradient
      if (propBool(t.props, 508)) { rt.gradients.clear(); return; }
      const id = propInt(t.props, 209, 0);
      if (propBool(t.props, 208)) { rt.gradients.delete(id); return; }
      rt.gradients.set(id, t.props);
      return;
    }
    case 1916: { // camera offset: key 101 is the axis (0 both, 1 x only, 2 y only)
      const axis = propInt(t.props, 101, 0);
      const set = (kind: "camOffX" | "camOffY", to: number) => {
        rt.tweens = rt.tweens.filter((w) => w.kind !== kind);
        const k = kind === "camOffX" ? "x" : "y";
        if (dur <= 0) { rt.camOffset[k] = to; return; }
        rt.tweens.push({ kind, group: -1, from: rt.camOffset[k], to, t: 0, dur, ...ease });
      };
      if (axis !== 2) set("camOffX", propFloat(t.props, 28, 0));
      if (axis !== 1) set("camOffY", propFloat(t.props, 29, 0));
      return;
    }
    case 2015: { // camera rotate: key 68 degrees, 70 add, 394 "convert" (wrap to ±180)
      const deg = propFloat(t.props, 68, 0);
      let target = propBool(t.props, 70) ? rt.camAngleTarget + deg : deg;
      rt.camAngleTarget = target;
      if (propBool(t.props, 394)) {
        const wrap = (v: number) => {
          const n = Math.ceil(Math.floor(Math.abs(v) / 180) * 0.5);
          return v < -180 ? v + 360 * n : v > 180 ? v - 360 * n : v;
        };
        rt.camAngle = wrap(rt.camAngle);
        target = rt.camAngleTarget = wrap(target);
      }
      rt.tweens = rt.tweens.filter((w) => w.kind !== "camRot");
      // an instant rotation takes the argument itself, not the added target
      // (`str s10, [x19, #0x324]` at +0x1b0 — s10 is still the argument)
      if (dur <= 0) { rt.camAngle = deg; return; }
      rt.tweens.push({ kind: "camRot", group: -1, from: rt.camAngle, to: target, t: 0, dur, ...ease });
      return;
    }
    case 2067: { // scale
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0) return;
      // `triggerTransformCommand` (win 0x21f4c0-0x21f53b): a factor of exactly
      // 0 (which is also what an absent key reads as) becomes 1; any other
      // value is used as it is, negatives included (they mirror the group)
      let fx = propFloat(t.props, P.SCALE_X_BY, 0) || 1;
      let fy = propFloat(t.props, P.SCALE_Y_BY, 0) || 1;
      // "divide by" undoes an earlier scale by the same factor
      if (propBool(t.props, P.SCALE_DIV_X)) fx = 1 / fx;
      if (propBool(t.props, P.SCALE_DIV_Y)) fy = 1 / fy;
      const s = groupState(rt, group);
      // Relative Scale (key 577, +0x754): the factor is taken against how far
      // the centre object has itself been scaled, `(f − 1) / scale + 1`
      // (0x21f567-0x21f5cf)
      if (propBool(t.props, 577) && t.centre?.groups) {
        let cx = 1, cy = 1;
        for (const g of t.centre.groups) { const c = groupState(rt, g); cx *= c.sx; cy *= c.sy; }
        if (cx !== 0) fx = (fx - 1) / cx + 1;
        if (cy !== 0) fy = (fy - 1) / cy + 1;
      }
      s.sMove = propBool(t.props, 133);
      // Relative Rotation (key 452): along the centre object's own axes
      const relRot = propBool(t.props, 452);
      if (dur <= 0) { scaleGroup(rt, group, fx, fy, t.centre, relRot); return; }
      rt.tweens.push({ kind: "scale", group, fx, fy, t: 0, dur, ...ease, kPrev: 0, centre: t.centre, relRot });
      return;
    }
    case 1007: { // alpha
      // `GJEffectManager::runOpacityActionOnGroup` (win 0x260a70): the group's
      // opacity action is replaced every time (0x260b43 / 0x260b58) — a trigger
      // with no duration lands on its target at once and ends whatever fade was
      // running (0x260b20-0x260b29). The fade is linear, with no easing argument
      // (`updateEffects` 0x25bf7d-0x25bfcc), and an absent key 35 is 0
      // (`customObjectSetup` 0x4a9d71-0x4a9da2).
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0) return;
      const s = groupState(rt, group);
      const to = propFloat(t.props, P.OPACITY, 0);
      rt.tweens = rt.tweens.filter((w) => !(w.kind === "alpha" && w.group === group));
      if (dur <= 0) s.alpha = to;
      else rt.tweens.push({ kind: "alpha", group, from: s.alpha, to, t: 0, dur, ease: 0, rate: 0, src: ease.src });
      return;
    }
    case 1049: { // toggle
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group < 0) return;
      groupState(rt, group).enabled = propBool(t.props, P.ACTIVATE_GROUP);
      return;
    }
    case 1268: { // spawn: activate the target group's spawn-triggered triggers
      // `SpawnTriggerGameObject::triggerObject` (win 0x4b91f0). The delay is key
      // 63, with key 556's variation `(rand * 2 - 1) * variation` added and the
      // sum floored at 0 (0x4b9231-0x4b9279); what the spawn that reached this
      // trigger overshot its own delay by comes off it (`[0x778]`, 0x4b92b2).
      // Nothing left to wait: the group is spawned on the spot (0x4b92be ->
      // `spawnGroup`), otherwise it joins the queue (`0x261cb0`).
      const group = propInt(t.props, P.TARGET_GROUP_ID, -1);
      if (group <= 0) return;
      let delay = Math.fround(propFloat(t.props, P.SPAWN_DELAY, 0));
      const variation = Math.fround(propFloat(t.props, 556, 0));
      if (variation !== 0) delay = Math.max(0, Math.fround(Math.fround(Math.fround(Math.fround(rand01(rt)) * 2 - 1) * variation) + delay));
      // what is left to wait, as a float32 (0x4b92a0-0x4b92ba)
      const left = Math.fround(delay - (rt.ctx?.over ?? 0));
      const item = {
        group, src: t.groups.length ? t.groups : undefined, ctl: propInt(t.props, 534, 0) || undefined, uid: t.index,
        remap: childRemap(t),
        ordered: propBool(t.props, P.SPAWN_ORDERED) || undefined,
      };
      if (left <= 0 && rt.ctx) {
        // what is left of the overshoot goes on to the group (`−(delay −
        // overshoot)` as `spawnGroup`'s time argument, 0x4b92c3-0x4b92db)
        const ctx = rt.ctx, was = ctx.over;
        ctx.over = -left;
        spawnNow(rt, item);
        ctx.over = was;
      } else rt.pending.push({ ...item, t: 0, dur: left });
      return;
    }
  }
}

type SpawnItem = Omit<TriggerRuntime["pending"][number], "t" | "dur">;

/** the spawn-triggered triggers of each group, in list order */
const spawnMembers = new WeakMap<Trigger[], Map<number, Trigger[]>>();
function membersOf(list: Trigger[], group: number): Trigger[] {
  let m = spawnMembers.get(list);
  if (!m) {
    m = new Map();
    for (const t of list) {
      if (!t.spawnTriggered) continue;
      for (const g of t.groups) { const a = m.get(g); if (a) a.push(t); else m.set(g, [t]); }
    }
    spawnMembers.set(list, m);
  }
  return m.get(group) ?? [];
}

/**
 * One spawn-triggered trigger reached by a spawn (`GJBaseGameLayer::spawnObject`,
 * win 0x21b030): not while one of its groups is off (`[0x28e]`, 0x21b05d), and
 * only once unless it is a multi trigger (0x21b06a-0x21b081).
 */
function spawnOne(rt: TriggerRuntime, t: Trigger, remap: ReadonlyMap<number, number> | undefined, x: number, y: number) {
  if (inDisabledGroup(rt, t)) return;
  if (!t.multi) {
    if (rt.activated.has(t.index)) return;
    rt.activated.add(t.index);
  }
  // The overshoot of the spawn that got here belongs to a spawn trigger alone
  // (`[0x778]`, stored only for id 1268 at 0x21b0e5-0x21b0fc): any other
  // trigger that spawns a group in turn does so with none (Instant Collision:
  // `xorps xmm3` at 0x4a7d24). Without this a spawn loop that passes through
  // one — spawn 0.0001 s -> instant collision -> the same spawn — ran its
  // second round inside the step, was dropped by the guard, and died.
  const ctx = rt.ctx, was = ctx?.over;
  if (ctx && t.id !== 1268) ctx.over = undefined;
  fire(rt, remap ? remapped(t, remap) : t, x, y);
  if (ctx) ctx.over = was;
}

/**
 * `GJBaseGameLayer::spawnGroup` (win 0x21ab80), run where it is called. A
 * group that is toggled off spawns nothing (the enabled bitset, 0x21abe5), and
 * neither does a (group, trigger, remap) key already spawned this step.
 * Outside an update (no trigger list at hand) the spawn waits for the next one.
 */
function spawnNow(rt: TriggerRuntime, item: SpawnItem) {
  const ctx = rt.ctx;
  if (!ctx) { rt.pending.push({ ...item, t: 0, dur: 0 }); return; }
  const { group, remap, ordered, src, only } = item;
  if (only) { spawnOne(rt, only, remap, ctx.x, ctx.y); return; }
  if (group <= 0 || !groupState(rt, group).enabled) return;
  // the key: the group, the spawning trigger (only with the level's 2.2
  // changes, `[0x887]`), and the trigger that began the remap chain (minus
  // the keys' last element, 0x21abf7-0x21ac1c)
  const last = remap ? remapRoot.get(remap) ?? 0 : 0;
  const key = `${group}:${ctx.uid22 ? item.uid ?? -1 : -1}:${last}`;
  if (rt.spawnGuard.has(key)) return;
  rt.spawnGuard.add(key);
  const members = membersOf(ctx.list, group);
  if (ordered) {
    // **Spawn Ordered** (key 441, `spawnObjectsInOrder` 0x21ae00): the
    // group's triggers in x order — the first now, each later one
    // (x − first x) / 311.58 s after it (the constant is the 1x speed in
    // units a second, whatever the level's speed). Dash x 13305: the toggle
    // orb's sepia flash and the trigger 150 units on that ends it, 0.48 s
    // apart in the 2.2 playthrough (45 %); fired together, the end cancelled it.
    const sorted = [...members].sort((a, b) => a.x - b.x);
    const x0 = sorted.length ? Math.fround(sorted[0].x) : 0, was = ctx.over;
    for (const t of sorted) {
      // float32 x, the float32 311.58 as a double, less the overshoot (0x21aedb-0x21aef0)
      const wait = t === sorted[0] ? 0 : Math.fround(Math.fround(Math.fround(t.x) - x0) / Math.fround(311.58) - (was ?? 0));
      if (wait > 0) rt.pending.push({ t: 0, dur: wait, group, src, remap, only: t });
      else {
        // one that is already due is spawned with no overshoot (`xorps xmm2`, 0x21af06)
        ctx.over = undefined;
        spawnOne(rt, t, remap, ctx.x, ctx.y);
        ctx.over = was;
      }
    }
    return;
  }
  for (const t of members) spawnOne(rt, t, remap, ctx.x, ctx.y);
}

/**
 * A spawn trigger's **group remap** (key 442, "from.to.from.to"): the
 * triggers it spawns act on `to` wherever they name `from`. Dash reuses one
 * spawned move/pulse pair (targets 100 and 101) for every platform: the spawn
 * at (7785, 857) remaps 100 -> 494 and 101 -> 495, and the native run at f6250
 * rides group 494 down the move's -12 ease-out — without the remap the platform
 * never moves and the player is left on air.
 */
function spawnRemap(props: Map<number, string>): ReadonlyMap<number, number> | undefined {
  const raw = props.get(P.SPAWN_REMAP);
  if (!raw) return undefined;
  const v = raw.split(".").map((n) => parseInt(n, 10));
  const m = new Map<number, number>();
  for (let i = 0; i + 1 < v.length; i += 2) if (!isNaN(v[i]) && !isNaN(v[i + 1])) m.set(v[i], v[i + 1]);
  return m.size ? m : undefined;
}

/** the spawn trigger a remap chain began at (the keys' last element, `-m_uniqueID`, win 0x4b9187) */
const remapRoot = new WeakMap<ReadonlyMap<number, number>, number>();

/**
 * The remap the group a trigger spawns runs under.
 *
 * `SpawnTriggerGameObject::updateRemapKeys` (win 0x4b90f0) builds a spawn
 * trigger's keys as [its own remap, the keys it was spawned under..., the
 * root trigger], and `applyRemap` walks them in that order reading each
 * field's already rewritten value — so the trigger's own remap applies first
 * and each enclosing one after it. Reset Remap (key 581, `[0x788]`) drops the
 * inherited part. Any other trigger hands on the keys it was given, except an
 * Instant Collision without key 600, which passes none (0x4a7c83-0x4a7d2a).
 */
function childRemap(t: Trigger): ReadonlyMap<number, number> | undefined {
  const outer = t.inRemap;
  if (t.id !== 1268) return t.id === 3609 && !propBool(t.props, 600) ? undefined : outer;
  const own = spawnRemap(t.props), reset = propBool(t.props, 581);
  if (!own) return reset ? undefined : outer;
  // one map per (trigger, enclosing remap), so the copies made under it are reused
  const under = outer && !reset ? outer : undefined;
  let made: WeakMap<Trigger, ReadonlyMap<number, number>> | undefined = under ? childRemaps.get(under) : rootRemaps;
  if (!made) childRemaps.set(under!, made = new WeakMap());
  const had = made.get(t);
  if (had) return had;
  const m = new Map<number, number>();
  made.set(t, m);
  if (outer && !reset) {
    for (const [from, to] of own) m.set(from, outer.get(to) ?? to);
    for (const [from, to] of outer) if (!m.has(from)) m.set(from, to);
    remapRoot.set(m, remapRoot.get(outer) ?? t.index + 1);
  } else {
    for (const [from, to] of own) m.set(from, to);
    remapRoot.set(m, t.index + 1);
  }
  return m;
}

const rootRemaps = new WeakMap<Trigger, ReadonlyMap<number, number>>();
const childRemaps = new WeakMap<ReadonlyMap<number, number>, WeakMap<Trigger, ReadonlyMap<number, number>>>();
const remapCopies = new WeakMap<ReadonlyMap<number, number>, Map<Trigger, Trigger>>();

/** the keys `applyRemap` rewrites on every object (win 0x21b260-0x21b911) */
const REMAP_KEYS = [P.TARGET_GROUP_ID, P.SECONDARY_GROUP_ID, 80, 95, 534, 76];
/** and the ones it rewrites by object id (the switch at 0x21b911) */
const REMAP_KEYS_BY_ID = new Map<number, number[]>();
for (const [ids, keys] of [
  [[901], [395]],
  [[1346], [401, 516, 517, 518, 519]],
  [[2903], [203, 204, 205, 206, 209]],
  [[3602, 3603], [392, 455, 457, 416]],
  [[1934, 3605], [392, 455, 457, 416, 432]],
  [[3006, 3007, 3008, 3009, 3010, 3017, 3018, 3019, 3020, 3021, 3023], [225, 344, 343]],
  [[3016, 3660, 3661], [366, 560, 565]],
  [[3604], [447, 525]],
] as [number[], number[]][]) for (const id of ids) REMAP_KEYS_BY_ID.set(id, keys);

/**
 * `t` as `GJBaseGameLayer::applyRemap` (win 0x21b1c0) leaves it for the one
 * `triggerObject` call: every id field above that has an entry in the remap
 * is swapped, an id with no entry stays. A Random or Sequence trigger's
 * group list (2068 / 3607) has its groups swapped too (`remapChanceObjects`
 * 0x4b40d0). The copy remembers the remap, to hand on to what it spawns.
 */
function remapped(t: Trigger, remap: ReadonlyMap<number, number>): Trigger {
  let copies = remapCopies.get(remap);
  if (!copies) remapCopies.set(remap, copies = new Map());
  let copy = copies.get(t);
  if (!copy) copies.set(t, copy = remapOnce(t, remap));
  return copy;
}
function remapOnce(t: Trigger, remap: ReadonlyMap<number, number>): Trigger {
  let props: Map<number, string> | null = null;
  const swap = (key: number) => {
    const raw = t.props.get(key);
    if (raw === undefined) return;
    const to = remap.get(parseInt(raw, 10));
    if (to === undefined) return;
    props ??= new Map(t.props);
    props.set(key, String(to));
  };
  for (const key of REMAP_KEYS) swap(key);
  const more = REMAP_KEYS_BY_ID.get(t.id);
  if (more) for (const key of more) swap(key);
  if (t.id === 2068 || t.id === 3607) for (const key of [152, 435]) {
    const raw = t.props.get(key);
    if (!raw) continue;
    const v = raw.split(".");
    let changed = false;
    for (let i = 0; i < v.length; i += 2) {
      const to = remap.get(parseInt(v[i], 10));
      if (to !== undefined) { v[i] = String(to); changed = true; }
    }
    if (changed) { props ??= new Map(t.props); props.set(key, v.join(".")); }
  }
  // what the trigger worked out from its group ids at load follows the swapped ids
  return props ? { ...t, ...t.rederive?.(props), props, inRemap: remap } : { ...t, inRemap: remap };
}

/**
 * Fire every touch trigger (key 11) the player's box is inside.
 *
 * `GJBaseGameLayer::playerTouchedTrigger` (m1 `0x1009c8`) is reached from
 * `collisionCheckObjects` +1508 when the player's rect overlaps a trigger
 * object whose `m_isTouchTriggered` is set, and it keeps a (player, object)
 * pair list so one touch fires it once.
 *
 * The pair is (trigger, player) — each player of a dual fires it once — or
 * (trigger, 0) under Single P Touch, key 284 (win 0x217f99-0x217fb8). In
 * `touched` player 1's (and a shared) pair is the trigger's index, player
 * 2's is −(index + 1).
 *
 * APPROXIMATION: the re-arm. A **multi trigger** (key 87) re-arms when its
 * player leaves it (the game re-arms a pair not touched on the previous
 * frame, the map at layer+0x4f0); a shared pair re-arms when player 1 is
 * off it, whatever player 2 does.
 */
export function fireTouchTriggers(
  rt: TriggerRuntime, triggers: Trigger[],
  box: { x: number; y: number; hw: number; hh: number },
) {
  // Only the touch triggers, in x order, so this step costs a binary search
  // and a couple of comparisons rather than a scan of every trigger — it runs
  // 240x a second per autopilot clone.
  const list = touchList(triggers);
  if (!list.length) return;
  let lo = 0, hi = list.length;
  const left = box.x - box.hw - TOUCH_MAX_HW;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].x < left) lo = mid + 1; else hi = mid;
  }
  for (let i = lo; i < list.length; i++) {
    const t = list[i];
    if (t.x - t.hw > box.x + box.hw) break; // sorted by x
    if (t.x + t.hw < box.x - box.hw) continue;
    if (Math.abs(t.y - box.y) > t.hh + box.hh) continue;
    const key = t.singleTouch || rt.activator !== 2 ? t.index : -(t.index + 1);
    if (rt.touched.has(key)) continue;
    rt.touched.add(key);
    fire(rt, t, box.x, box.y);
  }
  // a multi trigger re-arms once the player is off it; the set is tiny, so
  // this is cheaper than widening the scan
  for (const key of rt.touched) {
    if (rt.activator === 2 ? key >= 0 : key < 0) continue;
    const i = key < 0 ? -key - 1 : key;
    const t = triggers[i];
    if (!t || !(t.multi || t.id === 3640)) continue;
    const on = Math.abs(t.x - box.x) <= t.hw + box.hw
      && Math.abs(t.y - box.y) <= t.hh + box.hh;
    if (on) continue;
    rt.touched.delete(key);
    // a state block no longer touched this tick spawns its "off" group, key
    // 71, and is dropped from the layer's list (the loop at win 0x238880)
    if (t.id === 3640) {
      const g = propInt(t.props, 71, 0);
      if (g > 0) spawnNow(rt, { group: g, src: t.groups.length ? t.groups : undefined, remap: childRemap(t), uid: t.index });
    }
  }
}

/** the widest trigger box in any of the 22 levels is one block */
const TOUCH_MAX_HW = 60;
/** the touch triggers of a list, cached on the list itself */
const touchLists = new WeakMap<Trigger[], Trigger[]>();
function touchList(triggers: Trigger[]): Trigger[] {
  let l = touchLists.get(triggers);
  if (!l) touchLists.set(triggers, (l = triggers.filter((t) => t.touch)));
  return l;
}

/**
 * Advance the runtime. `triggers` must be the sorted list from
 * `buildTriggers`; everything at or behind `playerX` that has not fired yet
 * fires now.
 */
/** each channel's x list, in its sorted order, built once per trigger list */
const byChannel = new WeakMap<Trigger[], Map<number, Trigger[]>>();
function channelList(triggers: Trigger[], channel: number): Trigger[] {
  let m = byChannel.get(triggers);
  if (!m) {
    m = new Map();
    for (const t of triggers) {
      if (t.spawnTriggered || t.touch) continue;
      let l = m.get(t.channel);
      if (!l) m.set(t.channel, (l = []));
      l.push(t);
    }
    byChannel.set(triggers, m);
  }
  return m.get(channel) ?? [];
}

/**
 * Fire the position triggers the player has passed.
 *
 * **Only the active channel's triggers fire, and "passed" follows the direction
 * of travel** — Dash, native: the Rotate Gameplay trigger at (2265, 226) turns
 * the player downward and makes channel 1 active; channel 0's triggers then
 * wait, and the one channel-1 trigger at (2143.5, 135) fires the frame the
 * descending player's y reaches 135 (f1816, 134.32) — 89 units from it in y,
 * so neither an x test nor a touch could have fired it.
 *
 * `GJBaseGameLayer::checkSpawnObjects` (win 0x21a8f0): the active channel's
 * list is walked from its cursor and stops at the first trigger not yet passed
 * (0x21aa1f), so a trigger sorted later never fires before an earlier one. The
 * test is on x, or on y while the player is sideways (`[0x9c3]`, 0x21aa4e),
 * as float32, and is turned round by the channel's flag alone — the player's
 * reverse state is not read (0x21aa57-0x21aac6). The channel is read again
 * after every trigger (0x21ab74 -> 0x21a960).
 */
/**
 * A trigger in a toggled-off group is disabled like any other object in it and
 * does not fire as the player passes (the sweep moves on, so it stays unfired).
 * Deadlocked: the toggle at x=14925 that removes group 85's slab sits in group
 * 84, switched off at x=6465 and back on only by a touch trigger the real run
 * never touches — natively the slab is still there at x=15705 (f10608).
 */
function inDisabledGroup(rt: TriggerRuntime, t: Trigger): boolean {
  for (const g of t.groups) if (!groupState(rt, g).enabled) return true;
  return false;
}

/** has the player at float32 (px, py) passed `t`, as channel `ch` tests it (win 0x21a9f1-0x21aac6)? */
function hasPassed(rt: TriggerRuntime, ch: number, t: Trigger, px: number, py: number, sideways: boolean): boolean {
  const at = Math.fround(sideways ? t.y : t.x), p = sideways ? py : px;
  return rt.flipped.has(ch) ? at >= p : p >= at;
}

/**
 * The End trigger (3600) the walk of the active channel reaches with the
 * player here, if any: for the sim, which ends the level on the step the
 * player passes one rather than on the next step's update.
 */
export function endTriggerReached(rt: TriggerRuntime, triggers: Trigger[], playerX: number, playerY: number, sideways: boolean): Trigger | undefined {
  const ch = rt.channel, px = Math.fround(playerX), py = Math.fround(playerY);
  const list = ch === 0 ? triggers : channelList(triggers, ch);
  for (let i = ch === 0 ? rt.next : rt.cursors.get(ch) ?? 0; i < list.length; i++) {
    const t = list[i];
    if (t.spawnTriggered || t.touch || t.channel !== ch) continue;
    if (!hasPassed(rt, ch, t, px, py, sideways)) return undefined;
    if (t.id === 3600 && !inDisabledGroup(rt, t)) return t;
  }
  return undefined;
}

function firePassed(rt: TriggerRuntime, triggers: Trigger[], playerX: number, playerY: number) {
  const px = Math.fround(playerX), py = Math.fround(playerY);
  let sideways = !!rt.playerSideways;
  for (;;) {
    const ch = rt.channel, list = ch === 0 ? triggers : channelList(triggers, ch);
    let cur = ch === 0 ? rt.next : rt.cursors.get(ch) ?? 0;
    // channel 0's cursor runs over the whole list, past what is not in its x list
    if (ch === 0) while (cur < list.length && (list[cur].spawnTriggered || list[cur].touch || list[cur].channel !== 0)) cur++;
    const t = list[cur];
    const hit = t && hasPassed(rt, ch, t, px, py, sideways);
    if (ch === 0) rt.next = hit ? cur + 1 : cur; else if (hit) rt.cursors.set(ch, cur + 1);
    if (!hit) return;
    // one in a group that is off is passed over, not fired (`[0x28e]`, 0x21aad8)
    if (inDisabledGroup(rt, t)) continue;
    const turns = rt.rotations.length;
    fire(rt, t, playerX, playerY);
    // a Rotate Gameplay trigger has turned the player before the next test
    if (rt.rotations.length > turns) { const g = rt.rotations[rt.rotations.length - 1].ground; sideways = g === 3 || g === 4; }
  }
}

/**
 * `teleported`: the player's last step was a jump (portal or spider teleport),
 * not a movement. `GJBaseGameLayer::update` (m1 0x1232e8..0x123324) zeroes the
 * y delta it hands the lock-to-player moves when it differs from the
 * player's own expected movement by more than 16 substeps' worth.
 */
/**
 * Lock to Camera (Move keys 141 / 142): carry each running locked move by the
 * camera's movement times its modifier (keys 143 / 144); the y share is
 * rounded to float32, as the game's is (win 0x25f6f4).
 *
 * The game measures the movement of the camera's centre (`m_cameraPosition`
 * plus half the window over the zoom, win 0x23e4e9-0x23e595) once a physics
 * step and the moves use the previous step's (0x2382ba-0x2382ee).
 * APPROXIMATION: the port places its camera once a frame, outside the
 * simulation, so the scene hands this the whole frame's movement right after
 * placing it, and a headless run (no camera) never moves these groups.
 */
/**
 * The Options trigger's settings, as `GJBaseGameLayer` keeps them: hide the
 * ground (161, `toggleGroundVisibility`), the middleground (195), player 1 or 2
 * (162 / 163), the attempt count (532); the trail drawn additive (159); a
 * respawn delay in seconds (573 / 574, 0 = the game's own); the music kept on
 * death (575) and the death sound skipped (576); unlink dual gravity (160)
 * stops a flip carrying over to the partner. Boost slide (593) is recorded only.
 */
export interface LevelOptions {
  streakAdditive: boolean; unlinkDualGravity: boolean;
  hideGround: boolean; hideMG: boolean; hideP1: boolean; hideP2: boolean; hideAttempts: boolean;
  audioOnDeath: boolean; noDeathSFX: boolean; boostSlide: boolean;
  respawnTime: number;
}
export function freshOptions(): LevelOptions {
  return {
    streakAdditive: false, unlinkDualGravity: false, hideGround: false, hideMG: false, hideP1: false, hideP2: false,
    hideAttempts: false, audioOnDeath: false, noDeathSFX: false, boostSlide: false, respawnTime: 0,
  };
}

export function moveWithCamera(rt: TriggerRuntime, dx: number, dy: number) {
  if (dx === 0 && dy === 0) return;
  for (const w of rt.tweens) {
    if (w.kind !== "move" || (!w.camX && !w.camY)) continue;
    const s = groupState(rt, w.group);
    if (w.camX && !w.lockX) s.dx += w.modX * dx;
    if (w.camY && !w.lockY) s.dy += Math.fround(w.modY * dy);
  }
}

export function updateTriggers(
  rt: TriggerRuntime, triggers: Trigger[], playerX: number, dt: number, playerY = 0,
  teleported = false,
) {
  rt.time += dt;
  rt.spawnGuard.clear();
  {
    const r = rt.yRing;
    r.acc = Math.fround(r.acc + dt);
    if (r.acc >= Math.fround(0.01)) { r.acc = Math.fround(r.acc - Math.fround(0.01)); r.idx++; }
    r.buf[r.idx % 200] = Math.fround(playerY);
  }
  rt.lastTriggerX = playerX;
  const ctx: NonNullable<TriggerRuntime["ctx"]> = rt.ctx = { list: triggers, x: playerX, y: playerY, uid22: rt.uid22 };
  stepTimers(rt, dt);
  // the chromatic glitch's own clock (`preChromaticGlitchShader` m1 0x34ff24, kept under 1000)
  if (rt.shader.cgOn && rt.shader.cgSpeed !== 0) rt.shader.cgTime = (rt.shader.cgTime + dt * rt.shader.cgSpeed) % 1000;
  // the shock line's clock (`preShockLineShader` m1 0x34f3b8)
  if (rt.shader.slStrength > 0) rt.shader.slT += dt * rt.shader.slSpeed;
  // the shock wave's (`preShockWaveShader` m1 0x34ee64)
  if (rt.shader.swStrength > 0) rt.shader.swT += dt * rt.shader.swSpeed;
  if (rt.cameraStatic) rt.cameraStatic.t += dt;
  if (rt.viewStatic) rt.viewStatic.t += dt;
  if (rt.viewStaticOther) rt.viewStaticOther.t += dt;

  // pulses in flight age; a finished one stops overlaying its target
  if (rt.pulses.length) {
    for (const p of rt.pulses) if (!p.paused) p.t += dt;
    const live = rt.pulses.filter((p) => p.t <= pulseDuration(p));
    if (live.length !== rt.pulses.length) {
      rt.pulses = live;
      reindexPulses(rt);
    }
  }

  // a shake in flight runs down; the scene reads `strength` while it lasts
  if (rt.shake.remaining > 0) {
    rt.shake.remaining -= dt;
    if (rt.shake.remaining <= 0) {
      rt.shake.remaining = 0;
      rt.shake.strength = 0;
    }
  }

  firePassed(rt, triggers, playerX, playerY);

  // Spawns that have come due, oldest first, and only those queued before this
  // pass (`GJEffectManager::updateSpawnTriggers`, win 0x261da0: the count is
  // taken at entry, 0x261dcd-0x261df6, and the loop runs forward). The game
  // runs this first in a tick and tests the position triggers last
  // (`checkSpawnObjects`), which is `firePassed` at the head of the next
  // update here: a spawn it queues counts this step's dt already.
  if (rt.pending.length) {
    const due: TriggerRuntime["pending"] = [], wait: TriggerRuntime["pending"] = [], fdt = Math.fround(dt);
    for (const p of rt.pending) {
      // a paused spawn's delay stands still (0x261e1f)
      if (p.paused) { wait.push(p); continue; }
      p.t += fdt;
      (p.t >= p.dur ? due : wait).push(p);
    }
    rt.pending = wait;
    rt.stopped = [];
    for (const p of due) {
      // a stop trigger fired by an earlier one may have dropped this one
      if (p.src && rt.stopped?.some((g) => p.src!.includes(g))) continue;
      // what it overshot its delay by is handed on (`elapsed − duration`,
      // 0x261e5a): a spawn trigger it reaches takes it off its own delay
      // (`[0x778]`, stored for id 1268 alone, 0x21b0e5-0x21b0fc). Nothing else
      // sees it: an action a spawn starts has its first step like any other
      // (`[0x1b0]`, set at 0x257845 and tested at 0x25792e).
      ctx.over = p.dur > 0 ? p.t - p.dur : undefined;
      spawnNow(rt, p);
      ctx.over = undefined;
    }
    rt.stopped = undefined;
  }

  // `processMoveActionsStep` (win 0x22b5d0) runs a step's actions by kind:
  // dynamic rotations (0x22b6fb), scales (0x22b706), rotations (0x22b70e),
  // dynamic moves (0x22b71b), then moves (0x22b723) and the follows. So a
  // rotation swings about where its pivot was before this step's move.
  for (let phase = 0; phase < 5; phase++)
  for (let i = rt.tweens.length - 1; i >= 0; i--) {
    const w = rt.tweens[i];
    if ((TWEEN_PHASE[w.kind] ?? 4) !== phase) continue;
    // **An action starts moving on the step after the one that fired it**:
    // Geometrical Dominator f5813, a ship lands on a platform that group 11's
    // move is lowering and is carried down exactly one step behind where the
    // port's same-step start had it (the carry is `carryOnGround` in sim.ts).
    // With the carry in, this took resync faults 84 -> 83; without it the
    // lag alone looked a fault worse, which is why it was once rejected.
    if (w.paused) continue;
    if (!w.started) { w.started = true; continue; }
    if (w.kind === "dynMove" || w.kind === "dynRotate") {
      // `processDynamicObjectActions` (win 0x22e280): over once its time is
      // up (a duration of -1 never is), else the clock moves on by at most
      // what is left and the step is worked out from where things are now
      const forever = w.dur === -1, s = groupState(rt, w.group);
      if (!forever && w.dur - w.t <= 0) { rt.tweens.splice(i, 1); continue; }
      if (!forever) w.t += Math.min(w.dur - w.t, dt);
      if (w.kind === "dynMove") {
        // the share of the remaining gap this step pays: the eased time gained
        // over the eased time left (0x22e522-0x22e597); without a duration, all
        const now = forever ? 0 : easedValue(w.t / w.dur, w.ease, w.rate) * w.dur, left = w.dur - w.last;
        const share = w.dur <= 0 ? 1 : left === 0 ? 0 : (now - w.last) / left;
        const from = pointNow(w.from, rt), to = w.to ? pointNow(w.to, rt) : { x: playerX, y: playerY };
        let dx = to.x - from.x, dy = to.y - from.y;
        if (w.direction) {
          // the heading now, and the distance still unpaid (0x22e5d9-0x22e62f)
          const len = Math.hypot(dx, dy), d = (w.dur <= 0 ? 1 : left / w.dur) * w.distance;
          dx = len > 0 ? dx / len * d : 0;
          dy = len > 0 ? dy / len * d : 0;
        }
        w.last = now;
        s.dx += dx * share; s.dy += dy * share;
      } else {
        // the angle still wanted, over key 403 (at least 1) (0x22e6e6-0x22e70a)
        const rad = -(aimAngle(rt, w.refs, playerX, playerY) / w.easing) * Math.PI / 180;
        if (w.centre) turnGroup(rt, s, rad, w.centre, w.lockRot);
        else if (!w.lockRot) s.spin += rad;
      }
      continue;
    }
    w.t += dt;
    // Completion is decided by TIME, and the last step uses k = 1 exactly.
    //
    // Testing the *eased* value instead is wrong in both directions: elastic
    // and back curves cross above 1 partway through — that overshoot is the
    // whole point of them — and would end the move early, frozen mid-overshoot;
    // while ExponentialInOut tops out at 1 - 2^-11 and so would never end at
    // all, leaving the group 0.05% short and the tween running forever.
    // a duration of -1 (a lock that runs until stopped) never completes; its
    // displacement part counts as complete at once (`step` clamps the duration
    // to a tiny positive number for the progress, m1 0x447324..0x447334)
    const forever = w.kind === "move" && w.dur === -1;
    const done = !forever && w.t >= w.dur;
    const k = done || forever ? 1 : easedValue(w.t / w.dur, w.ease, w.rate);
    if (w.kind === "color") {
      // `ColorAction::step` (win 0x258f90): linear in elapsed / duration, each
      // channel `(int)((float)(to − from) · k + from)`, the opacity a float
      const c = colorState(rt, w.ch);
      const kl = done ? 1 : Math.fround(Math.fround(w.t) / Math.fround(w.dur));
      const lerp = (a: number, b: number) => Math.trunc(Math.fround(Math.fround((Math.trunc(b) - Math.trunc(a)) * kl) + Math.trunc(a)));
      c.r = lerp(w.from.r, w.to.r);
      c.g = lerp(w.from.g, w.to.g);
      c.b = lerp(w.from.b, w.to.b);
      c.opacity = Math.fround(Math.fround((w.to.opacity - w.from.opacity) * kl) + w.from.opacity);
    } else if (w.kind === "move") {
      const s = groupState(rt, w.group);
      // Each move contributes an *increment*, so two running on one group both
      // apply — the original stacks its move actions, and Geometrical Dominator
      // spawns exactly such a pair (a rise plus a lock-to-player) on group 96.
      // Whatever a lock accumulated stays put once the move ends.
      // `prepareMoveActions` (m1 0x27de38, 0x27e1b0..0x27e1fc): the lock adds the
      // modifier times the player's movement; a teleporting step's y movement is 0
      // An axis locked to the player or to the camera takes nothing of the
      // move's own distance: one flag per axis, set by either lock
      // (`createMoveCommand` 0x25c8c5-0x25c8eb), skips its eased share in
      // `GroupCommandObject2::step` (0x257aee x, 0x257aa7 y). Skeletal
      // Shenanigans' black foreground (move y 750 with both camera locks)
      // climbed over the screen while this added the 750 as well.
      const ownX = w.lockX || w.camX ? 0 : (k - w.kPrev) * (w.toX - w.fromX);
      const ownY = w.lockY || w.camY ? 0 : (k - w.kPrev) * (w.toY - w.fromY);
      s.dx += ownX + (w.lockX ? w.modX * (playerX - w.lastX) : 0);
      s.dy += ownY + (w.lockY && !teleported ? w.modY * (playerY - w.lastY) : 0);
      w.kPrev = k;
      w.lastX = playerX;
      w.lastY = playerY;
    } else if (w.kind === "follow") {
      const at = pointNow(w.leader, rt), s = groupState(rt, w.group);
      s.dx += w.modX * (at.x - w.lastDx);
      s.dy += w.modY * (at.y - w.lastDy);
      w.lastDx = at.x;
      w.lastDy = at.y;
    } else if (w.kind === "followY") {
      // the delayed y is `floorf(delay / 0.01f)` slots back in player 1's
      // ring (`yRing`), at most 199 (win 0x22e0c2-0x22e135); no delay reads
      // the player's y now
      let aim = playerY;
      if (w.delay > 0) {
        const back = Math.max(0, Math.min(199, Math.floor(Math.fround(Math.fround(w.delay) / Math.fround(0.01)))));
        aim = rt.yRing.buf[((rt.yRing.idx % 200) - back + 200) % 200];
      }
      const cur = centreOfPoints([w.anchor], rt)!.y;
      const share = Math.min(1, Math.max(0, 60 * dt * w.speed)), cap = 60 * dt * w.maxSpeed;
      let d = aim === 0 ? 0 : (aim + w.offset - cur) * share;
      if (cap > 0) d = Math.max(-cap, Math.min(cap, d));
      groupState(rt, w.group).dy += d;
    } else if (w.kind === "keyframe") {
      // The pose is relative to keyframe 0; the path's offset moves the
      // group. It turns and scales about its parent: `playKeyframeAnimation`
      // (win 0x217bc0) hands `createKeyframeCommand` `tryGetMainObject` of the
      // trigger's centre group (+0x5cc, key 71), and with none — null — each
      // object turns and scales in place, as with the Rotate and Scale
      // triggers. Keyframe 0's own spot is only where the editor markers sit
      // (Orbit's black orb at x 3990: its keyframes are at x 34187, and
      // scaling about them threw the orb hundreds of units off its path).
      // APPROXIMATION: the pivot is where the parent was placed.
      const at = (done ? w.dur : w.t) / w.timeMod;
      const p = keyframePose(w.anim, at);
      const sp = w.anim.spawn;
      if (sp) {
        // a keyframe's group spawns once the segment into it is complete, or
        // 95 % complete with Prox (0x25fed6-0x25ff65)
        const seg = done ? { i: sp.length, e: 0 } : keyframeSegment(w.anim, at);
        for (let j = (w.fired ?? 0) + 1; j < sp.length; j++) {
          const q = sp[j];
          if (!(seg.i >= j || (seg.i === j - 1 && q?.prox && seg.e > 0.95))) break;
          w.fired = j;
          // APPROXIMATION: the delay is taken as seconds from the arrival
          if (q) rt.pending.push({ t: 0, dur: Math.max(0, q.delay), group: q.group });
        }
      }
      const s = groupState(rt, w.group);
      const x = p.x * w.modX, y = p.y * w.modY, r = p.rot * w.modRot;
      const fx = 1 + (p.sx - 1) * w.modSX, fy = 1 + (p.sy - 1) * w.modSY;
      s.dx += x - w.lastX; s.dy += y - w.lastY;
      if (r !== w.lastRot) {
        const d = -(r - w.lastRot) * Math.PI / 180; // key 6 is degrees clockwise
        if (w.centre) { s.rot += d; s.cx = w.centre.x; s.cy = w.centre.y; s.lockRot = false; } else s.spin += d;
      }
      if (fx !== w.lastSX || fy !== w.lastSY) {
        s.sx *= fx / w.lastSX; s.sy *= fy / w.lastSY;
        if (w.centre) { s.scx = w.centre.x; s.scy = w.centre.y; s.scaleOwn = false; } else s.scaleOwn = true;
      }
      w.lastX = x; w.lastY = y; w.lastRot = r; w.lastSX = fx; w.lastSY = fy;
    } else if (w.kind === "zoom") {
      rt.zoom = w.from + (w.to - w.from) * k;
    } else if (w.kind === "shader") {
      rt.shader[w.field] = w.from + (w.to - w.from) * k;
    } else if (w.kind === "areaEdit") {
      // (a new object each time: snapshots share the old ones)
      const v = w.from + (w.to - w.from) * k, src = w.fxSrc, field = w.field;
      rt.areaFx = rt.areaFx.map((o) => (o.src === src ? { ...o, [field]: v } : o));
    } else if (w.kind === "mgOff") {
      rt.mgOffsetY = w.from + (w.to - w.from) * k;
    } else if (w.kind === "camOffX") {
      rt.camOffset.x = w.from + (w.to - w.from) * k;
    } else if (w.kind === "camOffY") {
      rt.camOffset.y = w.from + (w.to - w.from) * k;
    } else if (w.kind === "camRot") {
      rt.camAngle = w.from + (w.to - w.from) * k;
    } else if (w.kind === "scale") {
      // factors compound: the group is at 1 + (f-1)·k of its start
      // (a negative factor passes through 0 on the way: the game holds the
      // running factor at least 0.01 from 0, and 0 itself at +0.01)
      const m = (f: number, q: number) => { const v = 1 + (f - 1) * q; return Math.abs(v) < 0.01 ? (v < 0 ? -0.01 : 0.01) : v; };
      scaleGroup(rt, w.group, m(w.fx, k) / m(w.fx, w.kPrev), m(w.fy, k) / m(w.fy, w.kPrev), w.centre, w.relRot);
      w.kPrev = k;
    } else if (w.kind === "rotate") {
      const s = groupState(rt, w.group);
      if (!w.centre) s.spin += (k - w.kPrev) * w.delta;
      else turnGroup(rt, s, (k - w.kPrev) * w.delta, w.centre, w.lockRot);
      w.kPrev = k;
    } else {
      groupState(rt, w.group).alpha = w.from + (w.to - w.from) * k;
    }
    if (done) rt.tweens.splice(i, 1);
  }
  rt.advTick++;
  if (rt.advFollow.length) stepAdvFollow(rt, dt * 240, playerX, playerY);
}

/**
 * `GJBaseGameLayer::gameEventTriggered` (win 0x231ff0): the listeners of
 * (event, material, player) spawn their groups, once a step per key; an event
 * with a player then also reaches the listeners that name no player.
 */
export function gameEvent(rt: TriggerRuntime, event: number, material = 0, player = 0) {
  if (!rt.eventListeners.size) return;
  const key = `${event}:${material * 10000 + player}`;
  if (rt.eventFired.get(key) !== rt.advTick) {
    rt.eventFired.set(key, rt.advTick);
    for (const l of rt.eventListeners.get(key) ?? []) {
      if (l.group > 0 && !l.paused) spawnNow(rt, { group: l.group, src: l.src, remap: l.remap });
    }
  }
  if (player !== 0) gameEvent(rt, event, material, 0);
}

/** `sub_22e8b0`: an angle folded into ±`half` */
function wrapAngle(a: number, half: number): number {
  if (a < -half) return a + Math.floor(Math.abs(a) / half * 0.5 + 0.5) * 2 * half;
  if (a > half) return a - Math.floor(Math.abs(a) / half * 0.5 + 0.5) * 2 * half;
  return a;
}

/**
 * `GJBaseGameLayer::processAdvancedFollowAction` (win 0x22f300), once per step
 * for every instance and every object of its group. `dt` is the step in 240ths
 * of a second. Each `value + variance` pair takes the object's own random
 * (`areaRandom` standing in for the game's table).
 *
 * Mode 0 (key 367) eases straight at the target; mode 1 accelerates toward it
 * with friction; mode 2 steers a heading and accelerates along it, braking
 * when the target falls outside the break angle. Then the speed cap, and the
 * object moves by its velocity.
 *
 * APPROXIMATION: player 2 is read as player 1, the corner target (key 201) and
 * the start-speed / max-range reference groups (560, 366) are not followed.
 */
/** each Advanced Follow trigger's numeric values, parsed once (keyed by its property map) */
const advNums = new WeakMap<Map<number, string>, Map<number, number>>();

/** a value with its random spread: `base + spread·random(object, key)`, the spread left out when it is 0 */
const V = (base: number, spread: number, g: number, kv: number) => base + (spread === 0 ? 0 : spread * areaRandom(g, kv));

function stepAdvFollow(rt: TriggerRuntime, dt: number, playerX: number, playerY: number) {
  const tick = rt.advTick;
  // `updateAdvancedFollow` (win 0x22f0e0) sorts the instances once one is
  // added: higher priority (key 365, trigger+0x81c) first, the tie key
  // (+0x820) is never written, so equal priorities keep their order (the
  // list is short enough for MSVC's sort to be an insertion sort)
  if (rt.advFollow.length > 1) rt.advFollow.sort((a, b) => propInt(b.t.props, 365, 0) - propInt(a.t.props, 365, 0));
  for (const inst of rt.advFollow) {
    const p = inst.t.props;
    // a trigger's values are text in its property map: each is parsed once and kept
    let nums = advNums.get(p);
    if (!nums) advNums.set(p, (nums = new Map()));
    const f = (k: number) => {
      let n = nums!.get(k);
      if (n === undefined) nums!.set(k, (n = propFloat(p, k, 0)));
      return n;
    };
    // every value this trigger uses, read once for the whole step
    const c292 = f(292), c293 = f(293), c298 = f(298), c299 = f(299), c300 = f(300), c301 = f(301), c308 = f(308), c309 = f(309);
    const c316 = f(316), c317 = f(317), c318 = f(318), c319 = f(319), c320 = f(320), c321 = f(321), c322 = f(322), c323 = f(323);
    const c324 = f(324), c325 = f(325), c326 = f(326), c327 = f(327), c328 = f(328), c329 = f(329), c330 = f(330), c331 = f(331);
    const c332 = f(332), c333 = f(333), c334 = f(334), c335 = f(335), c340 = f(340), c357 = f(357), c358 = f(358), c359 = f(359);
    const c360 = f(360), c361 = f(361), c362 = f(362), c363 = f(363), c364 = f(364), c558 = f(558), c559 = f(559), c561 = f(561);
    const c562 = f(562), c563 = f(563), c564 = f(564);
    const xOnly = propBool(p, 306), yOnly = propBool(p, 307);
    const needEnabled = propBool(p, 336), exclusive = propBool(p, 571), lowSteer = propBool(p, 337), highSteer = propBool(p, 338);
    const toTarget = propBool(p, 305), turns = propBool(p, 339);
    // `sub_2192a0`: where the target is now, or was `delay` seconds ago
    let tx: number, ty: number;
    if (inst.target === -1 || inst.target === -2) { tx = playerX; ty = playerY; }
    else if (inst.target > 0 && inst.lead) { const at = pointNow(inst.lead, rt); tx = at.x; ty = at.y; }
    else continue;
    inst.hist.push({ x: tx, y: ty });
    if (inst.hist.length > 2400) inst.hist.shift();
    const mode = propInt(p, 367, 0), startMode = propInt(p, 572, 0);
    // The table lookups of a member's step, each made once and then kept: a
    // group's state is one object until the table is refilled (`groupsGen`), a
    // physics entry until it is erased (`dead`) or its table replaced.
    let kept = inst.cache;
    if (!kept || kept.groups !== rt.groups || kept.gen !== (rt.groupsGen ?? 0) || kept.phys !== rt.advPhys) {
      kept = inst.cache = { groups: rt.groups, gen: rt.groupsGen ?? 0, phys: rt.advPhys, gs: [], pts: [], ph: [] };
    }
    for (let n = 0; n < inst.t.adv!.length; n++) {
      const m = inst.t.adv![n];
      let ph = kept.ph[n];
      if (!ph || ph.dead) {
        ph = rt.advPhys.get(m.g);
        if (!ph) rt.advPhys.set(m.g, (ph = { vx: 0, vy: 0, dx: 0, dy: 0, ang: 0, steer: 0, last: 0, excl: 0, rot: 0 }));
        kept.ph[n] = ph;
      }
      if (ph.excl >= tick) continue;
      const back = Math.round(Math.max(0, V(c292, c293, m.g, 293)) * 240);
      const tg = inst.hist[Math.max(0, inst.hist.length - 1 - back)];
      const gs = kept.gs[n] ?? (kept.gs[n] = groupState(rt, m.g));
      if (needEnabled && m.pt.groups.some((g) => !groupState(rt, g).enabled)) continue;
      if (tg.x === 0 && tg.y === 0) continue;
      pointIntoStates(m.pt, kept.pts[n] ?? (kept.pts[n] = m.pt.groups.map((g) => groupState(rt, g))), rt);
      // A follower at rest. The step below is a function of these fourteen numbers
      // and the trigger's own values alone, once the instance has started. When
      // they are bit for bit what they were at a step that changed nothing, this
      // step changes nothing either, and only its bookkeeping is done.
      const wasInit = inst.init, rs = m.rest;
      const gdx = gs.dx, gdy = gs.dy, pvx = ph.vx, pvy = ph.vy, pdx = ph.dx, pdy = ph.dy, pang = ph.ang, pst = ph.steer, prot = ph.rot;
      if (m.resting && wasInit && rs
        && Object.is(rs[0], tg.x) && Object.is(rs[1], tg.y) && Object.is(rs[2], PX) && Object.is(rs[3], PY) && Object.is(rs[4], dt)
        && Object.is(rs[5], gdx) && Object.is(rs[6], gdy) && Object.is(rs[7], pvx) && Object.is(rs[8], pvy) && Object.is(rs[9], pdx)
        && Object.is(rs[10], pdy) && Object.is(rs[11], pang) && Object.is(rs[12], pst) && Object.is(rs[13], prot)) {
        ph.last = tick;
        if (exclusive) ph.excl = tick;
        continue;
      }
      const restPX = PX, restPY = PY;
      let ddx = tg.x - PX, ddy = tg.y - PY;
      const dist = Math.hypot(ddx, ddy);
      const maxSpeed = V(c298, c299, m.g, 299), accel0 = V(c334, c335, m.g, 335) * 0.01, maxRange = V(c308, c309, m.g, 309);
      if (xOnly) ddy = 0; else if (yOnly) ddx = 0;
      if (maxRange !== 0 && maxRange < dist) continue;
      if (!inst.init) {
        const speed = rand01(rt) * c301 + c300;
        if (speed !== 0) {
          const k = advStartVelocity(rt, inst.t, m, speed, rand01(rt) * c564 + c563), sx = k.x, sy = k.y;
          if (ph.last !== 0 && startMode === 2) { if (!xOnly) ph.vy += sy; if (!yOnly) ph.vx += sx; }
          else if (ph.last === 0 || startMode === 1) { if (!xOnly) ph.vy = sy; if (!yOnly) ph.vx = sx; }
        }
      }
      inst.init = true;
      ph.last = tick;
      if (exclusive) ph.excl = tick;
      // the unit vector to the target: only modes 1 and 2 use it, and with neither
      // axis locked its length is `dist`, already worked out
      let nx = 1, ny = 0;
      if (mode === 1 || mode === 2) {
        const len = xOnly || yOnly ? Math.hypot(ddx, ddy) : dist;
        if (len) { nx = ddx / len; ny = ddy / len; }
      }
      if (mode === 2) {
        if (ph.dx === 0 && ph.dy === 0) { ph.dx = nx; ph.dy = ny; }
        let steer = V(c316, c317, m.g, 317) * 0.01;
        const steerLow = V(c318, c319, m.g, 319) * 0.01, steerHigh = V(c320, c321, m.g, 321) * 0.01;
        const rangeLow = V(c322, c323, m.g, 323), rangeHigh = V(c324, c325, m.g, 325);
        const brk = V(c326, c327, m.g, 327) * 0.01, brkAngle = V(c328, c329, m.g, 329) * Math.PI / 180;
        const brkSteer = V(c330, c331, m.g, 331) * 0.01, brkLimit = c332 + (c333 === 0 ? 0 : c333 * areaRandom(m.g, 331));
        const speed = Math.hypot(ph.vx, ph.vy);
        if (lowSteer && rangeLow >= speed) steer = steerLow;
        else if (highSteer && speed >= rangeHigh && rangeHigh > 0) steer = steerHigh;
        const diff = wrapAngle(Math.atan2(ny, nx) - Math.atan2(ph.dy, ph.dx), Math.PI);
        if (brk > 0 && Math.abs(diff) > brkAngle && speed > brkLimit) steer = brkSteer;
        ph.steer += (steer - ph.steer) / 10;
        const turn = diff >= 0 ? Math.min(ph.steer, diff) : Math.max(-ph.steer, diff);
        if (turn !== 0) {
          const a = turn * dt, c = Math.cos(a), s = Math.sin(a);
          const rx = ph.vx * c - ph.vy * s;
          if (!xOnly) ph.vy = ph.vx * s + ph.vy * c;
          if (!yOnly) ph.vx = rx;
          const h = Math.atan2(ph.dy, ph.dx) + a;
          ph.dx = Math.cos(h); ph.dy = Math.sin(h);
        }
        let accel = accel0;
        if (brk > 0 && Math.abs(diff - turn) - brkAngle > 0) {
          const bx = Math.abs(brk * ph.dx * dt), by = Math.abs(brk * ph.dy * dt);
          const cx = ph.vx >= 0 ? Math.min(ph.vx, bx) : Math.max(ph.vx, -bx);
          const cy = ph.vy >= 0 ? Math.min(ph.vy, by) : Math.max(ph.vy, -by);
          if (!xOnly) ph.vy -= cy;
          if (!yOnly) ph.vx -= cx;
          accel = 0;
        }
        if (!xOnly) ph.vy += (toTarget ? ny : ph.dy) * accel * dt;
        if (!yOnly) ph.vx += (toTarget ? nx : ph.dx) * accel * dt;
      } else {
        if (mode === 1) {
          const near = V(c359, c360, m.g, 360);
          let accel = accel0, fr = V(c558, c559, m.g, 559) * 0.01;
          if (near > 0 && near > dist) {
            const k = 1 - dist / near;
            accel = (V(c357, c358, m.g, 358) * 0.01 - accel) * k + accel;
            fr = (V(c561, c562, m.g, 562) * 0.01 - fr) * k + fr;
          }
          if (fr !== 0) {
            const k = fr * dt;
            if (!xOnly) ph.vy -= ph.vy * k;
            if (!yOnly) ph.vx -= ph.vx * k;
          }
          if (!xOnly) ph.vy += ny * accel * dt;
          if (!yOnly) ph.vx += nx * accel * dt;
        } else {
          const ease = Math.max(1, V(c361, c362, m.g, 362));
          if (!xOnly) ph.vy = ddy / ease;
          if (!yOnly) ph.vx = ddx / ease;
        }
        // the heading eases toward the velocity (keys 364 dead zone, 363 easing)
        if (dist >= c364) ph.ang = Math.atan2(ph.vy, ph.vx);
        const cur = Math.atan2(ph.dy, ph.dx);
        const h = cur + wrapAngle(ph.ang - cur, Math.PI) / Math.max(1, c363);
        ph.dx = Math.cos(h); ph.dy = Math.sin(h);
      }
      // key 339: the object turns a quarter of the way to its heading each step
      let rot = 0;
      if (turns) {
        rot = wrapAngle(90 - Math.atan2(ph.dy, ph.dx) * 180 / Math.PI + c340 - (m.rot + ph.rot), 180) * 0.25;
      }
      if (maxSpeed > 0) {
        const sp = xOnly ? Math.abs(ph.vx) : yOnly ? Math.abs(ph.vy) : Math.hypot(ph.vx, ph.vy);
        if (sp > maxSpeed) {
          const k = maxSpeed / sp;
          if (xOnly) ph.vx *= k; else if (yOnly) ph.vy *= k; else { ph.vx *= k; ph.vy *= k; }
        }
      }
      if (!yOnly) gs.dx += ph.vx * dt;
      if (!xOnly) gs.dy += ph.vy * dt;
      if (rot !== 0) {
        ph.rot += rot;
        gs.rot = -ph.rot * Math.PI / 180;
        gs.cx = m.pt.x; gs.cy = m.pt.y;
      }
      // did this step leave everything as it was? then its inputs are kept (see above)
      m.resting = wasInit && rot === 0
        && Object.is(gs.dx, gdx) && Object.is(gs.dy, gdy) && Object.is(ph.vx, pvx) && Object.is(ph.vy, pvy) && Object.is(ph.dx, pdx)
        && Object.is(ph.dy, pdy) && Object.is(ph.ang, pang) && Object.is(ph.steer, pst) && Object.is(ph.rot, prot);
      if (m.resting) {
        const r = m.rest ?? (m.rest = new Float64Array(14));
        r[0] = tg.x; r[1] = tg.y; r[2] = restPX; r[3] = restPY; r[4] = dt; r[5] = gdx; r[6] = gdy;
        r[7] = pvx; r[8] = pvy; r[9] = pdx; r[10] = pdy; r[11] = pang; r[12] = pst; r[13] = prot;
      }
    }
  }
  // then every physics entry no follower updated this frame is erased
  // (0x22f1f1: entry+0x3c below the frame counter), so a follower that stops
  // being moved starts from rest the next time
  for (const [g, ph] of rt.advPhys) if (ph.last < tick) { ph.dead = true; rt.advPhys.delete(g); }
}

/** `sub_22e950`: key 563 is degrees clockwise from up, turned by the reference object's bearing */
function advStartVelocity(
  rt: TriggerRuntime, t: Trigger, m: { pt: GroupPoint }, speed: number, dir: number,
): { x: number; y: number } {
  let ang = (90 - dir) * Math.PI / 180;
  const ref = propInt(t.props, 565, 0);
  if (ref > 0) {
    const rp = followLeaderNow(rt, t, ref), pos = pointNow(m.pt, rt);
    if (rp && (pos.x !== rp.x || pos.y !== rp.y)) ang += Math.atan2(pos.y - rp.y, pos.x - rp.x) + Math.PI / 2;
  }
  return { x: Math.cos(ang) * speed, y: Math.sin(ang) * speed };
}

/** a reference group's main object, where it is now */
function followLeaderNow(rt: TriggerRuntime, t: Trigger, group: number): { x: number; y: number } | null {
  const lead = t.advRefs?.get(group);
  return lead ? pointNow(lead, rt) : null;
}

/**
 * Whether a Rotate trigger turns this object's own facing. Solids, breakables
 * and slopes (object types 0, 21, 25) keep theirs — they only orbit — unless
 * they are no-touch (key 121) or the level allows it (`kA41`, the settings
 * byte at +0x1d1 copied to the layer's `[0x888]`, win 0x23b32b): the object's
 * `[0x36c]`, set at 0x1a0a13-0x1a0a3f and 0x23ae59-0x23ae7f, tested before
 * every rotation write (0x22bed8, 0x22bfbc).
 */
export function turnsWithGroup(level: Level, type: number, noTouch: boolean): boolean {
  if (type !== 0 && type !== 21 && type !== 25) return true;
  return noTouch || /(?:^|,)kA41,1(?:,|$)/.test(level.rawHeader);
}
