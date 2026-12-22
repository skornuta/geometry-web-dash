// The whole per-step game rule set — physics, collision, portals/orbs/pads —
// as a pure function over a snapshot-able state.
//
// `playLevel.ts` used to own this inline. It lives here instead so that it can
// be run *without a browser*: the autopilot (`scripts/autoplay.mjs`) clones a
// SimState and rolls it forward thousands of times per decision to search for
// an input sequence that survives. Anything that touches rendering, input
// devices or the DOM stays in the scene; anything that decides where the player
// ends up belongs here.
//
// Invariant worth protecting: the scene must not duplicate any rule from this
// file. If the autopilot and the real game ever disagree, this is the only
// place they can disagree about.
import {
  NATIVE_SLOPES, NATIVE_DT, DIED, newNativeSlopeState, cloneNativeSlope, nativePreCollision,
  nativePostCollision, nativeSlopeFollow, slopeHost, slopeLastPosition, slopeObjectFor, slopePlayerView, type SlopeOutcome,
} from "./nativeSlope.ts";
import { collidedWithSlopeInternal, slopeCoveredFaces, type SlopePlayer } from "../gd/slopeCollision.ts";
import type { SlopeObject } from "../gd/slopeCollision.ts";
import {
  CollisionWorld, circleVsCircle, cornersHitCircle, nearSlope, obbTouches, objectSection, overlaps, hitsHazard, touchesRect, hitsSlopeWall, resolveSolid, resolveSlope,
  slopeGradient, slopeLaunchVelocity, slopeUphill, CLIP_INSET, SLOPE_KEEP_VEL, SPECIAL_BLOCKS,
  type Box, type Collider, type Interactive,
} from "./collision.ts";
import {
  PLAYER_SIZE, MINI_SCALE, gravitySign, flipGravity,
} from "../gd/physics.ts";
import { bandEdges, bandFor, bandReach, cameraCenterForDualBall, holdsCameraY, cameraCenterForPortal, dualAnchor, GD_Y_OFFSET, maxGameplayY } from "../gd/camera.ts";
import { hitboxScale, speedConstants, SPEED_PHYSICS, SPEEDS, RAW_VELOCITY, advanceX, advanceY } from "../gd/physics.ts";
import { handOffRotation, landRotation, reverseRotation, runBallRotation, stopRotation, updateRotation } from "../gd/playerRotation.ts";
import { freshPlayer, stepPlayer, stopDash, type Gamemode, type PlayerState, type StepInput } from "../gd/gamemodes.ts";
import {
  applyPortal, activateOrb, activatePad, spiderTeleport, spiderOrbJump, SPIDER_SIZE, GAMEMODE_PORTALS, type RunState, objectFacing } from "../gd/interactives.ts";
import { checkSnapJump } from "../gd/snapjump.ts";
import { easedValue } from "../gd/easing.ts";
import { LocalWorld, boxToWorld, isIdentity, toLocal, toWorld, viewFor, type WorldView } from "./frame.ts";
import {
  buildTriggers, buildCollisionBlocks, cloneRuntime, createRuntime, resetRuntime,
  restoreRuntime, updateTriggers, fireTouchTriggers, fireOnDeath, groupState,
  pairKey, pairA, pairB, collectPickup, endTriggerInfo, endTriggerReached, type EndTriggerInfo, parseGroups, playerButton, PLAYER1_BLOCK, PLAYER2_BLOCK,
  handleBlockCollision, activateCustomRing, groupAnchor, gameEvent, groupIndex,
  type CollisionBlock, type RotateRequest, type Trigger, type TriggerRuntime,
} from "../gd/triggers.ts";
import type { Level } from "../gd/level.ts";
import { P, propBool, propFloat, propInt } from "../gd/props.ts";
import { endTriggerX, lastObjectX, levelLength } from "../gd/levelEnd.ts";

/** the game steps physics at this fixed rate */
export const STEP_HZ = 240;
export const STEP = 1 / STEP_HZ;

/**
 * Never simulate more than this much wall-clock time in one call to
 * `advanceFixedSteps` (the scene clamps `frame` to this before passing it
 * in). Without it, a long stall — a backgrounded tab, a slow device, a
 * debugger pause — would demand a burst of hundreds of catch-up steps the
 * instant the tab regains focus; capping the catch-up to 60 steps (0.25 s)
 * means the sim visibly "loses" the stalled time rather than fast-forwarding
 * through it.
 */
export const MAX_FRAME = 0.25;

/**
 * The fixed-step accumulator that decouples the sim's rate (240 Hz, always)
 * from however often the caller is woken up to advance it. The scene's
 * `requestAnimationFrame` loop calls this once per drawn frame with however
 * many seconds of wall time that frame covered (already clamped to
 * `MAX_FRAME` by the caller, so a stall does not demand a huge catch-up);
 * a 60 Hz display passes ~1/60 s a call, a 120 Hz one ~1/120 s twice as often,
 * and either way `step()` runs once per whole STEP that fits, with the
 * remainder carried in the returned accumulator. The same number of physics
 * steps — and so the same simulation result — comes out however often the
 * caller wakes, which is the whole point: render rate must never change
 * gameplay. `step()` returns `false` to stop early (the sim died mid-run).
 */
export function advanceFixedSteps(acc: number, frame: number, step: () => boolean | void): number {
  acc += frame;
  while (acc >= STEP) {
    acc -= STEP;
    if (step() === false) break;
  }
  return acc;
}

const HALF0 = PLAYER_SIZE / 2;

/** everything an attempt needs; `clone()` must copy all of it */
export interface SimState {
  player: PlayerState;
  /**
   * The player's last step was a jump rather than a movement (portal or spider
   * teleport); the next trigger update hands it to the lock-to-player moves
   * (`updateTriggers`' `teleported`), which then ignore that step's y movement.
   */
  teleportedStep?: boolean;
  /**
   * A teleport with Instant Camera (key 464, +0x779) this step:
   * `teleportPlayer` (win 0x2105c8-0x2105d1) raises the two flags that make
   * `updateCamera` drop its easing and land on the player (0x23c11c,
   * 0x23c282). The scene reads and clears it.
   */
  camSnap?: boolean;
  run: RunState;
  dead: boolean;
  /** portals fire once per attempt */
  usedPortals: Set<number>;
  /**
   * Breakable blocks (`GameObjectType` 21) smashed this attempt, by collider
   * index. They stay solid until the moment they would have killed the player,
   * then break and are gone for the rest of the attempt — see `Collider.breakable`.
   */
  destroyed: Set<number>;
  /**
   * Presentation events this step produced, for the scene to draw. The sim
   * still holds no presentation rule — this only says *that* an orb fired and
   * which one, which the scene previously had to guess by diffing `usedOrbs`.
   * That guess missed every key-99 orb, because a multi-activate orb is never
   * added to the set (A13).
   *
   * Cleared at the top of every `simStep`, so it never grows: the scene drains
   * it inside its own stepping loop, and the autopilot simply ignores it.
   */
  effects: SimEffect[];
  /**
   * Interactive indices the player was inside **last step**.
   *
   * This must be a set rebuilt every step, not a sticky map. A map keyed by
   * index is only refreshed for interactives currently near the player, so an
   * entry set to `true` while passing one stays `true` forever once the player
   * moves away in x — and that interactive can never fire again. Level 20's
   * teleport lands you on two pads you have already grazed on the way in, and
   * they silently refused to launch.
   */
  touching: Set<number>;
  collected: Set<number>;
  /** was the player overlapping an orb last step (see StepInput.onOrb) */
  onOrb: boolean;
  /**
   * `_touchedRingObject`: the ring the collision pass last saw, or null. The
   * jump it causes runs at the top of the *next* step — see `fireTouchedOrb`.
   */
  touchedOrb: Interactive | null;
  /**
   * Every ring the player is on, in the order it came onto them (+0xa38,
   * filled by `playerTouchedRing`, win 0x217eb5): what `pushButton` offers a
   * press that arrives with the player already on them.
   */
  touchedRings?: Interactive[];
  /**
   * `m_lastGroundObject`, when it is a trigger-moved solid: the collider the
   * player last landed on and where it was then. A grounded player is carried
   * by that object's movement — see `carryOnGround`.
   */
  ground: { index: number; y: number } | null;
  /**
   * Orbs already spent during the current touch. An orb fires **once** no
   * matter how many times you click it while overlapping — releasing and
   * re-pressing on the same orb must not fire it again. Entries clear when the
   * player leaves the orb, and orbs with the multi-activate flag (key 99) are
   * never added.
   */
  usedOrbs: Set<number>;
  /**
   * Was the player overlapping any pad at the end of last step? A gravity pad
   * refuses to fire while the player is already on a pad
   * (`if (player->_touchedPadObject) break;`). Levels place gravity pads in
   * overlapping pairs; without this both fire, the two flips cancel, and the
   * pair appears to do nothing at all.
   */
  onPad: boolean;
  /**
   * Why the attempt ended, for tooling only (the autopilot prints it). Not
   * cloned-sensitive: it is overwritten on every death.
   */
  deathCause?: { reason: string; id: number; x: number; y: number };
  /**
   * Rolling log of what actually fired (portals, orbs, pads, teleports) with
   * the state at the time. Tooling only — `?debug=1` shows the last few. This
   * exists because "the pad did not fire" and "the pad fired but the launch was
   * wrong" look identical from the outside, and reproducing a player's exact
   * entry velocity by guesswork does not work.
   */
  events?: { what: string; x: number; y: number; yVel: number }[];
  /** M5: live trigger state, or undefined for a level with no triggers */
  triggers?: { list: Trigger[]; rt: TriggerRuntime; level: Level; blocks: CollisionBlock[] };
  /**
   * `m_levelLength` — the percentage denominator and where the end portal
   * stands (`levelEnd.ts`). `Infinity` for a sim built without a level.
   */
  levelLength: number;
  /** last step's rise of the moving solid under the player, raw units per 1/60 s along the player's up (win +0x638) */
  rise?: number;
  /** a trigger-moved ceiling the flier bumped last step (see the ceiling carry) */
  ceiling?: { index: number; y: number; py: number; hw: number; anyMode?: boolean };
  /**
   * `m_lastGroundObject` (+0x600) as `postCollision`'s stick check uses it:
   * the solid the player last landed on, and whether it was a moving one.
   */
  stick?: { index: number; moving: boolean; material?: number };
  /** above this the player dies (`killHeightFor`) */
  killHeight: number;
  overLimit?: boolean;
  overHigh?: boolean;
  /** 2.2 force blocks (2069), world boxes — see `applyForceBlocks` */
  forces?: ForceBlock[];
  /**
   * The level's end has triggered (`PlayLayer::checkForEnd`): the player is
   * locked (`PlayerObject::lockPlayer`) and the scene animates the rest. From
   * here no rule runs for the player — it cannot move, jump or die. The
   * trigger runtime keeps going, as the original's does.
   */
  ended: boolean;
  /**
   * The ending came from a 2.2 End trigger (3600), not the end portal: the
   * real player just stays where it locked (Dash f21714 on, no pull).
   */
  endByTrigger?: boolean;
  /** that End trigger's target and options, for the scene's ending */
  endAt?: EndTriggerInfo;
  /**
   * Jumps made this attempt, both players together: every ground jump of the
   * cube, robot and ball (`updateJump` +5724 → `incrementJumps`) and every orb
   * that fires (`ringJump` +1604). Pads, UFO flaps, swing flips and spider
   * teleports do not count. `PlayLayer::incrementJumps` (m1 `0xabd0c`) keeps
   * these on `PlayLayer`, not the player, so a practice checkpoint does not
   * rewind them: `restoreSim` leaves this field alone.
   */
  jumps: number;
  /**
   * Physics steps this attempt (`GJGameState::m_currentProgress`, layer
   * +0x3b8): a timestamped level's percentage is these over its timestamp
   * (`gd/levelEnd.ts` `progressPercent`). Part of the game state, so unlike
   * `jumps` a checkpoint rewinds it.
   */
  steps: number;
  /**
   * The dual partner (player 2), present only between a dual portal (286) and
   * the next solo portal (287). It is a full `SimState` so it carries its own
   * touched/used/pad state, but it **shares** this one's trigger runtime and
   * `destroyed` set — see `simStep`.
   */
  dual?: SimState;
}

/** one thing the sim did that the scene may want to draw */
export interface SimEffect {
  kind: "orb" | "orbTouch" | "coin" | "collect" | "pad" | "spiderDash";
  /** Player slot, including events raised synchronously by simPress. */
  player: 0 | 1;
  /** Index into level.objects (not the interactive index). */
  obj: number;
  /** object id, so the scene can pick the wave's colour and radius */
  id: number;
  /** index into `CollisionWorld.interactives` */
  index: number;
  /** a collected item that spawned its own particle group (key 440): no default puff */
  ownParticle?: boolean;
  /** Resolved world coordinates at the event, including moving groups. */
  x: number;
  y: number;
  /** `spiderDash`: where the teleport ended (x, y is where it started) */
  x2?: number;
  y2?: number;
}

/**
 * A spider teleport, for the scene's `playSpiderDashEffect` (win 0x395170).
 * `fromX`/`fromY` and the player's position are in its local frame.
 */
function pushSpiderDash(root: SimState, slot: 0 | 1, p: PlayerState, fromX: number, fromY: number) {
  const a = toWorld(p, fromX, fromY), b = toWorld(p, p.x, p.y);
  root.effects.push({ kind: "spiderDash", player: slot, obj: -1, id: 0, index: -1, x: a.x, y: a.y, x2: b.x, y2: b.y });
}

/**
 * APPROXIMATION: Camera Static (1914) on y carries the free-fly band's centre
 * onto its target group, over the trigger's duration and easing. 2.2's
 * `checkCollisions` (m1 0xfe36c) takes the bounds from the camera — centre
 * ± half the view over the zoom, floor at 90 — when a camera mode is active;
 * which flag selects that path is not decoded, nor the zoom term. Evidence:
 * Dash f16012-16238 is the only stretch of any native run outside the
 * portal band, and it starts as the static camera at (17775, 1275) eases
 * onto y 765. Only y-only statics (key 101 = 2) do it: Dash's both-axis ones
 * at x=7965 moved the band where the native ball was never clamped.
 */
function followStaticCamera(s: SimState, cam: NonNullable<TriggerRuntime["cameraStatic"]>) {
  const target = groupAnchor(s.triggers!.level, s.triggers!.rt, cam.group);
  if (!target) return;
  const p = s.player;
  cam.from ??= p.cameraYCenter;
  const k = cam.dur > 0 ? easedValue(Math.min(1, cam.t / cam.dur), cam.type, cam.rate) : 1;
  p.cameraYCenter = cam.from + (target.y - cam.from) * k;
  if (s.dual) s.dual.player.cameraYCenter = p.cameraYCenter;
}

interface ForceBlock {
  x: number; y: number; hw: number; hh: number; force: number; id: number;
  /**
   * key 6 rotation (degrees) and the flip that reverses the push: `isFlipY`
   * (vtable +0x4f0 = win 0x1981b0, the sprite's `[0x2ca]`), key 5 —
   * `calculateForceToTarget` win 0x4c1fa5 / 0x4c2017
   */
  rot: number; flipY: boolean;
  /** keys 528 / 529: push away from the block's centre; scale between keys 526 and 527 by how deep the player is */
  relative: boolean; range: boolean; min: number; max: number;
  /** the Force Circle (3645) is hit as a circle of this radius; 0 for the block */
  radius: number;
  /** the level's kA39: the circle is met by centre distance */
  byCentre: boolean;
}

/**
 * `ForceBlockGameObject::calculateForceToTarget` (win 0x4c1ec0), its vertical
 * part — the only part a classic-mode player takes (`updateJump`, win
 * 0x3892df; the sideways part moves platformer players only). The push points
 * along the block's own up (rotated by key 6, reversed by a flip), or with key
 * 528 from the block's centre to the player. With key 529 its size runs from
 * key 526 to key 527 by depth: 1 − distance/radius when relative, otherwise
 * half of (depth along the push + radius) / radius.
 */
function forceY(f: ForceBlock, px: number, py: number): number {
  let ang: number;
  if (f.relative) ang = Math.atan2(f.y - py, f.x - px) + (f.flipY ? 0 : Math.PI);
  else ang = (90 - f.rot + (f.flipY ? 180 : 0)) * Math.PI / 180;
  let force = f.force;
  if (f.range) {
    const r = f.radius || Math.max(f.hw, f.hh);
    let t: number;
    if (f.relative) { const d = Math.hypot(f.x - px, f.y - py); t = r > d ? 1 - d / r : 0; }
    else t = ((Math.cos(ang) * (f.x - px) + Math.sin(ang) * (f.y - py)) + r) / r * 0.5;
    force = f.min + (f.max - f.min) * Math.min(1, Math.max(0, t));
  }
  return Math.sin(ang) * force;
}

/**
 * 2.2's force block (2069, `ForceBlockGameObject`: key 149 `m_force`). While
 * the player overlaps one it is pushed along the block's up direction by
 * `force x 0.9` raw per 60 Hz frame, added after the terminal clamp: Dash
 * (21555, 2543.78), force 4.2 — the real flipped cube gains exactly 51.03 a
 * 240 Hz step (4.2 x 0.9 x 54 / 4) on top of its gravity and tops out at
 * 861 = 810 + 51.
 */
function forceBlocksOf(level: Level): ForceBlock[] {
  const out: ForceBlock[] = [];
  const byCentre = circleVsCircle(level);
  for (const o of level.objects) {
    // The Force Circle (3645) takes the block's own branch (`collisionCheckObjects`
    // win 0x215ad6-0x215af6); it is hit as a circle of `m_objectRadius` 15
    // (`customSetup` win 0x19184f), times the larger scale when either scale is
    // not 1 (`calculateForceToTarget` win 0x4c1f29-0x4c1f55).
    if (o.id !== 2069 && o.id !== 3645) continue;
    const scale = propFloat(o.props, P.SCALE, 1);
    const sx = o.props.has(128) ? propFloat(o.props, 128, 1) : scale;
    const sy = o.props.has(129) ? propFloat(o.props, 129, 1) : scale;
    out.push({
      x: o.x, y: o.y, hw: 15 * sx, hh: 15 * sy, force: propFloat(o.props, 149, 0), id: propInt(o.props, 530, 0),
      rot: propFloat(o.props, 6, 0), flipY: propBool(o.props, 5),
      relative: propBool(o.props, 528), range: propBool(o.props, 529),
      min: propFloat(o.props, 526, 0), max: propFloat(o.props, 527, 0),
      radius: o.id === 3645 ? (sx !== 1 || sy !== 1 ? 15 * Math.max(sx, sy) : 15) : 0, byCentre,
    });
  }
  return out;
}

function killHeightFor(level?: Level): number {
  let top = 0;
  // kA37 (settings +0x1cd), or a platformer level, kA22 (+0x155) (win 0x23aed9-0x23aee2)
  const dynamic = !!level && /(?:^|,)kA(?:37|22),1(?:,|$)/.test(level.rawHeader);
  if (dynamic) for (const o of level.objects) if (o.y > top) top = o.y;
  return maxGameplayY(dynamic, top + GD_Y_OFFSET) - GD_Y_OFFSET;
}

export function createSim(startX: number, startSpeed: number, level?: Level, start?: StartPos): SimState {
  const s = newSim(start ? start.x : startX, startSpeed, level);
  if (start) loadStartPos(s, start, startSpeed);
  else applyStartSettings(s);
  return s;
}

function newSim(startX: number, startSpeed: number, level?: Level): SimState {
  return {
    levelLength: level ? levelLength(lastObjectX(level)) : Infinity,
    killHeight: killHeightFor(level),
    forces: level ? forceBlocksOf(level) : undefined,
    ended: false,
    jumps: 0,
    steps: 0,
    triggers: level
      ? {
        list: buildTriggers(level), rt: createRuntime(level), level,
        blocks: buildCollisionBlocks(level),
      }
      : undefined,
    player: {
      ...freshPlayer(startX, HALF0),
      kA32: !!level && /(?:^|,)kA32,1(?:,|$)/.test(level.rawHeader),
      reverseSync: !!level && /(?:^|,)kA42,1(?:,|$)/.test(level.rawHeader),
      fixRobotJump: !!level && /(?:^|,)kA34,1(?:,|$)/.test(level.rawHeader),
      squeeze: !!level && /(?:^|,)kA31,1(?:,|$)/.test(level.rawHeader),
    },
    run: {
      speed: startSpeed, mirrored: false, coins: 0,
    },
    dead: false,
    usedPortals: new Set(),
    destroyed: new Set(),
    effects: [],
    touching: new Set(),
    collected: new Set(),
    usedOrbs: new Set(),
    onOrb: false,
    touchedOrb: null,
    ground: null,
    onPad: false,
  };
}

/**
 * What the player starts a level as: the level settings' own choices, stored in
 * the header — `kA2` gamemode (0 cube, 1 ship, 2 ball, 3 UFO, 4 wave, 5 robot,
 * 6 spider, 7 swing), `kA3` mini, `kA4` speed (0 normal, 1 slow, 2 fast,
 * 3 faster, 4 fastest), `kA8` dual, `kA11` flipped gravity, `kA28` mirrored.
 * Each is applied the way the matching portal applies it, on a player standing
 * at the start. The 22 main levels leave every one at 0.
 */
const START_MODE_PORTAL = [12, 13, 47, 111, 660, 745, 1331, 1933];
const START_SPEED = [SPEEDS[1], SPEEDS[0], SPEEDS[2], SPEEDS[3], SPEEDS[4]];
type Settings = ReturnType<typeof readSettings>;
/**
 * `LevelSettingsObject::objectFromDict` (win 0x2eca40), the keys a start reads:
 * kA2 mode, kA3 mini, kA4 speed, kA8 dual, kA11 flipped (+0x171), kA20 reverse
 * (+0x172), kA21 disabled (+0x173), kA19 target order (+0x174), kA26 target
 * channel (+0x178), kA28 mirror (+0x152), kA29 rotated gameplay (+0x153),
 * kA22 platformer (+0x155), kA35 reset camera (+0x1c0).
 */
function readSettings(get: (key: string) => number) {
  return {
    mode: get("kA2"), mini: get("kA3") === 1, speed: get("kA4"),
    dual: get("kA8") === 1, flipped: get("kA11") === 1, mirrored: get("kA28") === 1,
    reverse: get("kA20") === 1, rotated: get("kA29") === 1, platformer: get("kA22") === 1,
    disabled: get("kA21") === 1, order: get("kA19"), channel: get("kA26"),
    resetCamera: get("kA35") === 1,
  };
}
export function startSettings(level: Level) {
  return readSettings((key) => {
    const m = new RegExp(`(?:^|,)${key},(-?\\d+)(?:,|$)`).exec(level.rawHeader);
    return m ? parseInt(m[1], 10) : 0;
  });
}

/** a StartPos object (id 31): where it stands and the settings it carries */
export interface StartPos { x: number; y: number; index: number; settings: Settings }

/** every enabled StartPos, left to right — the list a start-position switcher steps through */
export function startPositions(level: Level, withDisabled = false): StartPos[] {
  const out: StartPos[] = [];
  level.objects.forEach((o, index) => {
    if (o.id !== 31) return;
    const settings = readSettings((k) => parseInt(o.settings?.get(k) ?? "0", 10) || 0);
    // a disabled one is never taken (`PlayLayer::addObject`, win 0x3ae46b-0x3ae479);
    // `withDisabled` is for the start-position switcher, a mod feature, which
    // steps through every one the level carries
    if (withDisabled || !settings.disabled) out.push({ x: o.x, y: o.y, index, settings });
  });
  return out.sort((a, b) => a.x - b.x || a.index - b.index);
}

/**
 * The StartPos a level starts from, as `PlayLayer::addObject` picks it while
 * the objects load (win 0x3ae47f-0x3ae522). Each enabled one replaces the
 * current choice when its target order is higher; or, at the same order or
 * above, when it is further along — further right, or further left for one
 * with Reverse set. The first compares against order -1 at x 0.
 */
export function chosenStartPos(level: Level): StartPos | undefined {
  let cur: StartPos | undefined;
  const all = startPositions(level).sort((a, b) => a.index - b.index);
  for (const sp of all) {
    const order = cur ? cur.settings.order : -1, x = cur ? cur.x : 0;
    const o = sp.settings.order, rev = sp.settings.reverse;
    if (o > order || (sp.x > x && !rev && o >= order) || (x > sp.x && rev && o >= order)) cur = sp;
  }
  return cur;
}

/**
 * `GJBaseGameLayer::setupLevelStart` (win 0x212220): gravity, reverse, rotated
 * gameplay, dual, mini, gamemode, then speed — each applied the way the
 * matching portal applies it. Wave and swing become a cube in a platformer
 * level (0x21230d-0x212334). `fromStartPos`: the player stands where the
 * StartPos is, not on the level's floor.
 */
function applySettings(s: SimState, st: Settings, fromStartPos: boolean) {
  const p = s.player;
  const none = new Map<number, string>();
  if (st.flipped) applyPortal(11, none, p, s.run);
  if (st.reverse) p.reversed = true;
  if (st.rotated) p.sideways = true;
  if (st.mirrored) s.run.mirrored = true;
  if (st.dual) {
    // `toggleDualMode` (win 0x212296): player 2 starts on player 1, the other
    // way up and off the ground, as at a portal
    s.dual = spawnDual(s, p.y);
    p.dualGroundless = s.dual.player.dualGroundless = true;
  }
  // mini, then the gamemode, go to both players (win 0x2122ac-0x2122cb, 0x212365...)
  const mode = st.platformer && (st.mode === 4 || st.mode === 7) ? 0 : st.mode;
  const portal = START_MODE_PORTAL[mode];
  for (const q of s.dual ? [p, s.dual.player] : [p]) {
    if (st.mini) {
      applyPortal(101, none, q, s.run);
      // keep its underside on the ground it starts on
      if (!fromStartPos) q.y -= 15 - 15 * MINI_SCALE;
    }
    if (portal && portal !== 12) applyPortal(portal, none, q, s.run);
  }
  if (st.speed >= 1 && st.speed <= 4) s.run.speed = START_SPEED[st.speed];
}

function applyStartSettings(s: SimState) {
  const level = s.triggers?.level;
  if (!level) return;
  const settings = startSettings(level);
  // Spawn Group (kA36, LevelSettingsObject +0x1c4). `GJBaseGameLayer::resetPlayer`
  // (win 0x2120b0): with no start position, a group above 0 puts the player on
  // `tryGetObject(group)` (win 0x224590): the group's parent (key 274), else a
  // member. The x goes back to 0 unless the level is platformer (+0x155).
  // APPROXIMATION: with no parent the game picks a random member; this takes the first.
  const group = headerInt(level, "kA36");
  if (group > 0) {
    const members = groupIndex(level).get(group);
    const obj = members?.find((o) => (o.props.get(274) ?? "").split(".").includes(String(group))) ?? members?.[0];
    if (obj) {
      s.player.y = obj.y;
      if (settings.platformer) s.player.x = obj.x;
    }
  }
  // after `resetPlayer` has placed the player (win 0x2e0307, 0x2e034c)
  applySettings(s, settings, false);
}
function headerInt(level: Level, key: string): number {
  const m = new RegExp(`(?:^|,)${key},(-?\\d+)(?:,|$)`).exec(level.rawHeader);
  return m ? Number(m[1]) : 0;
}

const SPEED_PORTAL_SPEED: Record<number, number> = {
  200: SPEEDS[0], 201: SPEEDS[1], 202: SPEEDS[2], 203: SPEEDS[3], 1334: SPEEDS[4],
};

/**
 * Where the player is after `time` seconds of running from x 0, and the
 * reverse: the level's speed portals, left to right, each changing the speed
 * from its own x on. NOT READ FROM THE BINARY in detail: `LevelTools::timeForPos`
 * / `posForTime` also filter the portals by the target order and channel and
 * honour time-warp and rotate triggers; this is the plain path.
 */
function speedPath(level: Level, speed0: number) {
  const portals = level.objects
    .filter((o) => SPEED_PORTAL_SPEED[o.id] !== undefined && o.x > 0)
    .sort((a, b) => a.x - b.x);
  const timeForPos = (x: number) => {
    let t = 0, at = 0, v = speed0;
    for (const o of portals) {
      if (o.x >= x) break;
      t += (o.x - at) / v; at = o.x; v = SPEED_PORTAL_SPEED[o.id];
    }
    return t + (x - at) / v;
  };
  const posForTime = (time: number) => {
    let t = 0, at = 0, v = speed0;
    for (const o of portals) {
      const dt = (o.x - at) / v;
      if (t + dt >= time) break;
      t += dt; at = o.x; v = SPEED_PORTAL_SPEED[o.id];
    }
    return at + (time - t) * v;
  };
  return { timeForPos, posForTime };
}

/**
 * Smart StartPos — a mod-menu feature, NOT the game's behaviour. The start
 * position's stored gamemode, size, speed, gravity, dual and mirror are ignored
 * and worked out instead from the portals in front of it, as if the player had
 * run through each of them: `smartStart` blanks the stored settings (the
 * trigger history, target order and Reset Camera stay), and `applySmartStart`,
 * called once the sim is built or reset, fires the portals behind the start.
 */
export function smartStart(sp: StartPos): StartPos {
  const blank = readSettings(() => 0);
  return { ...sp, settings: { ...blank, order: sp.settings.order, channel: sp.settings.channel, resetCamera: sp.settings.resetCamera } };
}
export function applySmartStart(s: SimState, world: CollisionWorld, sp: StartPos) {
  applyPortalsBefore(s, world, sp.x);
  s.player.y = sp.y;
  s.player.yVel = 0;
  s.player.onGround = false;
  const p = s.player;
  const band = bandFor(p.mode, p.mini, s.triggers?.rt.zoom ?? 1);
  if (sp.settings.resetCamera || !band || p.freeMode ||
      sp.y < p.cameraYCenter - band.below || sp.y > p.cameraYCenter + band.above) {
    p.cameraYCenter = cameraCenterForPortal(p.mode, sp.y) ?? p.cameraYCenter;
  }
  if (s.dual) {
    s.dual.player.yVel = 0;
    s.dual.player.onGround = false;
    s.dual.player.cameraYCenter = s.player.cameraYCenter;
  }
}

/** `loadUpToPosition` runs at most an hour of level (win 0x235990), in 1/60 s steps (0x235999) */
const LOAD_MAX_TIME = 3600;
const LOAD_STEP = 1 / 60;

/**
 * Start from a StartPos — `GJBaseGameLayer::loadStartPosObject` (win 0x235760).
 *
 * The triggers the player would have run past are not skipped: the level is
 * played forward **without the player's physics** (`loadUpToPosition`,
 * 0x235900). The time the start's x is reached at is cut into 1/60 s steps;
 * each one moves the player along the speed path and runs a whole trigger
 * update there — effects, spawns, timers, moves, x-activated triggers
 * (0x235a20-0x235c2b). Touch triggers, orbs, pads and portals are never
 * touched, because nothing is collided with. Then the player is put back on
 * the StartPos with no velocity (0x235c4b-0x235cb0) and the StartPos's own
 * settings are applied (`setupLevelStart`, 0x2358e2).
 */
function loadStartPos(s: SimState, sp: StartPos, startSpeed: number) {
  const p = s.player;
  const tr = s.triggers;
  if (tr) {
    const head = startSettings(tr.level);
    const speed0 = head.speed >= 1 && head.speed <= 4 ? START_SPEED[head.speed] : startSpeed;
    const path = speedPath(tr.level, speed0);
    const total = Math.min(path.timeForPos(sp.x), LOAD_MAX_TIME);
    const n = Math.ceil(total / LOAD_STEP);
    let t = 0;
    for (let i = 0; i < n; i++) {
      const dt = Math.min(LOAD_STEP, total - t);
      t += dt;
      updateTriggers(tr.rt, tr.list, path.posForTime(t), dt, sp.y);
    }
    // what those triggers asked of the player is replaced by the StartPos's own
    // settings below; sounds fired on the way are not played (the audio triggers
    // test the loading flag, 0x2415f8 / 0x241c82), songs still start
    tr.rt.gravityMods.length = 0;
    tr.rt.rotations.length = 0;
    tr.rt.songs = tr.rt.songs.filter((q) => q.channel !== -1);
    tr.rt.endHit = false;
    if (sp.settings.resetCamera) {
      // Reset Camera (kA35): the static camera is dropped (0x235838-0x2358cc)
      tr.rt.cameraStatic = tr.rt.viewStatic = tr.rt.viewStaticOther = null;
    }
  }
  p.x = sp.x;
  p.y = sp.y;
  p.yVel = 0;
  p.onGround = false;
  s.effects.length = 0;
  applySettings(s, sp.settings, true);
  if (s.dual) s.dual.player.x = sp.x;
}

function replacePlayer(player: PlayerState, next: PlayerState) {
  for (const key of Object.keys(player)) {
    if (!Object.hasOwn(next, key)) Reflect.set(player, key, undefined);
  }
  Object.assign(player, next);
  if (next.ns) player.ns = cloneNativeSlope(next.ns);
}

/** reset in place, so the scene can keep its object identities */
export function resetSim(s: SimState, startX: number, startSpeed: number, start?: StartPos) {
  const { kA32, fixRobotJump, squeeze, reverseSync } = s.player;
  replacePlayer(s.player, { ...freshPlayer(start ? start.x : startX, HALF0), kA32, fixRobotJump, squeeze, reverseSync });
  s.stick = undefined;
  s.ceiling = undefined;
  s.endByTrigger = undefined;
  s.endAt = undefined;
  s.teleportedStep = s.camSnap = false;
  s.run.speed = startSpeed;
  s.run.mirrored = false;
  s.run.coins = 0;
  s.dead = false;
  s.overLimit = s.overHigh = false;
  s.ended = false;
  s.jumps = 0;
  s.steps = 0;
  s.deathCause = undefined;
  s.onOrb = false;
  s.touchedOrb = null;
  s.touchedRings = undefined;
  s.ground = null;
  s.rise = undefined;
  s.onPad = false;
  s.dual = undefined;
  s.usedPortals.clear();
  s.destroyed.clear();
  s.effects.length = 0;
  s.usedOrbs.clear();
  s.touching.clear();
  s.collected.clear();
  if (s.triggers) resetRuntime(s.triggers.rt, s.triggers.level);
  if (start) loadStartPos(s, start, startSpeed);
  else applyStartSettings(s);
}

/** deep enough copy that rolling the copy forward cannot touch the original */
/** the routine's view of each slope collider, one per world (identity matters) */
const slopeCaches = new WeakMap<object, Map<number, SlopeObject>>();
function slopeCache(world: object): Map<number, SlopeObject> {
  let m = slopeCaches.get(world);
  if (!m) slopeCaches.set(world, m = new Map());
  return m;
}

export function cloneSim(s: SimState): SimState {
  const out: SimState = {
    levelLength: s.levelLength,
    killHeight: s.killHeight,
    overLimit: s.overLimit,
    overHigh: s.overHigh,
    forces: s.forces,
    ended: s.ended,
    endByTrigger: s.endByTrigger,
    endAt: s.endAt,
    teleportedStep: s.teleportedStep,
    camSnap: s.camSnap,
    jumps: s.jumps,
    steps: s.steps,
    player: s.player.ns ? { ...s.player, ns: cloneNativeSlope(s.player.ns) } : { ...s.player },
    run: { ...s.run },
    dead: s.dead,
    usedPortals: new Set(s.usedPortals),
    destroyed: new Set(s.destroyed),
    effects: s.effects.map((e) => ({ ...e })),
    usedOrbs: new Set(s.usedOrbs),
    touching: new Set(s.touching),
    collected: new Set(s.collected),
    onOrb: s.onOrb,
    touchedOrb: s.touchedOrb,
    touchedRings: s.touchedRings && [...s.touchedRings],
    ground: s.ground && { ...s.ground },
    rise: s.rise,
    ceiling: s.ceiling && { ...s.ceiling },
    stick: s.stick && { ...s.stick },
    onPad: s.onPad,
    deathCause: s.deathCause,
    triggers: s.triggers && {
      list: s.triggers.list,
      level: s.triggers.level,
      blocks: s.triggers.blocks,
      rt: cloneRuntime(s.triggers.rt),
    },
  };
  if (s.dual) {
    const dual = cloneSim(s.dual);
    // Preserve shared world state across the clone; otherwise the players
    // could collect the same item independently after branching or rewinding.
    dual.triggers = out.triggers;
    dual.destroyed = out.destroyed;
    dual.collected = out.collected;
    out.dual = dual;
  }
  return out;
}

/**
 * Restore a snapshot **in place**, so the scene keeps its object identities
 * (`sim.player` and `sim.run` are captured by reference all over `playLevel`).
 *
 * This is the inverse of `cloneSim` and exists for practice-mode checkpoints:
 * dying in practice rewinds the whole world — trigger state, smashed breakables
 * and spent portals included — to the moment the checkpoint was taken, not just
 * the player's position. Rewinding position alone leaves a level whose colour
 * triggers have already fired and whose breakables are already gone, which
 * plays differently from the first time through.
 *
 * `snap` must not be reused afterwards: the sets and the runtime are re-cloned
 * on every restore so that dying twice at one checkpoint restores the same
 * state twice.
 */
export function restoreSim(s: SimState, snap: SimState) {
  replacePlayer(s.player, snap.player);
  Object.assign(s.run, snap.run);
  s.dead = snap.dead;
  s.ended = snap.ended;
  s.endByTrigger = snap.endByTrigger;
  s.endAt = snap.endAt;
  s.teleportedStep = snap.teleportedStep;
  s.camSnap = snap.camSnap;
  // `jumps` is deliberately not restored — see its field note
  s.steps = snap.steps;
  s.deathCause = snap.deathCause;
  s.overLimit = snap.overLimit;
  s.overHigh = snap.overHigh;
  s.onOrb = snap.onOrb;
  s.touchedOrb = snap.touchedOrb;
  s.touchedRings = snap.touchedRings && [...snap.touchedRings];
  s.ground = snap.ground && { ...snap.ground };
  s.rise = snap.rise;
  s.ceiling = snap.ceiling && { ...snap.ceiling };
  s.stick = snap.stick && { ...snap.stick };
  s.onPad = snap.onPad;
  copySet(s.usedPortals, snap.usedPortals);
  copySet(s.destroyed, snap.destroyed);
  s.effects.length = 0;
  for (const e of snap.effects) s.effects.push({ ...e });
  copySet(s.usedOrbs, snap.usedOrbs);
  copySet(s.touching, snap.touching);
  copySet(s.collected, snap.collected);
  if (s.triggers && snap.triggers) restoreRuntime(s.triggers.rt, snap.triggers.rt);
  if (snap.dual) {
    // the partner is re-created rather than restored in place: nothing outside
    // the sim holds a reference to it, and it may not have existed before
    const dual = cloneSim(snap.dual);
    dual.triggers = s.triggers;
    dual.destroyed = s.destroyed;
    dual.collected = s.collected;
    s.dual = dual;
  } else {
    s.dual = undefined;
  }
}

function copySet<T>(dst: Set<T>, src: Set<T>) {
  dst.clear();
  for (const v of src) dst.add(v);
}

/**
 * The button went down (GD `pushButton`). This *buffers* the press: it stays
 * live with no time limit until it is released or consumed, which is what lets
 * you hold early and have the jump or orb fire the moment it becomes possible.
 */
/**
 * Apply every portal the player would have passed to reach `x`.
 *
 * `?x=` drops the player straight into the middle of a level, but portals only
 * fire when you cross them — so without this you arrive as a default cube at
 * normal speed no matter what the section actually is. Level 20 at x=3300 is a
 * *wave* corridor; starting there as a cube looks exactly like a broken level
 * (you fall through everything and die), which is a debugging trap worth not
 * falling into twice.
 */
export function applyPortalsBefore(s: SimState, world: CollisionWorld, x: number) {
  if (x <= 0) return;
  const passed = world.interactives
    .filter((it) => (it.kind === "portal" || it.kind === "speed") && it.x <= x)
    .sort((a, b) => a.x - b.x);
  for (const it of passed) {
    s.usedPortals.add(it.index);
    // A dual portal behind us means we are *inside* a dual section, so the
    // partner has to exist here too — otherwise `?x=` drops you into a dual
    // corridor with half the players, which looks exactly like the section
    // being broken. (This is the debugging path; live play spawns it normally.)
    if (it.id === 286 && !s.dual) s.dual = spawnDual(s, it.y);
    else if (it.id === 287) s.dual = undefined;
    const anchor = s.player.cameraYCenter;
    applyPortal(it.id, it.props, s.player, s.run);
    // a dual keeps its own centre through gamemode portals, as in `stepOne`
    if (s.dual) s.player.cameraYCenter = anchor;
  }
  if (s.dual) s.dual.player.cameraYCenter = s.player.cameraYCenter;
  if (s.dual) s.dual.player.x = x;
  // a teleport in that list would have moved the player; keep the asked-for x
  s.player.x = x;
}

/**
 * The button went down — for **every** player under control.
 *
 * The dual partner has its own `PlayerState`, so it has its own `queuedHold`
 * and `justHeld`. Pressing only player 1 left the partner unable to do anything
 * that needs a *press* rather than a hold: **orbs, ball jumps, spider teleports
 * and UFO flaps all read `queuedHold`/`justHeld`**, while an ordinary cube jump
 * only reads `holding` — which is why the partner looked like it half-worked
 * (it ran and jumped) but "couldn't click orbs".
 */
export function simPress(s: SimState, world?: CollisionWorld, partner = false, root = s) {
  if (s.dual) simPress(s.dual, world, true, root);
  // an Options trigger (2899) has switched this player's controls off
  if (s.triggers?.rt.controlsOff[partner ? 1 : 0]) return;
  s.player.queuedHold = true;
  s.player.justHeld = true;
  s.player.freshPress = true;
  // `pushButton` +516 clears the ring flags, so each press may take one more
  // toggle orb
  s.player.usedCustomRing = false;
  s.player.usedTeleportRing = false;
  s.player.usedJumpRing = false;
  // **The spider teleports inside `pushButton`, the moment the press arrives**
  // — not at the next step, as a cube's jump starts. Fingerdash f8321 and
  // every other spider flip in the native runs: the recorded position already
  // shows the flip on the press's own frame, one step before a cube's jump
  // would move. Callers with the collision world get this; without it the
  // buffered press still teleports at the top of the next step (`stepOne`).
  if (world && spiderCanTeleport(s)) {
    const p = s.player;
    const l = toLocal(p, p.x, p.y);
    p.x = l.x; p.y = l.y;
    const fromY = p.y;
    spiderTeleport(p, viewFor(world, p), s.triggers?.rt);
    pushSpiderDash(root, s === root ? 0 : 1, p, p.x, fromY);
    s.teleportedStep = true;
    const w = toWorld(p, p.x, p.y);
    p.x = w.x; p.y = w.y;
    s.player.queuedHold = false;
  } else if (world && s.touchedOrb?.id === 3004 && s.player.dash === 0) {
    // **The spider orb flips inside the press too.** Dash f10382: a cube over
    // the spider orb at (13965, 885) is on the ceiling on the press's own
    // frame, one step before an ordinary orb would fire.
    const p = s.player;
    const l = toLocal(p, p.x, p.y);
    p.x = l.x; p.y = l.y;
    fireTouchedOrb(s, true, root, viewFor(world, p), partner ? 1 : 0);
    s.teleportedStep = true;
    const w = toWorld(p, p.x, p.y);
    p.x = w.x; p.y = w.y;
  }
}

/**
 * A spider teleports only from the ground (Fingerdash f9386: a press made in
 * mid-air stays buffered and is spent on an orb five frames later), never
 * during a dash, and not while an orb has the press.
 */
function spiderCanTeleport(s: SimState): boolean {
  const p = s.player;
  return p.mode === "spider" && p.dash === 0 && !s.onOrb && !s.dead && !s.ended
    && p.onGround;
}

/** record an interaction for the debug readout */
function note(s: SimState, what: string) {
  if (!s.events) s.events = [];
  s.events.push({ what, x: s.player.x, y: s.player.y, yVel: s.player.yVel });
  if (s.events.length > 8) s.events.shift();
}

/** debug (`?noclip=1`): nothing kills the player, so a screenshot can be taken anywhere in a level */
export const debugFlags = {
  noclip: false,
  /** mod menu: scales the box hazards are tested against (1 = the game's) */
  hazardScale: 1,
  /** with noclip on: the steps a death was skipped on, and how many separate deaths that was */
  noclipSteps: 0, noclipDeaths: 0, lastHitStep: -2,
};

function die(s: SimState, reason: string, id: number) {
  if (debugFlags.noclip) {
    if (debugFlags.lastHitStep !== s.steps) {
      if (s.steps !== debugFlags.lastHitStep + 1) debugFlags.noclipDeaths++;
      debugFlags.noclipSteps++;
      debugFlags.lastHitStep = s.steps;
    }
    return;
  }
  s.dead = true;
  s.deathCause = { reason, id, x: s.player.x, y: s.player.y };
  note(s, `DIED ${reason}${id ? " id" + id : ""}`);
  // every on-death trigger (1812) the attempt armed fires now
  if (s.triggers) fireOnDeath(s.triggers.rt);
}

/**
 * Collision blocks (1816): move the dynamic ones with their groups, find every
 * pair of block ids that overlaps, and hand the enter/exit edges to the
 * registered collision triggers.
 *
 * `GJBaseGameLayer::updateCollisionBlocks` (win 0x2187d0) runs once per step.
 * `checkCollisionBlocks` (win 0x218ec0) rejects a pair whose upright rects are
 * apart (0x218faa-0x218fe2) and, when either has an oriented box (`[0x2e8]`),
 * also asks that the boxes overlap on each other's axes (0x218fed-0x21902a).
 * A player's block always has one, turned as the player is: 0x2185a0 copies
 * the position, rotation and size over and sets the flag (0x218674-0x21867b).
 */
/** a box's corners, turned `rot` degrees clockwise (`updateOrientedBox` win 0x1a1570: the angle is -rot * float(pi / 180)) */
function boxCorners(x: number, y: number, hw: number, hh: number, rot: number): number[] {
  const a = Math.fround(-rot * 0.01745329238474369), c = Math.cos(a), n = Math.sin(a);
  const xx = c * hw, xy = n * hw, yx = -n * hh, yy = c * hh;
  return [x - xx - yx, y - xy - yy, x + xx - yx, y + xy - yy, x + xx + yx, y + xy + yy, x - xx + yx, y - xy + yy];
}
/** `OBB2D::overlaps1Way` (win 0x6e130): `b`'s corners against the two sides of `a` that leave its first corner */
function overlapsOneWay(a: number[], b: number[]): boolean {
  for (const k of [2, 6]) {
    const ex = a[k] - a[0], ey = a[k + 1] - a[1], l = ex * ex + ey * ey;
    const origin = (a[0] * ex + a[1] * ey) / l;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 8; i += 2) { const t = (b[i] * ex + b[i + 1] * ey) / l; if (t < lo) lo = t; if (t > hi) hi = t; }
    if (lo > 1 + origin || hi < origin) return false;
  }
  return true;
}
function stepCollisionBlocks(s: SimState) {
  const t = s.triggers;
  if (!t || !t.blocks.length || (!t.rt.collisions.length && !t.rt.wantPairs)) return;
  const rt = t.rt;
  const now = new Set<number>();
  const live = t.blocks.map((b) => {
    // every block is where its groups have moved it, and gone while one of
    // them is off; key 94 only decides whether it tests other blocks (below)
    let dx = 0, dy = 0, hidden = false;
    for (const g of b.groups) {
      const gs = groupState(rt, g);
      dx += gs.dx; dy += gs.dy;
      if (!gs.enabled) hidden = true;
    }
    return { b, x: b.x + dx, y: b.y + dy, hidden, rot: b.rot };
  });
  // the players are blocks too, ids 10000 and 10001 (collision triggers'
  // "P1" / "P2"), each with its own hitbox
  const asBlock = (p: PlayerState, block: number) => {
    const h = HALF0 * (p.mini ? MINI_SCALE : 1);
    live.push({ b: { block, x: p.x, y: p.y, hw: h, hh: h, dynamic: false, groups: [] }, x: p.x, y: p.y, hidden: false, rot: p.rotation });
  };
  asBlock(s.player, PLAYER1_BLOCK);
  if (s.dual) asBlock(s.dual.player, PLAYER2_BLOCK);
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const A = live[i], B = live[j];
      if (A.hidden || B.hidden || A.b.block === B.b.block) continue;
      // block against block is tested from the dynamic blocks only: a 1816
      // joins the list `updateCollisionBlocks` walks only with key 94
      // (`PlayLayer::addObject` win 0x3ae628), so two static blocks never
      // collide; the players test every block from their own collision pass
      if (!A.b.dynamic && !B.b.dynamic && A.b.block !== PLAYER1_BLOCK && A.b.block !== PLAYER2_BLOCK
        && B.b.block !== PLAYER1_BLOCK && B.b.block !== PLAYER2_BLOCK) continue;
      if (Math.abs(A.x - B.x) > A.b.hw + B.b.hw) continue;
      if (Math.abs(A.y - B.y) > A.b.hh + B.b.hh) continue;
      if (A.rot !== undefined || B.rot !== undefined) {
        const a = boxCorners(A.x, A.y, A.b.hw, A.b.hh, A.rot ?? 0), b = boxCorners(B.x, B.y, B.b.hw, B.b.hh, B.rot ?? 0);
        if (!overlapsOneWay(a, b) || !overlapsOneWay(b, a)) continue;
      }
      now.add(pairKey(A.b.block, B.b.block));
    }
  }
  for (const key of now) {
    if (rt.collidingPairs.has(key)) continue;
    handleBlockCollision(rt, pairA(key), pairB(key), false);
  }
  for (const key of rt.collidingPairs) {
    if (now.has(key)) continue;
    handleBlockCollision(rt, pairA(key), pairB(key), true);
  }
  rt.collidingPairs = now;
}

/**
 * One fixed physics step. `holding` is the current held state of the jump
 * input; a *fresh* press must additionally be announced with `simPress()`.
 * Sets `s.dead` instead of throwing; the caller decides what that means.
 */
/**
 * Build the dual partner at the moment a dual portal (286) fires.
 *
 * **The defining property of dual is that the two players have opposite
 * gravity** — hold the button and one rises while the other falls, which is
 * what every dual section is built around. So the partner starts as a copy of
 * player 1 with the gravity flag inverted.
 *
 * `gravityFlipped` is set **directly** here rather than through `flipGravity()`.
 * That function exists to model a mid-run flip and halves `yVel` as the original
 * does; this is not a flip, it is spawning a second player that was *always*
 * the other way up, so halving would be wrong.
 *
 * The partner is a **mirror image about the portal's own y**, not a copy at the
 * same spot. Level 16's first dual portal shows why: it sits at y=419 in a
 * corridor whose floor plates top out at y=360 and whose ceiling plates start at
 * y=480 — dead centre. Player 1 stands on the floor at y=375, and 375 mirrored
 * about 419 is 463, which is exactly where a flipped player stands under that
 * ceiling. Spawning the partner co-located instead put it inside the floor and
 * it died on contact within a few steps.
 *
 * NOT SOURCED: `GJBaseGameLayer::toggleDualMode` is compiled in every decompile
 * available, so this is inferred from how the levels are actually built rather
 * than read from the game. The symmetry above is strong evidence, and the
 * acceptance test is that the dual sections become passable.
 */
function spawnDual(s: SimState, portalY: number): SimState {
  const p = s.player;
  // The dual portal sits at the centre of the corridor it opens (that is what
  // makes the mirror work), so it is also the right **static** anchor for the
  // camera. Installing it on player 1 as well means the pair share one anchor
  // until each crosses its own gamemode portal. Without this a dual *cube*
  // section inherits whatever centre some earlier ship/ball portal left behind,
  // which can sit far below the corridor — the level then renders with the
  // ground in view and the section off-screen.
  //
  // The anchor is **quantised exactly as a flying-mode portal's is** (below 270
  // in GD space it snaps to 240, else to the 30-unit grid), not the portal's raw
  // y. Level 17's dual wave (portal y=165) proves it: the corridor is built
  // symmetric about y=150, the real player 1 rides its ceiling at 290 = 150 +
  // 140, and anchoring on 165 instead held player 2 on a band floor at 30 —
  // into the hazard at (15600, 31) that its true mirror (y=10) passes under,
  // so the partner died there on the real run's inputs.
  // (the binary's own rule, `dualAnchor`; a gamemode portal later in the same
  // frame recomputes it — see the portal pass)
  p.dualGroundless = false;
  p.dualPortalY = portalY;
  p.cameraYCenter = dualAnchor(portalY, p.mode, p.mode);
  return {
    levelLength: s.levelLength,
    killHeight: s.killHeight,
    forces: s.forces,
    ended: false,
    jumps: 0,
    steps: 0,
    // **Player 2 starts exactly on player 1**, flipped, with its velocity
    // negated — every dual start in the native runs (Blast Processing f11818,
    // Deadlocked f17088, Hexagon Force f7047/f12686/f18349) has p2 at p1's
    // own (x, y) on the first frame. It used to be mirrored about the portal,
    // 88 units off on Hexagon Force's first dual.
    player: {
      ...p,
      gravityFlipped: !p.gravityFlipped,
      yVel: -p.yVel,
      // off the ground (win 0x216a4a, 0x216a54)
      onGround: false,
      rotGround: false,
      // its own `PlayerObject`: never share player 1's slope state
      // (a fresh state measures the same: 21 either way)
      ns: p.ns && cloneNativeSlope(p.ns),
    },
    run: s.run,
    dead: false,
    usedPortals: new Set(s.usedPortals),
    // shared with player 1 on purpose — one world, one set of broken blocks
    destroyed: s.destroyed,
    effects: s.effects,
    touching: new Set(),
    collected: s.collected,
    usedOrbs: new Set(),
    onOrb: false,
    touchedOrb: null,
    ground: null,
    onPad: false,
    triggers: s.triggers,
  };
}

/**
 * Step **one** player. `simStep` wraps this and drives the dual partner too.
 *
 * `skipTriggers` exists because the trigger runtime is *shared* between the two
 * players and must advance exactly once per step — advancing it twice would
 * double every tween's speed. Player 1 owns that advance, which also matches
 * the original: triggers fire off player 1's x.
 */
/**
 * `ringJump` (win 0x398c00) on the ring in `touchedOrb`. Two callers, as in
 * the game: `pushButton` runs it on the rings already touched when the button
 * goes down (0x398067-0x398193) — the top of the step here — and the
 * collision walk runs it on a ring it meets with a press still buffered
 * (`playerTouchedRing`, 0x217f2d; see `stepCore`).
 *
 * It consumes the queued hold. So: one orb per press, holding through a chain
 * fires only the first — but a press made *before* reaching the orb still
 * works however early it was, because the buffer never times out.
 */
/**
 * `GJBaseGameLayer::flipGravity` (win 0x212b00): when a flip changes the
 * player and the two dual players are in the same mode, the other one gets
 * `flipGravity(!flip)` too — unless an Options trigger unlinked them (key 160,
 * layer+0x860). The gravity portals (win 0x214cd1/0x214d8e/0x214e53), the
 * gravity pad (type 10, `collisionCheckObjects` win 0x2159f2) and the rings
 * (`ringJump`, win 0x3990e7 and five more) all flip through it. Windy
 * Landscape x 13995: the blue pad turns player 1 over and player 2 drops from
 * the ceiling onto the plank, as the showcase shows.
 */
function linkDualGravity(s: SimState, root: SimState, player: PlayerState, wasFlipped: boolean) {
  const partner = s === root ? root.dual : root;
  if (partner && player.gravityFlipped !== wasFlipped
    && sameDualMode(partner.player, player) && !root.triggers?.rt.options.unlinkDualGravity) {
    flipGravity(partner.player, !player.gravityFlipped);
  }
}

function fireTouchedOrb(
  s: SimState, holding: boolean, root: SimState, world?: WorldView,
  slot: 0 | 1 = s === root ? 0 : 1, it = s.touchedOrb, press = s.player.queuedHold,
): boolean {
  const { player } = s;
  // the gate is the copy of the buffered press (+0x98a, win 0x398d27) taken
  // by `pushButton` (0x397fe5) and by each step after its jump (0x389f18),
  // not the live buffer a ring before this one may have dropped; a dashing
  // player takes no ring (0x398d34)
  if (!it || !holding || !press || player.dash !== 0 || s.usedOrbs.has(it.index)) return false;
  // **Ship, UFO, wave and swing take an orb only with a press made on it.**
  // The collision pass that touches a ring calls `ringJump` with the held,
  // queued click only when `m_isShip`, `m_isBird`, `m_isDart` and `m_isSwing`
  // are all clear (win 0x217ef7-0x217f2d); those four reach `ringJump` solely
  // from `pushButton`, which runs it on the rings already touched when the
  // button goes down (win 0x398067-0x398193). So a wave held into Childlike's
  // cube portal at x 2355 leaves the orb inside it for the cube it becomes,
  // where it used to be spent, for nothing, a step before the portal.
  if (!player.freshPress && (player.mode === "ship" || player.mode === "ufo"
    || player.mode === "wave" || player.mode === "swing")) return false;
  // The **toggle orb** (1594, a `CustomRing`) is not a jump: `ringJump`
  // +616..652 sends it to `activateCustomRing` and returns without touching the
  // velocity, and +560..596 skips the flag that consumes the press — so an
  // ordinary orb in the same press still fires. Only one custom ring per press
  // (`[0x93c]`, cleared by `pushButton`).
  // The **Toggle Block** (3643) is the same object type with nothing drawn:
  // `GameObject::customSetup` gives it type 36 too (win 0x191c66), so it takes
  // this branch (`ringJump` 0x398e57-0x398f41: key 504 spawns group 51, else
  // `toggleGroupTriggered` by key 56).
  if (it.id === 1594 || it.id === 3643) {
    if (!player.usedCustomRing) {
      player.usedCustomRing = true;
      reverseBy(s, it, player);
      s.usedOrbs.add(it.index);
      if (s.triggers) {
        activateCustomRing(s.triggers.rt, it.props);
        gameEvent(s.triggers.rt, 8, 0, slot + 1);
        gameEvent(s.triggers.rt, 40, 0, slot + 1);
      }
      root.jumps++;
      note(s, "toggle orb");
      // without the 2.2 changes (kA40) it drops the buffered press (win
      // 0x398f96-0x398fa3, +0xc45 = no kA40), so a jump ring needs a new one
      if (s.triggers && !s.triggers.rt.uid22) player.queuedHold = false;
    }
    return false;
  }
  // The **teleport orb** (3027, type 46) has its own once-per-press latch too
  // (+0x98d) and is not spent: `ringJump` win 0x398fbb calls `teleportPlayer`
  // as the linked portal does, then drops the buffered press (0x398fd2)
  if (it.id === 3027) {
    if (player.usedTeleportRing) return false;
    player.usedTeleportRing = true;
    reverseBy(s, it, player);
    const wasFlipped = player.gravityFlipped;
    const anchor = s.triggers
      ? groupAnchor(s.triggers.level, s.triggers.rt, propInt(it.props, P.TARGET_GROUP_ID, -1), true) : null;
    applyPortal(2902, it.props, player, s.run, undefined, anchor && toLocal(player, anchor.x, anchor.y));
    linkDualGravity(s, root, player, wasFlipped);
    if (s.triggers?.rt.eventListeners.size) {
      gameEvent(s.triggers.rt, 8, 0, slot + 1);
      gameEvent(s.triggers.rt, 25, 0, slot + 1);
    }
    player.teleported = true;
    s.teleportedStep = true;
    player.queuedHold = false;
    root.jumps++;
    note(s, "teleport orb");
    return false;
  }
  // 2.2's spider orb (3004, `GameObjectType` SpiderOrb) flips the player to
  // the surface along its gravity, as the spider's own jump does
  const wasFlipped = player.gravityFlipped;
  // one jump ring a press (+0x98b, win 0x398d4e, latched at 0x398e26)
  if (!ORB_IDS_FIRING.has(it.id) || player.usedJumpRing) return false;
  reverseBy(s, it, player);
  if (it.id === 3004 && world) {
    const fromY = player.y;
    spiderOrbJump(player, world, s.triggers?.rt, it.props);
    pushSpiderDash(root, slot, player, player.x, fromY);
    player.holdSpent = true;
  } else if (!activateOrb(it.id, player, s.run.speed, it.props)) return false;
  // the spider orb turns its own player only: the player's `flipGravity` (win
  // 0x399035) and `spiderTestJump` (0x39903d), never the layer's
  if (it.id !== 3004) linkDualGravity(s, root, player, wasFlipped);
  player.usedJumpRing = true;
  player.queuedHold = false;
  // the click went to the ring: a UFO does not flap on it as well. Under a
  // gravity ring the flap pointed the other way and undid the ring's launch,
  // so a UFO holding a blue orb turned back instead of carrying on.
  player.justHeld = false;
  // The button itself (+0x985) is another flag. A jump ring clears it for a
  // ball, a swing or a spider (`ringJump`, win 0x3995be-0x399601), but the
  // drop ring (type 32, the black orb) takes its own branch at 0x3991f8,
  // which clears it for the ball and the swing only (0x399989-0x39999b): a
  // spider still holding teleports when it lands.
  if (player.mode === "spider" && it.id === 1330) player.spiderHold = true;
  else if (JUMP_RINGS.has(it.id) && (player.mode === "ball" || player.mode === "swing" || (player.mode === "spider" && it.id !== 1330))) player.holdSpent = true;
  root.jumps++;
  // the scene's activation wave — pushed here rather than diffed out of
  // `usedOrbs`, which a key-99 orb never enters
  root.effects.push({ kind: "orb", player: slot, obj: it.obj, id: it.id, index: it.index,
    ...toWorld(player, it.x, it.y) });
  // key 99 orbs may be re-used; every other orb is spent for as long as the
  // player stays on it
  if (!propBool(it.props, P.MULTI_ACTIVATE_ORB)) s.usedOrbs.add(it.index);
  // "orb activated", then the orb's own event (`ringJump`, win 0x398dd3 / 0x398e03)
  if (s.triggers?.rt.eventListeners.size) {
    gameEvent(s.triggers.rt, 8, 0, slot + 1);
    if (OBJECT_EVENT[it.id]) gameEvent(s.triggers.rt, OBJECT_EVENT[it.id], 0, slot + 1);
  }
  note(s, `orb ${it.id}`);
  return true;
}

/**
 * A grounded player rides the trigger-moved solid under it (`m_lastGroundObject`
 * / `m_groundYVelocity`): its vertical movement since last step is added to the
 * player before the player moves. Geometrical Dominator f5813-5949: the real
 * ship sits on group 11's descending platform for 137 frames and follows its
 * easing exactly; without the carry it fell off on the first frame.
 */
function carryOnGround(s: SimState, world: WorldView, rt: TriggerRuntime | undefined): number {
  const g = s.ground;
  if (!g || !s.player.onGround || !rt) return 0;
  const now = world.placedCollider(g.index, rt);
  if (!now) { s.ground = null; return 0; }
  const d = now.y - g.y;
  s.player.y += d;
  g.y = now.y;
  return d;
}

/**
 * `PlayerObject::rotateGameplay` (m1 0x387c94): set the frame flags from the
 * trigger's keys, and — **only when the sideways flag changes** — hand the old
 * travel velocity to the gravity axis:
 *
 *   m_yVelocity = xVel            (plain)
 *   m_yVelocity = xVel * modY     (key 169 m_editVelocity, key 583 modY)
 *   m_yVelocity = modY            (key 584 m_overrideVelocity)
 *
 * `xVel` is read before the flags change (`m_xVelocity * m_playerSpeed`, raw
 * units per 1/60 s) and is a speed, never negative, so in port units it is
 * `0.9 * speed`: travel is raw * 60 per second, yVel raw * 54. Dash,
 * native: the trigger at (8247, 873) (modY 1.1, speed 387.42) leaves the ball
 * on +383.6, and the one at (6875, 795) (modY -1) leaves the robot on -348.7 —
 * both exactly 0.9 * 387.42 * modY; the spider at (2143.5, 135), travelling
 * *down* (reversed) with modY -1, falls onto the floor (f1817) — so no sign
 * for the reversal. When sideways does not change the velocity is left alone.
 */
/**
 * Where the walk of `checkCollisions` meets an object: the 100-unit column it
 * is filed under (win 0x21425c-0x21443c; one row outside platformer,
 * 0x23ae0a), the Extended Collision list after every column (0x21444e).
 * Within one the objects go by creation number (+0x39c, the comparator at
 * 0x205210), which follows the level's order.
 */
function walkColumn(o: { x: number; sec?: number; ox?: number; sox?: number }): number {
  return o.sec === undefined ? Infinity : objectSection(o.x - (o.ox ?? o.sox ?? 0));
}

/** portals that act inside the walk, where they are met: all but the teleports */
const WALK_PORTAL = (it: Interactive): boolean => (it.kind === "portal" || it.kind === "speed")
  && it.id !== 747 && it.id !== 2902;

/** `GJBaseGameLayer::flipGravity` (win 0x212b7b-0x212bd9) compares every mode flag but the wave's */
function sameDualMode(a: PlayerState, b: PlayerState): boolean {
  const m = (p: PlayerState) => p.mode === "wave" ? "cube" : p.mode;
  return m(a) === m(b);
}

/**
 * A pad fires. The spider pad (3005, type 44) turns the player to face it and
 * sends it across as the spider's jump does, with no launch and no partner
 * flip (`bumpPlayer` win 0x39f6cd-0x39f7dc); the jump drops the button.
 */
function firePad(s: SimState, root: SimState, it: Interactive, player: PlayerState, wasFlipped: boolean, world?: Parameters<typeof spiderOrbJump>[1]) {
  reverseBy(s, it, player);
  if (it.id === 3005) {
    if (!world) return;
    const fromY = player.y;
    spiderOrbJump(player, world, s.triggers?.rt, it.props);
    pushSpiderDash(root, s === root ? 0 : 1, player, player.x, fromY);
    player.holdSpent = true;
    return;
  }
  activatePad(it.id, player);
  linkDualGravity(s, root, player, wasFlipped);
}

/** every ring `activateOrb` or the spider orb's jump acts on */
const ORB_IDS_FIRING = new Set([36, 84, 141, 1022, 1330, 1333, 1704, 1751, 3004]);

/**
 * A ring or pad with **Reverse** set (key 117, +0x704) turns the player round
 * before it acts (`ringJump` win 0x398d81-0x398d90, and both pad paths).
 */
function reverseBy(s: SimState, it: Interactive, player: PlayerState) {
  if (!propBool(it.props, 117)) return;
  player.reverseQueued = toWorld(player, it.x, it.y);
  s.ground = null;
}

/**
 * `reversePlayer` (win 0x398430): with Reverse Sync the offset owed grows by
 * twice the object's lead over the player on the travel axis (0x398453-
 * 0x3984ee), so the way back mirrors the way in.
 */
function applyQueuedReverse(p: PlayerState) {
  const at = p.reverseQueued;
  if (!at) return;
  p.reverseQueued = undefined;
  if (p.reverseSync) {
    const owed = p.syncOffset ?? 0;
    p.syncOffset = owed + 2 * Math.fround((p.sideways ? at.y - p.y : at.x - p.x) - Math.fround(owed));
  }
  p.reversed = !p.reversed;
  reverseRotation(p);
}

/** the owed offset is paid at up to 2% of the step (win 0x3894fe, 0x389624-0x389667) */
function paySyncOffset(p: PlayerState, speed: number, dt: number) {
  const owed = p.syncOffset;
  if (!owed) return;
  const slice = Math.sign(owed) * Math.min(Math.abs(owed), speed * dt * 0.019999999552965164);
  p.syncOffset = owed - slice;
  if (p.sideways) p.y = advanceY(p.y, slice);
  else p.x = advanceX(p.x, slice);
}

const JUMP_RINGS = new Set([36, 84, 141, 1022, 1330, 1333]);

function rotateGameplay(s: SimState, r: RotateRequest) {
  const p = s.player;
  // the game turns in the step that reached the trigger, before that step's
  // `updateRotation` (win 0x23866d): the node's last turn is made again
  const last = p.rotStep;
  const returnNode = () => {
    if (!last || s.dead) return;
    p.rotation = last.from;
    updateRotation(p, last.dt, last.st);
  };
  if (r.reverse) {
    p.reversed = !p.reversed;
    reverseRotation(p);
    // a remembered moving platform was in the old frame
    s.ground = null;
    returnNode();
    return;
  }
  const wasSideways = p.sideways;
  const xVel = 0.9 * s.run.speed;
  p.sideways = r.ground === 3 || r.ground === 4;
  p.reversed = r.move === 2 || r.move === 3;
  // set through `flipGravity(…, noEffects = true)`: it stamps the flip time
  // and halves the velocity (only `[0x7a9]` skips that) — visible only when
  // sideways does not change, since otherwise the hand-off below overwrites it
  const flipped = r.ground === 1 || r.ground === 4;
  if (flipped !== p.gravityFlipped) {
    p.flipAge = 0;
    if (p.sideways === wasSideways) p.yVel /= 2;
  }
  p.gravityFlipped = flipped;
  // win 0x399e21: `doReversePlayer` runs whether or not the direction changes
  reverseRotation(p);
  if (p.sideways !== wasSideways) {
    handOffRotation(p);
    // win 0x399f37-0x399f87: the override is read only under edit velocity
    p.yVel = !r.edit ? xVel : r.override ? r.modY * 54 : xVel * r.modY;
    // win 0x399faa, 0x399fe0: the hand-off is a launch and raises the boosted
    // latch; key 585 (the 8th argument) drops the launch flag again (0x39a00d)
    p.noClamp = !r.noLaunch;
    p.boosted = true;
    // The old band does not come back with the axes. Dash f6873: the ball
    // turns out of its sideways section at y 330 under a band anchored at 900
    // by the portal before it, and the real run falls on freely instead of
    // being clamped 465 up. Inferred from the run, not decoded: the band stays
    // off until a gamemode portal anchors a new one.
    p.bandless = true;
  }
  p.onGround = false;
  // a remembered moving platform was in the old frame
  s.ground = null;
  returnNode();
}

/**
 * **A pad fires once per attempt** unless it is marked Multi Activate (key 99).
 * Fingerdash f7978: a flipped cube bouncing along a chain of blue pads comes
 * back up under the pad it used at f7948 and the real run does not fire it
 * again (the port re-armed pads the moment the player left them). The same
 * rule settles Clubstep f7074's upside-down blue pad. Resync faults 51 -> 48.
 * (Orbs tested the same way: no change either way, so they still re-arm.)
 */
/**
 * Whether a gravity pad (67) can act on this player, the first test of its
 * branch in `collisionCheckObjects` (win 0x2158f9-0x215921): the pad must face
 * the way the player's gravity already points — `isFacingDown` (0x1a1910), or
 * `isFacingLeft` (0x1a19d0) while gameplay is sideways, equal to the player's
 * flipped flag. A floor pad takes an upright player, a ceiling pad a flipped
 * one. That is the only thing that stops a stacked pair from flipping twice;
 * touching another pad does not block it.
 */
function gravityPadFaces(it: Interactive, player: PlayerState): boolean {
  return objectFacing(propFloat(it.props, P.ROTATION), propBool(it.props, P.FLIP_Y), player.sideways === true) === player.gravityFlipped;
}

function padSpent(s: SimState, it: Interactive): boolean {
  return s.usedPortals.has(it.index);
}
/**
 * `GJBaseGameLayer`'s object-type → `GJGameEvent` table (win 0x232560), by
 * object id: gamemode portals 26-33, orbs 34-44, pads 45-49, the gravity,
 * mirror, size, dual and teleport portals 50-59.
 */
const OBJECT_EVENT: Record<number, number> = {
  12: 26, 13: 27, 47: 28, 111: 29, 660: 30, 745: 31, 1331: 32, 1933: 33,
  36: 34, 141: 35, 1333: 36, 84: 37, 1022: 38, 1330: 39, 1594: 40, 1704: 41, 1751: 42, 3004: 43, 3027: 44,
  35: 45, 140: 46, 1332: 47, 67: 48, 3005: 49,
  11: 50, 10: 51, 2926: 52, 45: 53, 46: 54, 99: 55, 101: 56, 286: 57, 287: 58, 747: 59, 2902: 59,
};

function spendPad(s: SimState, it: Interactive) {
  // a pad raises its own event, then "pad activated" (win 0x217b89 / 0x217b9b)
  const rt = s.triggers?.rt;
  if (rt?.eventListeners.size) {
    if (OBJECT_EVENT[it.id]) gameEvent(rt, OBJECT_EVENT[it.id]);
    gameEvent(rt, 9);
  }
  if (!propBool(it.props, P.MULTI_ACTIVATE_ORB)) s.usedPortals.add(it.index);
}

/**
 * One step, then the landing events of `PlayerObject::hitGround` (win
 * 0x39bf30): by the speed the player came down at — over 14 hard (5), over 8
 * normal (4), over 4 soft (3), over 1 feather (2) — and by how far below (or
 * above) its take-off height it landed: over 7.5 fall low (65), 150 medium
 * (66), 300 high (67), 450 very high (68). The take-off height is taken when
 * the player leaves the ground (`updateJump`, win 0x38c175).
 *
 * Both go out under the material (`m_objectMaterial`, key 446) of the object
 * landed on (0x39bf68: 0 for the ground), which an Event trigger's key 447
 * asks for.
 *
 * APPROXIMATION: the speed is the one the step began with, and a landing on a
 * slope passes no material.
 */
function stepOne(
  s: SimState, world: CollisionWorld, dt: number, holding: boolean,
  onDual?: () => void, skipTriggers = false, root: SimState = s,
) {
  const rt = s.triggers?.rt;
  if (!rt?.eventListeners.size) { stepOneCore(s, world, dt, holding, onDual, skipTriggers, root); return; }
  const { player } = s;
  const was = player.onGround, speed = Math.abs(player.yVel) / RAW_VELOCITY, who = s === root ? 1 : 2;
  const flipped = player.gravityFlipped, dash = player.dash !== 0, wave = player.mode === "wave";
  const vel = player.yVel / RAW_VELOCITY, orb = s.touchedOrb?.index, boosting = player.mode === "robot" && player.jumping;
  if (was) fallStart.set(player, player.y);
  stepOneCore(s, world, dt, holding, onDual, skipTriggers, root);
  // an orb newly under the player: "orb touched" (win 0x393866)
  if (s.touchedOrb && s.touchedOrb.index !== orb) gameEvent(rt, 7, 0, who);
  // the robot's boost ending (win 0x38c10d)
  if (boosting && player.mode === "robot" && !player.jumping) gameEvent(rt, 14, 0, who);
  // fall speed low 76 / medium 77 / high 78: the falling speed crossing 2, 7
  // and 14 (`updateJump`, win 0x38ef78); the ship and UFO raise none
  if (player.mode !== "ship" && player.mode !== "ufo") {
    const sign = player.gravityFlipped ? -1 : 1, now = player.yVel / RAW_VELOCITY * sign, before = vel * sign;
    if (now < -2 && before > -2) gameEvent(rt, 76, 0, who);
    if (now < -7 && before > -7) gameEvent(rt, 77, 0, who);
    if (now < -14 && before > -14) gameEvent(rt, 78, 0, who);
  }
  // "hit head" 6 (`collidedWithObjectInternal`, win 0x392f0f): a block met
  // from below while still rising. APPROXIMATION: read off the result — a
  // rising player left in the air with its speed stopped dead.
  if (vel * (flipped ? -1 : 1) > 0 && player.yVel === 0 && !player.onGround) gameEvent(rt, 6, 0, who);
  // gravity inverted 10 / restored 11 (`flipGravity`, win 0x39a224)
  if (player.gravityFlipped !== flipped) gameEvent(rt, player.gravityFlipped ? 10 : 11, 0, who);
  // dash start 23 / stop 24 (win 0x396176 / 0x396cfc)
  if ((player.dash !== 0) !== dash) gameEvent(rt, dash ? 24 : 23, 0, who);
  // the wave's push 21 / release 22, when its held state changes (win 0x38ca77)
  if (wave && player.mode === "wave") {
    const held = waveHeld.get(player) ?? false;
    if (held !== holding) { waveHeld.set(player, holding); gameEvent(rt, holding ? 21 : 22, 0, who); }
  }
  if (!was && player.onGround) {
    const ev = speed > 14 ? 5 : speed > 8 ? 4 : speed > 4 ? 3 : speed > 1 ? 2 : 0;
    const material = s.stick?.material ?? 0;
    if (ev) gameEvent(rt, ev, material, who);
    const from = fallStart.get(player);
    if (from !== undefined) {
      const d = Math.abs(from - player.y);
      const fall = d > 450 ? 68 : d > 300 ? 67 : d > 150 ? 66 : d > 7.5 ? 65 : 0;
      if (fall) gameEvent(rt, fall, material, who);
    }
  }
}

const JUMP_EVENT: Partial<Record<string, number>> = { cube: 12, robot: 13, ball: 19, ufo: 15, swing: 20 };

/** the height each player last stood at, for the fall events */
const fallStart = new WeakMap<object, number>();
/** whether each wave last had the button down */
const waveHeld = new WeakMap<object, boolean>();

function stepOneCore(
  s: SimState, world: CollisionWorld, dt: number, holding: boolean,
  onDual?: () => void, skipTriggers = false, root: SimState = s,
) {
  const { player } = s;
  // Triggers advance before the player moves, so a trigger the player just
  // reached is already applied when collision runs this step.
  if (s.triggers && !skipTriggers) {
    // playerY matters for move triggers that lock to the player (key 59)
    s.triggers.rt.dualActive = !!s.dual;
    s.triggers.rt.playerRot = player.rotation;
    s.triggers.rt.playerSideways = player.sideways;
    updateTriggers(s.triggers.rt, s.triggers.list, player.x, dt * Math.min(1, s.triggers.rt.timeWarp), player.y, !!s.teleportedStep);
    s.teleportedStep = false;
    // the blocks have just moved with their groups, so the collision triggers
    // see this step's positions
    stepCollisionBlocks(s);
  }
  if (player.flipAge !== undefined) player.flipAge += dt;
  if (player.modeAge !== undefined) player.modeAge += dt;
  const rt = s.triggers?.rt;
  if (rt?.cameraStatic && s.triggers) followStaticCamera(s, rt.cameraStatic);
  if (rt?.rotations.length) {
    for (const r of rt.rotations) rotateGameplay(s, r);
    // the partner shares the runtime and turns with player 1
    if (s.dual) for (const r of rt.rotations) rotateGameplay(s.dual, r);
    rt.rotations.length = 0;
  }
  if (rt?.teleports.length && s.triggers) {
    for (const props of rt.teleports) {
      const anchor = groupAnchor(s.triggers.level, rt, propInt(props, P.TARGET_GROUP_ID, -1), true);
      if (!anchor) continue;
      // (world coordinates: the step has not entered the player's frame yet)
      applyPortal(2902, props, player, s.run, undefined, anchor);
      // "teleported" (`teleportPlayer`, win 0x2107be)
      gameEvent(rt, 25, 0, 1);
      player.teleported = true;
      s.teleportedStep = true;
      if (propBool(props, 464)) s.camSnap = true;
    }
    rt.teleports.length = 0;
  }
  if (rt?.resets.length && s.triggers) {
    const objs = s.triggers.level.objects;
    for (const it of world.interactives) {
      if (it.kind !== "collect" || !s.collected.has(it.index)) continue;
      if (!parseGroups(objs[it.obj]).some((g) => rt.resets.includes(g))) continue;
      s.collected.delete(it.index);
      s.destroyed.delete(it.obj);
    }
    rt.resets.length = 0;
  }
  // Player Control stop slide (543): the push's lift of the ship/UFO clamp
  // ends (`[0x952] = 0`, win 0x2176d1)
  if (rt && (rt.slideStop[0] || rt.slideStop[1])) {
    if (rt.slideStop[0]) s.player.noClamp = false;
    if (rt.slideStop[1] && s.dual) s.dual.player.noClamp = false;
    rt.slideStop = [false, false];
  }
  if (rt?.camModes.length) {
    // `updateCameraMode`'s fields, as a gamemode portal's keys 111-114 set them
    for (const c of rt.camModes) {
      player.freeMode = c.free;
      if (c.edit) { player.camEasing = c.easing; player.camPadding = c.padding; }
    }
    rt.camModes.length = 0;
  }
  // applied from the first player's step, which owns both players
  if (rt?.gravityMods.length && s === root) {
    for (const g of rt.gravityMods) {
      if (g.p1) player.gravityMod = g.v;
      if (g.p2 && s.dual) s.dual.player.gravityMod = g.v;
    }
    rt.gravityMods.length = 0;
  }
  const high = player.y > s.killHeight + (1 - (player.mini ? MINI_SCALE : 1)) * HALF0;
  if (high && s.overHigh) { die(s, "kill-height", 0); if (s.dead || !debugFlags.noclip) return; }
  s.overHigh = high;
  // Time Warp shortens the step only when it slows the game: the step is
  // min(1, warp)/240 (win 0x2377db: 1.0 @622c24, 1/240 @622be8). A warp above
  // 1 keeps the 1/240 step and the frame runs more of them (`timeWarpSteps`).
  if (rt) dt *= Math.min(1, rt.timeWarp);
  // `m_playerSpeed` (+0x9f4); a ball takes its roll afresh when it changes
  // (`updateTimeMod` win 0x3a1059-0x3a1099)
  const rotSpeed = (SPEED_PHYSICS.find((r) => Math.abs(r.xVel * r.mult * 60 - s.run.speed) < 0.01) ?? SPEED_PHYSICS[1]).mult;
  if (player.rotSpeed !== rotSpeed) {
    player.rotSpeed = rotSpeed;
    if (player.mode === "ball" && !player.dash) { stopRotation(player); runBallRotation(player, 1); }
  }
  const w = { x: player.x, y: player.y };
  player.rotBumped = false;
  player.rotLanded = false;
  player.rotLaunched = false;
  player.rotSlopeApplied = false;
  paySyncOffset(player, s.run.speed, dt);
  if (isIdentity(player)) {
    stepCore(s, world, dt, holding, onDual, skipTriggers, root);
  } else {
    const view = viewFor(world, player);
    const l = toLocal(player, w.x, w.y);
    player.x = l.x; player.y = l.y;
    try {
      stepCore(s, view, dt, holding, onDual, skipTriggers, root);
    } finally {
      const back = toWorld(player, player.x, player.y);
      player.x = back.x; player.y = back.y;
    }
  }
  applyQueuedReverse(player);
  // the node turns after the step's collisions (win 0x23866d), by the step in
  // 60 Hz frames
  if (!s.dead) {
    // a portal met while the ball rests on a block comes before that block in
    // the game's pass, so `hitGround` has the last word on the roll; a gravity
    // portal turns the resting ball before the block it rested on is met
    if (player.rotLanded && player.mode === "ball") landRotation(player, !!player.ns?.isOnSlope, !!player.ns?.wasOnSlope);
    else if (player.rotBumped && !player.rotLaunched && player.mode === "ball") {
      const onGround2 = player.rotGround;
      landRotation(player, !!player.ns?.isOnSlope, !!player.ns?.wasOnSlope);
      player.rotGround = onGround2;
    }
    player.rotStep = {
      from: player.rotation, dt: dt * 60, st: {
        dx: player.x - w.x, dy: player.y - w.y, movingGround: !!s.ground,
        onSlope: !!player.ns?.isOnSlope, wasOnSlope: !!player.ns?.wasOnSlope,
        slopeAngle: (player.ns?.slopeRotation ?? 0) * 57.295780181884766,
      },
    };
    updateRotation(player, player.rotStep.dt, player.rotStep.st);
  }
}

/**
 * The step proper, in the player's gameplay frame: x is the direction of
 * travel and y the gravity axis (see `src/game/frame.ts`). In a normal level
 * that frame is the world's and `world` is the collision world itself.
 */
function stepCore(
  s: SimState, world: WorldView, dt: number, holding: boolean,
  onDual: (() => void) | undefined, skipTriggers: boolean, root: SimState,
) {
  const { player, run } = s;
  const rt = s.triggers?.rt;
  /** the world is turned: the ground plane and the free-fly band do not apply */
  const turned = player.sideways;
  // A ring touched last step takes the press that has just arrived
  // (`pushButton`), **before** this step's release is applied.
  // It runs `ringJump` over every ring the player is on, the custom rings
  // (type 36) first (win 0x3980de-0x398172); a jump ring latches +0x98b
  // (0x398e26), which refuses the jump rings after it (0x398d4e), so the
  // first one touched takes the press and the second does not overwrite it.
  let consumedByOrb = false;
  const custom = (it: Interactive) => it.id === 1594 || it.id === 3643;
  const rings = s.touchedRings?.length ? s.touchedRings : s.touchedOrb ? [s.touchedOrb] : [];
  const pressed = player.queuedHold;
  // a ring with Claim Touch (key 445, +0x740) takes the press alone, and the
  // button counts as released after it (0x3980bf, 0x398185-0x398193)
  const claim = player.freshPress ? rings.find((it) => propBool(it.props, 445)) : undefined;
  if (claim) {
    if (fireTouchedOrb(s, holding || pressed, root, world, undefined, claim, pressed)) consumedByOrb = true;
    player.holdSpent = true;
  } else for (const it of [...rings.filter(custom), ...rings.filter((it) => !custom(it))]) {
    if (propBool(it.props, 445)) continue;
    if (fireTouchedOrb(s, holding || pressed, root, world, undefined, it, pressed)) consumedByOrb = true;
  }
  // releasing the button drops the buffered press (GD `releaseButton`)
  if (!holding) { player.queuedHold = false; player.justHeld = false; }
  let consumed = false;

  // The spider's teleport needs the collision world, so it lives here.
  //
  // `!s.onOrb` is REASONED, not sourced: the cube's documented rule is that an
  // ordinary jump clears `_queuedHold` only *when no ring is touched*, so a
  // press made over an orb reaches the orb. The spider had no such guard and
  // its teleport ate every one of those presses, which is why Fingerdash could
  // never take the pink orb at (13275, 195) into the dash orb at (13359, 221).
  // Extending the same "rings take the press" rule to the spider takes L21 from
  // 58.7% to 100% and changes no other level's sweep result.
  if (!holding || player.mode !== "spider") player.spiderHold = false;
  if (holding && (player.queuedHold || player.spiderHold) && spiderCanTeleport(s)) {
    const fromY = player.y;
    spiderTeleport(player, world, s.triggers?.rt);
    pushSpiderDash(root, s === root ? 0 : 1, player, player.x, fromY);
    if (s.triggers) gameEvent(s.triggers.rt, 18, 0, s === root ? 1 : 2);
    s.teleportedStep = true;
    player.queuedHold = false;
    player.spiderHold = false;
    consumed = true;
  }

  consumed = consumedByOrb || consumed;

  const input: StepInput = {
    holding, onOrb: s.onOrb, jumped: false, pressed: player.freshPress,
  };
  // one step only: the *next* step sees a button that was already down
  player.freshPress = false;
  // a player about to jump is not carried: `stepPlayer` must run first
  const wasOnGround = player.onGround;
  const preY = player.y;
  const acted = stepPlayer(player, dt, run.speed, input);
  // the step copies the buffered press for its rings once its jump has run,
  // and clears their latches (`PlayerObject::update`, win 0x389f09-0x389f27)
  const pressCopy = player.queuedHold;
  player.usedCustomRing = player.usedTeleportRing = player.usedJumpRing = false;
  consumed = acted || consumed;
  // the jump's event (`updateJump`, win 0x38bf52 / 0x38c88d / 0x38c954): cube
  // 12, robot boost start 13, ball switch 19, UFO jump 15, swing switch 20
  if (acted && s.triggers?.rt.eventListeners.size) {
    const ev = JUMP_EVENT[player.mode];
    if (ev) gameEvent(s.triggers.rt, ev, 0, s === root ? 1 : 2);
  }
  /**
   * The player's box against a tilted object: the object's rect, then the two
   * oriented boxes both ways (hazards win 0x214813-0x2148c8, the rest
   * 0x214b09-0x214bc8). The player's turns with its node (`updateOrientedBox`
   * win 0x1a1570 -> `getRotation`), which this pass still holds from before
   * the step's own turn (win 0x23866d). Upright while the gameplay is turned.
   */
  const touchesTilted = (box: Box, o: Box & { obb?: Collider["obb"] }) =>
    Math.abs(box.x - o.x) <= box.hw + o.hw && Math.abs(box.y - o.y) <= box.hh + o.hh
      && obbTouches(box, -player.rotation * Math.PI / 180, o);
  // **The platform carries only a player who stays on it**: Dash f3105, an
  // upside-down cube jumps off a descending ceiling and the real jump is the
  // bare jump velocity, with none of the platform's 0.109 for that step.
  const carried = wasOnGround && player.onGround ? carryOnGround(s, world, rt) : 0;
  // **A moving ceiling pushes a flier pressed against it** (Deadlocked f6386:
  // a UFO that bumps the underside of group 11's descending block is carried
  // down with it — -237.9, -236.7, ... a step — instead of stopping)
  if (s.ceiling && rt && (player.mode === "ship" || player.mode === "ufo" || s.ceiling.anyMode)) {
    const c = s.ceiling;
    let now = world.placedCollider(c.index, rt);
    // sliding along the moving row: the next block of it takes over
    if (now) {
      const row = now.y; // the tracked block's row, this step
      const under = world.near({ x: player.x, y: row, hw: c.hw, hh: 1 }, rt)
        .find((o) => world.isDynamic(o.index) && Math.abs(o.y - row) < 0.01 && Math.abs(player.x - o.x) < o.hw + c.hw);
      if (under) {
        c.index = under.index;
        now = { x: under.x, y: under.y };
      } else now = null;
    }
    const d = now ? now.y - c.y : 0;
    // pinned under it, as a bump every step would leave it: the block's
    // motion from where it was pressed, not its own fall on top
    if (now && d * gravitySign(player) < 0 && (player.y - (s.ceiling.py + d)) * gravitySign(player) >= 0) {
      player.y = s.ceiling.py + d;
      // a ceiling pushing the player keeps it moving at least 1 raw toward
      // gravity: the native capture of Deadlocked (2026-09-29, `vseek`) reads
      // 0 on the bump (f6386), exactly -1.000 on the first pushed step, then
      // -1.101, -1.202, … — the port had -0.101, -0.202 and left the ceiling
      // 0.9 raw slow at f6412
      const gs = gravitySign(player);
      if (player.yVel * gs > -RAW_VELOCITY) player.yVel = -RAW_VELOCITY * gs;
      s.ceiling.y = now.y;
      s.ceiling.py = player.y;
    } else s.ceiling = undefined;
  } else s.ceiling = undefined;
  if (wasOnGround && !player.onGround) s.ground = null;
  // the jump counter belongs to the attempt, not the player, so the partner
  // counts into player 1's state
  if (input.jumped) root.jumps++;

  let g = gravitySign(player);
  /** the mode whose rect the player's cached rect holds (see `refreshBox`) */
  let boxMode = player.mode;
  const boxMode0 = boxMode;
  let sizeScale = player.mini ? MINI_SCALE : 1;
  // Landing still uses the full-size box (the cube's 30x30 is what snaps onto
  // block tops); the *hitbox* that kills shrinks per gamemode.
  // the spider's box is 27, not 30 — see `SPIDER_SIZE`
  let half = HALF0 * sizeScale * (player.mode === "spider" ? SPIDER_SIZE : 1);
  // the spider's one rect is 27 (`SPIDER_SIZE`), for hazards as for solids:
  // B x 5581, a spider sent off a ceiling pad died on a spike 16 units behind
  // it that only a 30-unit box reaches
  let modeHalf = HALF0 * sizeScale * (player.mode === "spider" ? SPIDER_SIZE : hitboxScale(player.mode));
  // The landing tolerance shrinks with the player: Clubstep f9604, a mini
  // ball lands from 9.33 inside a block's top — within 2·9 − 10·0.6 = 12,
  // past the unscaled 2·9 − 10 = 8. This made Clubstep frame-exact.
  // 6 for ship, UFO and swing, 10 otherwise (win 0x391c11-0x391c50); the ball
  // bumps its head with the fliers (0x3928d3)
  let flier = player.mode === "ship" || player.mode === "ufo" || player.mode === "swing";
  let inset = flier ? 6 : CLIP_INSET;
  let bump = flier || player.mode === "ball";
  // **A spider slides along the underside of a ramp** as the fliers do, though
  // a block's underside still kills it: Dash f8809, under the steep wedges
  // 1746 at (11415, 390)/(11431, 360), the native spider is pushed down the
  // face at exactly 2 x 387.42 and lives. (The plain replay died there.)
  const slopeBump = bump || player.mode === "spider";

  // The free-fly band. Outside cube the camera is locked to `cameraYCenter`,
  // and the player is clamped between a floor and a ceiling measured from it —
  // this, not the kill height, is what stops a ship climbing over a level.
  // Hitting either is a clamp, not a death (`setYVel(0)`), and touching the one
  // gravity pulls you toward counts as ground.
  // in a dual the non-fliers take the dual's own ground and ceiling (below)
  const band = turned || player.bandless || player.freeMode || (player.inDual && player.dualEdge && !isFlyingMode(player.mode))
    ? null : bandFor(player.mode, player.mini, s.triggers?.rt.zoom ?? 1);
  const wasOver = s.overLimit === true;
  s.overLimit = false;
  let over = "";
  const rode = player.ns?.isOnSlope === true;
  const reach = player.mode === "wave" ? 10 : half / sizeScale;
  const endRide = () => { if (player.ns) player.ns.isOnSlope = false; };
  // the flag is read and dropped whatever the mode (win 0x21384e-0x213856),
  // and a teleport's step skips the whole band, its floor too (0x213c2f)
  const teleported = player.teleported === true;
  player.teleported = false;
  /** the floor and ceiling surfaces touched this step, for the squeeze test */
  let floorAt: number | undefined, ceilAt: number | undefined;
  /** the band's ceiling a step ago (the layer's +0x764, written at 0x23880e) */
  const topBefore = player.bandTop;
  player.bandTop = undefined;
  if (band && !teleported) {
    const edges = bandEdges(player.mode, player.cameraYCenter, rt?.zoom ?? 1, rt?.camOffset.y ?? 0,
      holdsCameraY(rt?.viewStatic) || holdsCameraY(rt?.viewStaticOther))!;
    const short = bandReach(player.mode, player.mini);
    const hi = edges.ceiling - short, lo = edges.floor + short;
    // how far the ceiling moved since (0x213c4f): a zoom or a camera offset
    const moved = edges.ceiling - (topBefore ?? edges.ceiling);
    player.bandTop = edges.ceiling;
    const shipHeld = player.mode === "ship" && holding; // 0x213c58-0x213c6e
    // a ship or wave with a press buffered does not keep its velocity (0x213e02, 0x2140ac)
    const pressed = (player.mode === "ship" || player.mode === "wave") && player.queuedHold;
    const v0 = player.yVel;
    const hitGround = () => {
      if (player.yVel * g <= 5 * RAW_VELOCITY) player.onGround = true;
      player.yVel = 0;
    };
    if (player.y > hi) {
      if (player.y > hi + reach && rode) over = "ceiling";
      else {
        player.y = hi;
        if (player.yVel > 0) {
          hitGround();
          if (player.gravityFlipped) landRotation(player, false, false);
        }
        // the line touched is kept for the squeeze test (`0x393ff0`, 0x213e67)
        if (g < 0) floorAt = hi + half; else ceilAt = hi + half;
        // on a moving line the landing keeps its velocity, as a held ship
        // does under a ceiling that rises (0x213e6c-0x213ed4)
        if (g < 0 && !pressed && moved !== 0 ? v0 > player.yVel : g > 0 && shipHeld && moved > 0) player.yVel = v0;
        endRide();
      }
    } else if (player.y < lo) {
      if (player.y < lo - reach && rode) over = "ceiling-floor";
      else {
        // 1.0 over the floor while the zoom is on its way (0x21400a-0x21403a)
        player.y = lo + (pressed && rt!.tweens.some((w) => w.kind === "zoom" && w.to !== rt!.zoom) ? 1 : 0);
        if (player.mode === "ship" || player.mode === "swing" || player.yVel < 0) {
          hitGround();
          if (!player.gravityFlipped) landRotation(player, false, false);
        }
        if (g > 0) floorAt = player.y - half; else ceilAt = player.y - half; // 0x214120
        // 0x214125-0x214156
        if (g > 0 && !pressed && moved !== 0 ? player.yVel > v0 : g < 0 && shipHeld && moved < 0) player.yVel = v0;
        endRide();
      }
    }
  }

  // the player can only be "on ground" while something is under it
  let grounded = false;
  /** landed on the level's ground plane, which the game tests before any object */
  let onPlane = false;
  /** pushed along a ramp's wrong side this step (see `slopeBumpRide`) */
  let bumpRide = false;
  /** riding a ramp this step (drives the slope launch below) */
  let onSlope = false;

  // Solid ground plane at y = 0. Under flipped gravity the floor is a *ceiling*
  // — the player is falling away from it — so touching it follows the ceiling
  // rule (death for cube/ball/…, a clamp for ship/UFO), not the landing rule.
  // Treating it as ground let a flipped cube rest on the floor and slide along
  // spike pits unharmed.
  // The wave rests 10 above the ground (mini 6), not 15: Blast Processing
  // frame 4255 on, the real wave slides along the floor at y=10 — the same
  // half-size its band gives (see `bandFor`).
  const floorHalf = player.mode === "wave" ? 10 * sizeScale : half;
  // Without a band (free mode, or a lone cube or robot) the level floor is
  // tested for every mode, and a flipped player past it dies - caught only
  // within 0.1 s of its flip (win 0x213ab1-0x213ba5). With one it is not
  // tested at all (0x213abb-0x213b15).
  const banded = band !== null || (player.inDual === true && !!player.dualEdge);
  const safeFlip = player.flipAge !== undefined && player.flipAge < 0.1;
  if (!turned && !banded && g < 0 && player.y < floorHalf) {
    if (!safeFlip) over = "ceiling-floor";
    else {
      // the catch is a `hitGround`, and the step's object collisions are not
      // run (0x213b53-0x213ba0)
      player.y = floorHalf;
      if (player.yVel * g <= 5 * RAW_VELOCITY) player.onGround = true;
      player.yVel = 0;
      return;
    }
  } else if (!turned && player.y - floorHalf <= 0 && (banded || g < 0 ? player.yVel <= 0 : !player.boosted)) {
    // right way up the floor asks only that the player is not boosted, and
    // lands it by `hitGround`'s rule: in faster than 5.0 it is stopped, not
    // grounded (0x213bab-0x213bf7, 0x39bfc0)
    // a banded wave slides along the floor; the other flipped modes are held
    if ((g < 0 && player.mode !== "wave") || player.yVel > 5 * RAW_VELOCITY) {
      player.y = floorHalf;
      player.yVel = 0;
    } else {
      player.y = floorHalf;
      player.yVel = 0;
      grounded = true;
      onPlane = true;
      floorAt = player.y - half; // 0x213bf7
    }
  }

  // **The dual's ground and ceiling** (`updateDualGround`, above): every mode
  // has both in a dual, not only the flying ones. `checkCollisions` treats
  // them as it treats the level floor — the side gravity pulls toward is
  // ground, and a head-first hit is death (`destroyFromHitHead`) unless the
  // player is a flier, which the band above already clamps. The grounds
  // tween into place in the game; here they are there at once (APPROXIMATION
  // A40).
  if (player.inDual && player.dualEdge && !turned && !isFlyingMode(player.mode)) {
    const hi = player.cameraYCenter + player.dualEdge - half;
    const lo = player.cameraYCenter - player.dualEdge + half;
    // only the cube and the robot die here (win 0x213cd0-0x213d18): the
    // ball, the spider and a player under an H block are put on the line and,
    // moving into it, run `hitGround` (0x213dea-0x213e50, 0x214090-0x214109)
    const held = player.mode === "ball" || player.mode === "spider" || (player.hitHeadT ?? 0) > 1;
    const hitHead = () => {
      if (player.yVel * g <= 5 * RAW_VELOCITY) player.onGround = true;
      player.yVel = 0;
    };
    // the flip window is 0.2 s (0x622d18)
    const safeFlip = (player.flipAge !== undefined && player.flipAge < 0.2)
      // ...or of a gamemode change (0x213d3b-0x213d87)
      || (player.modeAge !== undefined && player.modeAge < 0.2);
    // caught in the window the cube is stopped and off the ground (0x213dd3-0x213de1)
    const caught = () => { player.yVel = 0; player.onGround = false; };
    if (player.y > hi + reach && rode) over = "ceiling";
    else if (player.y > hi) {
      if (g < 0) {
        if (player.yVel >= 0) { player.y = hi; player.yVel = 0; grounded = true; }
      } else if (held) { player.y = hi; if (player.yVel > 0) hitHead(); }
      else if (!safeFlip) over = "ceiling";
      else { player.y = hi; caught(); }
      if (!over) endRide();
    }
    if (player.y < lo - reach && rode) over = "ceiling-floor";
    else if (player.y <= lo) {
      if (g > 0) { if (player.yVel <= 0) { player.y = lo; player.yVel = 0; grounded = true; } }
      else if (held) { player.y = lo; if (player.yVel < 0) hitHead(); }
      else if (!safeFlip) over = "ceiling-floor";
      else { player.y = lo; caught(); }
      if (!over) endRide();
    }
  }
  if (over) {
    if (wasOver) { die(s, over, 0); return; }
    s.overLimit = true;
  }

  /** the velocity going into the collision pass (see the teleport below) */
  const velBeforeCollisions = player.yVel;
  /** the solid whose landing (or bump) zeroed the velocity this pass */
  let zeroedBy: Collider | null = null;
  /** colliders the player landed on this pass, for the cube's landing snap */
  const landed: Collider[] = [];
  /** the solid the landing branch placed the player on this step */
  let landedOn = null as Collider | null;
  const b: Box = { x: player.x, y: player.y, hw: half, hh: half };
  // Touch triggers (key 11) fire from the collision pass, against the player's
  // full rect — `collisionCheckObjects` +1508 -> `playerTouchedTrigger`.
  if (s.triggers) {
    s.triggers.rt.activator = s === root ? 1 : 2;
    fireTouchTriggers(s.triggers.rt, s.triggers.list,
      world instanceof LocalWorld ? boxToWorld(world.frame, b) : b);
    s.triggers.rt.activator = 1;
  }
  // **Hazards are tested against the player's FULL box, not the inner one.**
  // The two boxes are not two levels of the same rule — they belong to
  // different rules:
  //   * the inner box (`getObjectRect(0.3, 0.3)`) is checked in exactly one
  //     place, the tail of `PlayerObject::collidedWithObjectInternal`, and that
  //     function only ever sees **solids and breakables** — it never compares
  //     `getType()` against anything but `Breakable`;
  //   * hazards are collected separately by `collisionCheckObjects` into
  //     `m_hazardCollisionObjects` and killed against the plain
  //     `player->getObjectRect()`. The surviving circle branch proves the size:
  //     `playerIntersectsCircle` uses `player->getObjectRect().size.width * .5f`
  //     as the player's radius — the full 30, not the inner 9.
  // GD Creator School's hitbox guide says the same in prose: the main hitbox is
  // what spikes collide with; the small one is "exclusively for solid blocks".
  //
  // This is why you could sink 23 of a spike's 30 units into it before dying:
  // the inner box shrank the player *and* the hand-tuned hazard shapes shrank
  // the spike, so the two forgivenesses multiplied. With the real hitbox table
  // (src/gd/hitboxes.ts) a spike is 6x12 and the player is 30x30, so contact
  // kills 13 units in — you die on the spike instead of standing inside it.
  const ib: Box = { x: player.x, y: player.y, hw: modeHalf, hh: modeHalf };

  // Special blocks (1755 D, 1813 J, 1829 S, 1859 H — see `SPECIAL_BLOCKS`):
  // invisible, never solid, and read against the full box before the solids
  // are resolved, because D and H change how this step's solids treat you.
  // Each is a countdown (see `PlayerState.noAutoJump`): the step's jump has
  // already read it, so it drops by one here, and a touch sets it back to 2.
  player.noAutoJump = Math.max(0, player.noAutoJump - 1);
  player.dartSlideT = Math.max(0, (player.dartSlideT ?? 0) - 1);
  player.hitHeadT = Math.max(0, (player.hitHeadT ?? 0) - 1);
  player.flipOnHitT = Math.max(0, (player.flipOnHitT ?? 0) - 1);
  for (const it of world.nearInteractives(b, s.triggers?.rt, true)) {
    if (it.kind !== "special" || !touchesRect(b, it)) continue;
    switch (SPECIAL_BLOCKS.get(it.id)) {
      case "D": player.dartSlideT = 2; break;
      case "H": player.hitHeadT = 2; break;
      case "F": player.flipOnHitT = 2; break;
      case "J": player.noAutoJump = 2; break;
      case "S":
        // `collisionCheckObjects`, win 0x215a87-0x215a99: only a dashing
        // player (+0x9e4) is touched - `stopDashing`, then the held-button
        // flag (+0x985) is cleared, so the button held through it does
        // nothing more until it is pressed again (Dash f2253, USER-12)
        if (player.dash !== 0) {
          stopDash(player, true);
          player.holdSpent = true;
          player.queuedHold = false;
          note(s, "dash stopped");
        }
        break;
    }
  }
  const dartSlide = player.dartSlideT > 0, hitHead = player.hitHeadT > 0, flipOnHit = player.flipOnHitT > 0;

  // **Pads fire before the solids are resolved.** The game applies a pad
  // inside the same collision pass, so a pad reached on the frame the player
  // lands has already set an upward velocity when the platform is tested, and
  // there is no landing snap: Electrodynamix frame 1134, the real cube
  // launches from 0.74 inside the platform where the port snapped it on top
  // first. Same rules as the main pass below, which then skips these.
  let spawnTeleport = false;
  const padsFired = new Set<number>();
  /** gravity pads that faced the wrong way when the walk reached them */
  const padsRefused = new Set<number>();
  /** the first portal of the walk that turned gravity over */
  let flippedAt = Infinity;
  const padBox = (): Box => boxMode === "wave" ? ib : b;
  /** the pads, rings and portals around the player, for the walk below */
  const around = world.nearInteractives(b, s.triggers?.rt, true);
  for (const it of around) {
    if (root.steps === 1 && it.id === 747 && !s.usedPortals.has(it.index) &&
        propFloat(it.props, P.Y, player.y) + propFloat(it.props, P.TELEPORT_Y_OFFSET, 0) !== player.y &&
        (it.obb && !turned ? touchesTilted(padBox(), it) : touchesRect(padBox(), it))) spawnTeleport = true;
  }
  const walkPad = (it: Interactive) => {
    if (!touchesRect(padBox(), it)) return;
    if (it.id === 67 && !gravityPadFaces(it, player)) { padsRefused.add(it.index); return; }
    if (!s.touching.has(it.index) && !padSpent(s, it)) {
      const wasFlipped = player.gravityFlipped;
      firePad(s, root, it, player, wasFlipped, world);
      spendPad(s, it);
      note(s, `pad ${it.id}`);
      root.effects.push({ kind: "pad", player: s === root ? 0 : 1, obj: it.obj, id: it.id, index: it.index, ...toWorld(player, it.x, it.y) });
    }
    padsFired.add(it.index);
  };

  // **A ring fires in the step that touches it** for a cube, ball, robot or
  // spider with a press still buffered: `playerTouchedRing` (win 0x217e40)
  // calls `ringJump` inside the walk unless the player is a ship, UFO, wave
  // or swing (0x217ef7-0x217f2d), lowest object first, before the solids.
  const ringMode = player.mode === "cube" || player.mode === "ball" || player.mode === "robot" || player.mode === "spider";
  const walkRing = (it: Interactive) => {
    // (not a Claim Touch ring, which only a press made on it fires: win 0x217f1b)
    if (!pressCopy || s.dead || !ringMode || s.usedOrbs.has(it.index) || propBool(it.props, 445)) return;
    const sh = 15 * SPIDER_SIZE * sizeScale;
    if (!touchesRect(player.mode === "spider" ? { x: b.x, y: b.y, hw: sh, hh: sh } : b, it)) return;
    fireTouchedOrb(s, true, root, world, undefined, it, pressCopy);
    g = gravitySign(player);
    b.x = ib.x = player.x; b.y = ib.y = player.y;
  };

  // Two passes: **slopes first**, then flat solids.
  //
  // A ramp meeting a flat ledge overlaps the player's box a step or two before
  // the ledge is actually underfoot, and the ledge's landing target is its own
  // top — so a player still climbing the ramp reads as "embedded" below it and
  // the two-hitbox rule kills them. The original gives the slope priority
  // (`m_isOnSlope`, `handleRotatedSlopeCollision`), so once the ramp has taken
  // the player this step, a flat solid may still stop or carry them but must
  // not kill them off its landing branch.
  // `destroyed` is empty for all but a handful of objects in two levels, and
  // this runs 240x a second across thousands of autopilot clones — so only pay
  // for the copy when something has actually been broken.
  const near = spawnTeleport ? [] : s.destroyed.size === 0
    ? world.near(b, rt, true)
    : world.near(b, rt, true).filter((c) => !s.destroyed.has(c.index));
  // **Native slopes** (`NATIVE_SLOPES`): the transcribed routine, driven as
  // the game drives it — flags aged in `preCollision`, each slope offered to
  // `collidedWithSlope`, the ride-end launch in `postCollision` (below).
  const nativeOn = NATIVE_SLOPES && !turned;
  let ns = player.ns;
  let slopeView = null as SlopePlayer | null;
  const nativeOut: SlopeOutcome = { died: false, grounded: false, strips: [] };
  /** offer one slope to the routine as the walk meets it; true when it killed the player */
  let walkSlope: ((c: Collider) => boolean) | null = null;
  let slopesDone = () => {};
  if (nativeOn) {
    ns = player.ns ??= newNativeSlopeState();
    // `m_gameModeChangedTime`: the port's portals run after this pass, so a
    // change is noticed here, one step on, at the time it was made
    // (`m_lastFlipTime` is stamped by `flipGravity` itself)
    if (ns.lastMode !== undefined && ns.lastMode !== player.mode) ns.gameModeChangedTime = ns.time;
    ns.lastMode = player.mode;
    ns.time += dt;
    nativePreCollision(ns);
    const box = player.mode === "wave" ? 10 : player.mode === "spider" ? 30 * SPIDER_SIZE : 30;
    const size = box * sizeScale, state = ns;
    // (the routine reads the player as the walk has left it when it reaches the first slope)
    const view = () => slopeView ??= slopePlayerView(player, state, { dartSlide, hitHead, size, speed: run.speed, held: holding && !player.holdSpent });
    const host = slopeHost(nativeOut, player);
    const cache = slopeCache(world);
    const was = ns.slopePos;
    if (was.size) ns.slopePos = new Map();
    walkSlope = (c: Collider) => {
      const prev = world.isDynamic(c.index) ? slopeLastPosition(state, was, c) : undefined;
      try {
        collidedWithSlopeInternal(host, view(), slopeObjectFor(c, cache, prev), NATIVE_DT, false);
      } catch (e) { if (e !== DIED) throw e; }
      if (nativeOut.died) { die(s, "slope", c.id); return true; }
      // the walk's rect is read again after a slope (win 0x215e78)
      b.y = ib.y = player.y;
      return false;
    };
    slopesDone = () => {
      view();
      if (state.isOnSlope) {
        onSlope = true;
        if (nativeOut.grounded) { grounded = true; floorAt = player.y - g * half; }
        else if (state.upsideDownSlope) ceilAt = player.y + g * half;
      }
    };
  }
  const legacySlopes = (): boolean => {
  for (const c of near) {
    // hazards are tested after every solid has been resolved — see below
    if (c.kind === "hazard") continue;
    // The wave dies on every solid it touches, a ramp's vertical side included
    // — `resolveSlope` only models the hypotenuse, which let it fly through.
    if (c.slope && player.mode === "wave" && hitsSlopeWall(ib, c, near)) {
      die(s, "wave-solid", c.id); return true;
    }
    // a rider handed from one ramp to the next (not the wave, which slides)
    // A flier pushed along the wrong side of a ramp is handed from tile to
    // tile as a rider is: Hexagon Force f8876-9866, a flipped ship climbs a
    // 45-degree staircase at exactly 387.42 while the port, capped at each
    // tile's ledge, fell off at every tile edge (902 resync faults).
    const handoff = (player.slopeTime > 0 || player.slopeBumpRide === true) && player.mode !== "wave";
    // **The wave meets a ramp with its own 10-unit half-size**, as it does the
    // floor: Geometrical Dominator f7053, the real wave descends past the
    // 15-unit ride line (15·√2 above the ramp) where the port landed it.
    const slopeScale = player.mode === "wave" ? sizeScale * 10 / 15 : sizeScale;
    if (!c.slope || !nearSlope(player.x, player.y, c, slopeScale, handoff)) continue;
    // Ride *tangentially*: the climb rate is vx * gradient, so the player
    // already carries the velocity it will leave with. Zeroing yVel while riding
    // and bolting a launch on at the end made the exit a discontinuity — and any
    // step where the ramp briefly stopped claiming the player fired that launch
    // early, mid-ramp, at a fraction of its strength.
    // Only an *uphill* ramp carries velocity. Going downhill the surface holds
    // the player against gravity anyway, and handing them a -387 tangential
    // velocity instead slammed them into whatever flat solid the ramp ended at
    // (level 16 x=9320 died on a thin ledge that way).
    const uphill = slopeUphill(c) === (c.slope.cy < 0);
    const rideVel = uphill ? run.speed * slopeGradient(c) * g : 0;
    const launchVel = uphill ? slopeLaunchVelocity(c, run.speed, player.mode) * g : 0;
    const r = resolveSlope(player.x, player.y, player.yVel, c, g, slopeScale, slopeBump,
      player.slopeTime > 0, rideVel, handoff, run.speed);
    if (r.result === "death") { die(s, "slope", c.id); return true; }
    // Two ramps in one step: the higher placement wins. Hexagon Force f6383,
    // on a staircase of 45° tiles the next tile lifts the cube to its line
    // (166.04) and the tile it is leaving must not then snap it back down to
    // its ledge (165) — the real cube runs straight on up.
    if (r.result === "land" && onSlope && (r.landY - player.y) * g < 0) continue;
    if (r.result === "land" || r.result === "bump") {
      player.y = r.landY;
      // `hitGround` zeroes the velocity, but the original restores it when the
      // player was genuinely moving up (`if (yVel > 5.0f) setYVelocity(yVel)`),
      // so a ramp can never swallow a jump. See SLOPE_KEEP_VEL.
      // (not at a ramp's ledge, where the game zeroes it outright)
      const keep = !r.ledge && player.yVel * g > SLOPE_KEEP_VEL ? player.yVel : 0;
      player.yVel = keep;
      b.y = player.y;
      if (r.result === "bump") {
        bumpRide = true;
        // A flier pushed up a ramp's wrong side launches off its top like a
        // rider: Hexagon Force f8911-8912, the flipped ship leaves the
        // staircase at 368.3 (= 372.9, the off-cube ramp launch, less one
        // step of its gravity) rather than stopping at the ledge. Only a
        // launch away from the solid side (up a floor ramp, down a ceiling one).
        // (not after sliding along the ledge — Hexagon Force f4036: that ship
        // drops off it with no launch)
        const rising = (c.slope.cx > 0) === (c.slope.cy < 0);
        const away = c.slope.cy < 0 ? 1 : -1;
        const half = HALF0 * sizeScale;
        const atLedge = Math.abs(r.landY - (c.y + away * (c.hh + half))) < 1e-6;
        // one step at the ledge is the top of the climb (f8910); a second is
        // sliding along it
        if (atLedge && player.slopeBumpLedge) { player.slopeVelocity = 0; player.slopeBumpLaunch = false; }
        player.slopeBumpLedge = atLedge;
        if (!atLedge && (rising ? 1 : -1) === away) {
          player.slopeVelocity = Math.abs(slopeLaunchVelocity(c, run.speed, player.mode)) * away;
          player.slopeBumpLaunch = true;
        }
      }
      if (r.result === "land") {
        grounded = true;
        onSlope = true;
        player.slopeVelocity = launchVel;
        // ...but never over the top of a jump the snap just preserved, or the
        // ramp eats it after all — downhill hands out a flat 0. At the ledge
        // the snap zeroes it (see `resolveSlope`).
        if (!keep) player.yVel = r.ledge ? 0 : rideVel;
      }
    }
  }
  return false;
  };

  // **Portals act inside the walk, before the solids are resolved**
  // (`collisionCheckObjects`, win 0x214a57-0x214a7d: types 0 and 0x15 are
  // only collected, at 0x215f33, and resolved after the walk, at 0x2144f0).
  // Slopes are met in that walk too (0x215e73) and are all taken first here:
  // Dash f5191, a speed portal crossed on a ramp's last step leaves that
  // step's ramp on the old speed. No portal moves the player: one that grows
  // it leaves it inside its floor for the solids to lift (see `refreshBox`).
  const wh = 5 * sizeScale, sh = 15 * SPIDER_SIZE * sizeScale;
  const pb0: Box = player.mode === "wave" ? { x: b.x, y: b.y, hw: wh, hh: wh }
    : player.mode === "spider" ? { x: b.x, y: b.y, hw: sh, hh: sh } : { ...b };
  /** the player's oriented box, once a tilted object has asked for it */
  let turnedBox: Box | null = null;
  /** a mode toggle turned the player, which marks its rect (see `refreshBox`) */
  let rectMarked = false;
  const firePortal = (it: Interactive) => {
    // once per portal per attempt
    if (s.usedPortals.has(it.index)) return;
    s.usedPortals.add(it.index);
    // Dual (286) / solo (287). Only player 1 owns the partner — a partner
    // crossing the same portal must not spawn a third player, which is
    // why this is skipped for the partner's own pass.
    if (!skipTriggers) {
      if (it.id === 286 && !s.dual) { s.dual = spawnDual(s, it.y); note(s, "dual on"); }
      else if (it.id === 287 && s.dual) { s.dual = undefined; note(s, "dual off"); }
    }
    const before = player.y;
    const anchor = player.cameraYCenter;
    const wasFlipped = player.gravityFlipped;
    // every mode toggle that changes state calls `setRotation(0)` (win
    // 0x39a56f, 0x39a8b6, 0x39aba2, 0x39b012, 0x39b7aa, 0x39bb4a), which marks
    // the rect when the rotation is not already that (0x197e16-0x197e2d); a
    // reversed or sideways player is then stood at 180 or 90 (0x39622a-0x396268).
    // APPROXIMATION: the game compares exactly; the modelled rotation of a
    // spider long at rest is still 7e-32 where the real one is 0 (Dash f9310)
    if (GAMEMODE_PORTALS[it.id] && GAMEMODE_PORTALS[it.id] !== player.mode
      && (player.reversed || player.sideways || Math.abs(player.rotation) > 1e-6)) rectMarked = true;
    applyPortal(it.id, it.props, player, run, onDual, undefined, false);
    // (a mode toggle ends on `stopRotation`, the ball's: win 0x39b6af-0x39b6bf;
    // a pad the walk meets after this portal spins the mode it leaves)
    // the portal's event (win 0x212fcd and the per-portal sites after 0x214cfa)
    if (s.triggers?.rt.eventListeners.size && OBJECT_EVENT[it.id]) gameEvent(s.triggers.rt, OBJECT_EVENT[it.id]);
    if (rectMarked) turnedBox = null;
    // **A dual keeps the pair on opposite gravity.** `GJBaseGameLayer::
    // flipGravity` (m1 0xfd41c): when the flip changes the player and the
    // two are in the same mode (and the level is not two-player, kA10),
    // the other player gets `flipGravity(!flip)` too — halving included.
    // Hexagon Force f13494: player 1 crosses a normal-gravity portal and
    // the real player 2 flips (and halves) on the same frame.
    // A gravity flip on a moving block turns that block into the
    // ceiling that pushes the player (Dash f6857: a sideways ball riding
    // group 300 flipped back by portal 81 is pushed off it at -1 raw,
    // as a UFO under a descending block is — PHY-97)
    if (player.gravityFlipped !== wasFlipped && s.ground) {
      s.ceiling = { index: s.ground.index, y: s.ground.y, py: player.y, hw: b.hw, anyMode: true };
      s.ground = null;
    }
    const partner = s === root ? root.dual : root;
    // (not once an Options trigger has unlinked dual gravity, key 160:
    // `flipGravity` win 0x212b3f reads layer+0x860 first)
    if ((it.id === 10 || it.id === 11) && partner && player.gravityFlipped !== wasFlipped
      && sameDualMode(partner.player, player) && !root.triggers?.rt.options.unlinkDualGravity) {
      flipGravity(partner.player, !player.gravityFlipped);
      // The partner then meets the portal on its own pass this frame
      // and, being on the other gravity now, flips back — flipping player
      // 1 back in turn. That is the real run: player 1 is halved twice
      // (65.66 -> 32.83, leaving at 39.4 on f13495) and so is player 2.
    }
    // **Inside a dual, a gamemode portal does not move the band to its
    // own centre**: `updateDualGround` works it out again on the dual
    // portal's y, for the taller of the two modes (`dualAnchor`) — measured
    // on level 16's dual ship (x=12800..13700): each player crosses its
    // own ship portal (centres 450 and 330), yet the real player 1 flies
    // exactly 255..525, which is 390 ± 135 with 390 the dual's anchor.
    // Taking each portal's own centre put player 2's floor 60 units low
    // and its ceiling in the middle of the corridor.
    if (s.dual || root !== s) {
      const other = s === root ? root.dual?.player : root.player;
      if (other && GAMEMODE_PORTALS[it.id]) player.dualGroundless = other.dualGroundless = false;
      if (player.dualPortalY !== undefined && other && GAMEMODE_PORTALS[it.id]) {
        // `updateDualGround` on the mode change: both players' band moves
        const c = dualAnchor(player.dualPortalY, player.mode, other.mode);
        player.cameraYCenter = c;
        other.cameraYCenter = c;
      } else player.cameraYCenter = anchor;
    }
    // the view's centre inside a dual: a ball portal sets it with the dual's 270 height
    // (`cameraCenterForDualBall`); any other mode change returns it to the dual's anchor
    if (s === root && s.dual && GAMEMODE_PORTALS[it.id]) {
      player.dualCamCentre = GAMEMODE_PORTALS[it.id] === "ball"
        ? cameraCenterForDualBall(propFloat(it.props, P.Y, player.y)) : undefined;
    }
    if (it.id === 287) player.dualCamCentre = undefined;
    note(s, `portal ${it.id}`
      + (Math.abs(player.y - before) > 1 ? ` y${before.toFixed(0)}->${player.y.toFixed(0)}` : ""));
  };
  const waveBox: Box = { x: player.x, y: player.y, hw: 5 * sizeScale, hh: 5 * sizeScale };
  let staleBox = false;
  const refreshBox = () => {
    staleBox = false;
    boxMode = player.mode;
    sizeScale = player.mini ? MINI_SCALE : 1;
    half = HALF0 * sizeScale * (boxMode === "spider" ? SPIDER_SIZE : 1);
    modeHalf = HALF0 * sizeScale * (boxMode === "spider" ? SPIDER_SIZE : hitboxScale(boxMode));
    b.hw = b.hh = half;
    waveBox.hw = waveBox.hh = 5 * sizeScale;
  };
  const walkPortal = (it: Interactive) => {
    // **A tilted object is met with the player's oriented box as well**
    // (win 0x214b67-0x214bc8), which has its own mark (+0x369, set with the
    // rect's at 0x197e2d and 0x39c676) and is worked out when it is next
    // asked for (`updateOrientedBox`, 0x1a1570: width x scale as they are
    // then). So a wave turned UFO meets the tilted portal after that one with
    // the UFO's box inside the rect it began with (Geometrical Dominator f19315).
    if (it.obb && !turned) {
      if (Math.abs(pb0.x - it.x) > pb0.hw + it.hw || Math.abs(pb0.y - it.y) > pb0.hh + it.hh) return;
      if (!turnedBox) {
        const h = (player.mode === "wave" ? 5 : 15 * (player.mode === "spider" ? SPIDER_SIZE : 1)) * (player.mini ? MINI_SCALE : 1);
        turnedBox = { x: b.x, y: b.y, hw: h, hh: h };
      }
      if (!obbTouches(turnedBox, -player.rotation * Math.PI / 180, it)) return;
    } else if (!touchesRect(pb0, it)) return;
    firePortal(it);
    if (gravitySign(player) !== g) flippedAt = Math.min(flippedAt, it.index);
  };
  // **One walk, in the game's order** (`walkColumn`; each column sorted at
  // win 0x2143a6): each pad, ring, portal and slope acts where it is met (the
  // jump table at 0x215fe0).
  const walk: { sec: number; obj: number; it?: Interactive; c?: Collider }[] = [];
  for (const it of around) {
    if (it.kind === "pad" || it.kind === "orb" || WALK_PORTAL(it)) {
      walk.push({ sec: walkColumn(it), obj: it.obj, it });
    }
  }
  for (const c of near) {
    if (c.slope && c.kind !== "hazard") walk.push({ sec: walkColumn(c), obj: c.index, c });
  }
  walk.sort((p, q) => p.sec - q.sec || p.obj - q.obj);
  let legacyDone = nativeOn;
  let column = -1;
  for (const w of walk) {
    // each column's walk reads the player's rect again (win 0x2149b8), which
    // is worked out anew once a mode toggle's turn has marked it
    if (w.sec !== column) {
      column = w.sec;
      if (rectMarked && (boxMode !== player.mode || sizeScale !== (player.mini ? MINI_SCALE : 1))) {
        refreshBox();
        ib.hw = ib.hh = modeHalf;
        pb0.hw = pb0.hh = boxMode === "wave" ? 5 * sizeScale : b.hw;
      }
    }
    if (w.c) {
      if (walkSlope) { if (walkSlope(w.c)) return; }
      else if (!legacyDone) { legacyDone = true; if (legacySlopes()) return; }
      pb0.x = b.x; pb0.y = b.y;
      turnedBox = null;
    } else if (w.it!.kind === "pad") walkPad(w.it!);
    else if (w.it!.kind === "orb") {
      walkRing(w.it!);
      pb0.x = b.x; pb0.y = b.y;
      turnedBox = null;
    } else walkPortal(w.it!);
  }
  slopesDone();
  g = gravitySign(player);
  // the mode flags are read live by the solid pass (win 0x391c11-0x391c33)
  flier = player.mode === "ship" || player.mode === "ufo" || player.mode === "swing";
  inset = flier ? 6 : CLIP_INSET;
  bump = flier || player.mode === "ball";
  // **The player's rect is cached** (+0x358, `getObjectRect` win 0x197850)
  // and worked out again only after `PlayerObject::setPosition` marks it
  // (win 0x39c676). `togglePlayerScale` (0x3a0855) and the mode toggles
  // (0x39b050, 0x39bb02, 0x39b30c) write the scale and the size and leave it,
  // so this step's solids and hazards meet the old box until a solid moves
  // the player (0x392d4b, placed by the old height, 0x392d0b); the solids
  // after it meet the new one. ToE 2 f20491, Deadlocked f8504; Dash f9310 (a
  // spider turned cube on one block rises a step later) against f1167 (the
  // next block, reached only by the cube's box and resolved second, lifts it
  // at once); ToE f16051 (that block resolved first: a step later).
  // the wave's own 10 x 10 x scale rect (`toggleDartMode`): Dash f20713, a
  // wave sliding onto D-blocked floor rests 5 above it, not 15
  waveBox.x = player.x; waveBox.y = player.y;
  staleBox = boxMode !== player.mode || sizeScale !== (player.mini ? MINI_SCALE : 1);
  if (rectMarked) refreshBox();
  // **A teleport met in the walk moves the player before the solids and the
  // hazards are tested** (`teleportPlayer` at win 0x21557a, the walk's rect
  // read again at 0x215e78): what the walk collected around the entry is
  // tested against the player at the exit (0x214494, 0x2147c0).
  const teleporting = world.nearInteractives(pb0, s.triggers?.rt, true).some((it) =>
    (it.id === 747 || it.id === 2902) && it.kind === "portal" && !s.usedPortals.has(it.index)
    && (it.obb && !turned ? touchesTilted(pb0, it) : touchesRect(pb0, it)));

  // (`preSlopeCollision`'s side and base strips resolve as ordinary solids)
  const solids: readonly Collider[] = nativeOut.strips.length === 0 ? near : [...near, ...nativeOut.strips.map(
    (r, i): Collider => ({ kind: "solid", x: r.x + r.w / 2, y: r.y + r.h / 2, hw: r.w / 2, hh: r.h / 2, id: 0, index: -1 - i, groups: [] }))];
  // (the solids are resolved last collected first, win 0x2144f0-0x2144fd,
  // each against the rect read again after the one before, 0x21468c)
  const lastCollectedFirst = (list: readonly Collider[]) => [...list].sort((p, q) =>
    p.index < 0 || q.index < 0 ? (p.index < 0 ? 1 : 0) - (q.index < 0 ? 1 : 0) : walkColumn(q) - walkColumn(p) || q.index - p.index);
  /** resolve these solids in turn; true when one of them ended the step */
  const resolveSolids = (list: readonly Collider[]): boolean => {
    for (const c of list) {
      if (c.kind === "hazard" || c.slope) continue;
      // With noclip on, the wave's death on a solid is skipped but the solid is
      // still resolved, so it slides as it does in a D block: the game snaps
      // the player in `collidedWithObjectInternal` and only then calls
      // `destroyPlayer`, which is the one thing a noclip turns off.
      const noclipSlide = debugFlags.noclip && player.mode === "wave" && !dartSlide;
      if (!overlaps(boxMode === "wave" && (dartSlide || noclipSlide) ? waveBox : b, c)) continue;
      // A D block lets the wave slide along solids like a ship instead of dying
      if (player.mode === "wave" && !dartSlide) {
        if (c.passable) continue;
        // the death test is the 0.3 inner rect of the wave's own 10 x 10 box,
        // as for every mode (`getObjectRect(0.3, 0.3)`, win 0x393646)
        // (not scaled with a mini: 0x1976c0 takes the width, +0x2fc, alone)
        const wb: Box = { x: player.x, y: player.y, hw: 1.5, hh: 1.5 };
        if (!overlaps(wb, c)) continue;
        die(s, "wave-solid", c.id);
        if (s.dead || !noclipSlide) return true;
      }
      // ...clamped like the ship, whose tighter inset puts the bump ahead of the
      // inner box; and an H block turns a head hit into a bump for every mode
      const wave = player.mode === "wave";
      let { result, landY } = resolveSolid(
        player.x, player.y, player.yVel, c, g, wave ? 6 : inset, sizeScale * (boxMode === "spider" ? SPIDER_SIZE : boxMode === "wave" ? 1 / 3 : 1),
        bump || hitHead || flipOnHit || wave, world.isDynamic(c.index), preY,
        player.mode === "spider" ? SPIDER_SIZE : wave ? 1 / 3 : 1);
      if (c.passable && result !== "land") continue;
      // **A UFO neither lands on nor bumps the underside of a breakable
      // block**: it breaks it once its inner rect is in it, and until then
      // the block is not there (`collidedWithObjectInternal`, upside down in
      // the landing branch win 0x3924af-0x3924fa, the right way up in the
      // head branch 0x392b6e-0x392bc6; the other breaks, 0x392840 and
      // 0x392e67, are platformer's)
      if (c.breakable && player.mode === "ufo" && result === (g > 0 ? "bump" : "land")) {
        if (Math.abs(player.x - c.x) < 4.5 + c.hw && Math.abs(player.y - c.y) < 4.5 + c.hh) {
          s.destroyed.add(c.index);
          note(s, `broke id${c.id}`);
        }
        continue;
      }
      // **A sliding wave's edge has 6 units of give**, now or one step back.
      // `collidedWithObjectInternal` measures the edge that meets the block
      // pushed 6 into it for a ship, UFO, wave or swing (10 for the others; win
      // 0x391bc1, 0x391c48), and the same edge less this step's dy (0x391ef4 /
      // 0x391f44); either one clearing the face is a landing or a head hit
      // (0x3923df-0x3923e6, 0x392a35-0x392a45), and the snap that follows moves
      // the player out before anything can kill it. A fast mini wave moves 4.8
      // a step against a 6-unit box (Dash); and a wave handed from a ceiling
      // ramp to the flat block after it arrives 3.9 into that block, because
      // the block's face is hidden under the ramp for the step before.
      if (wave && result === "death") {
        const wh = 5 * sizeScale, GIVE = 6;
        const floor = g > 0 ? c.y + c.hh : c.y - c.hh, ceil = g > 0 ? c.y - c.hh : c.y + c.hh;
        const lands = (y: number) => (y - g * wh + g * GIVE - floor) * g >= -1e-6;
        const bumps = (y: number) => (ceil - (y + g * wh - g * GIVE)) * g >= -1e-6;
        if (player.yVel * g <= 0 && (lands(player.y) || lands(preY))) { result = "land"; landY = floor + g * wh; }
        else if (player.yVel * g > 0 && (bumps(player.y) || bumps(preY))) { result = "bump"; landY = ceil - g * wh; }
      }
      // a slope the player may be riding onto hides the block face tucked
      // under it (`collidedWithObjectInternal`'s potential-slope scan): ToE 2
      // f21032, the real cube falls past the block beneath a ramp's tall end
      // and lands on the ramp beyond a frame later
      if (slopeView && c.index >= 0 && (result === "land" || result === "bump")) {
        const faces = slopeCoveredFaces(slopeView,
          { x: Math.fround(c.x - c.hw), y: Math.fround(c.y - c.hh), w: Math.fround(2 * c.hw), h: Math.fround(2 * c.hh) }, Math.fround(c.x));
        const topFace = (result === "land") === (g > 0);
        if (topFace ? faces.top : faces.bottom) continue;
      }
      // a ramp already has hold of the player — let it carry them onto the ledge
      if (result === "death" && !onSlope) {
        // A **breakable** block (type 21) takes the death in the player's place:
        // `if (type == Breakable) { destroyObject(object); return 1; }` sits
        // exactly where `destroyPlayer` does for an ordinary solid. It is solid in
        // every other respect, so it still carries you when you land on top —
        // which is why making breakables simply non-solid is wrong.
        if (c.breakable) {
          s.destroyed.add(c.index);
          note(s, `broke id${c.id}`);
          continue;
        }
        // **Safe flip**: within 0.1 s of a gravity flip, a block met head-first
        // stops the player under it instead of killing it (win 0x393675-
        // 0x39372a: `now - m_lastFlipTime < 0.1`, snap to the face, `hitGround`)
        if (player.flipAge !== undefined && player.flipAge < 0.1 && (c.y - player.y) * g > 0) {
          player.y = (g > 0 ? c.y - c.hh : c.y + c.hh) - g * half;
          player.yVel = 0;
          b.y = player.y;
          if (staleBox) refreshBox();
          continue;
        }
        die(s, "solid", c.id);
        return true;
      }
      // The frame after a ramp let go of the rider, a flat solid does not
      // catch it before the ramp's launch fires (`m_wasOnSlope`): Geometrical
      // Dominator frame 505, the cube dips 0.05 into the ledge at y=90 and
      // launches on the next frame instead of landing on it.
      if (result === "land" && !onSlope && player.slopeTime > 0) continue;
      // A ramp that has just taken the player wins over a flat block that only
      // reaches under the player's box, not its centre: Hexagon Force f5887, a
      // cube lands 4.16 past a thin ledge's end onto the downhill ramp that starts
      // there and rides the ramp's line (224.69), not the ledge's top (224.95).
      if (result === "land" && onSlope && Math.abs(player.x - c.x) > c.hw) continue;
      if (result === "land") {
        player.y = landY;
        if (player.yVel !== 0) zeroedBy = c;
        player.yVel = 0;
        grounded = true;
        b.y = player.y;
        floorAt = landY - g * half;
        s.ground = world.isDynamic(c.index) ? { index: c.index, y: c.y } : null;
        landedOn = c;
        // the cube's landing snap: keeps a chain of identical jumps aligned.
        // Cube only, exactly as the original guards the call.
        if (player.mode === "cube") landed.push(c);
        if (staleBox) refreshBox();
      } else if (result === "bump") {
        player.y = landY;
        ceilAt = landY + g * half;
        // a push from a block that caught a falling player up leaves its fall
        // speed alone (Deadlocked f21527: freed, it is at the cap at once)
        if (player.yVel * g > 0) { player.yVel = 0; zeroedBy = c; }
        player.rotBumped = true;
        b.y = player.y;
        // remember a trigger-moved ceiling a flier is pressed against
        if ((player.mode === "ship" || player.mode === "ufo") && world.isDynamic(c.index)) {
          s.ceiling = { index: c.index, y: c.y, py: player.y, hw: b.hw };
        }
        // **F block: a head hit flips gravity** (`didHitHead`, m1 0x3834bc: with
        // `m_stateFlipGravity` set it calls `flipGravity(!m_isUpsideDown)` and
        // sets the velocity to 2.0 raw toward the new ground, marking a jump).
        // Dash f3012: the cube jumps into a rising ceiling inside an F block and
        // then rides that ceiling upside down instead of dying against it.
        if (flipOnHit) {
          flipGravity(player, !player.gravityFlipped);
          player.yVel = -2 * 54 * gravitySign(player);
          if (player.mode === "cube") {
            landRotation(player, false, false);
            player.rotLanded = true;
          }
          player.jumping = true;
        }
        if (staleBox) refreshBox();
      }
    }
    return false;
  };
  if (!teleporting && resolveSolids(lastCollectedFirst(solids))) return;

  // The cube's landing snap. The original runs it once per colliding object,
  // from inside `collidedWithObjectInternal`, and the last call is the one that
  // sets `m_lastGroundObject` — so the iteration order decides which block the
  // *next* landing measures its rhythm from.
  //
  // **Every block under the resolved player counts, not just the one our loop
  // resolved against.** `CCRect::intersectsRect` counts exact touching, so a
  // player that lands straddling two blocks collides with both and the snap
  // runs twice; our resolver stops at the first, because once it has lifted the
  // player onto the surface the second only touches. Missing the second block
  // cost a snap every time a landing straddled a seam — the single largest
  // remaining source of x drift in the recorded runs.
  if (landed.length && player.mode === "cube") {
    const surface = player.y - g * half;
    const touching = near.filter((c) =>
      c.kind === "solid" && !c.slope &&
      Math.abs(player.x - c.x) <= half + c.hw + 1e-6 &&
      Math.abs(surface - (c.y + g * c.hh)) <= 1e-6);
    // Breakable blocks never take part in the rhythm snap: Electroman
    // Adventures frame 2121, the real cube lands from one brick (143) onto
    // another at a snapping offset and is not moved.
    const list = (touching.length ? touching : landed).filter((c) => !c.breakable);
    // Reverse level order. **This one is measured, not read out of the
    // binary**: the original's section iteration is not the level's object
    // order, and over the 21 recorded runs reverse order costs 378 divergences
    // against 440 for forward order and 398 for right-to-left. Revisit if the
    // section build order ever gets decoded.
    list.sort((p, q) => walkColumn(q) - walkColumn(p) || q.index - p.index);
    const speedIndex = (SPEEDS as readonly number[]).indexOf(run.speed);
    for (const c of list) {
      // **Both blocks where they are now.** The game keeps a pointer to the
      // last ground object (`m_lastGroundObject`), not a copy of its position,
      // so a moved block is compared at its current place with the new one's
      // current place. Geometrical Dominator f8156: a block lifted 90 lands
      // the real cube in rhythm with its predecessor (nudged 1.0); f1130: two
      // blocks moved together by one group keep their spacing, so no nudge —
      // which a stored (stale) predecessor position had got wrong.
      const obj = { index: c.index, x: c.x - (c.ox ?? 0), y: c.y - (c.oy ?? 0) };
      if (rt && player.snapObject >= 0 && player.snapObject !== c.index
          && world.isDynamic(player.snapObject)) {
        const now = world.placedCollider(player.snapObject, rt);
        if (now) { player.snapObjectX = now.x; player.snapObjectY = now.y; }
      }
      if (checkSnapJump(player, obj, speedIndex)) b.x = player.x;
    }
  }

  // **Hazards last, against where the solids put the player.** The game
  // collects hazards into `m_hazardCollisionObjects` during the collision pass
  // and kills against them only after the solids have moved the player.
  // Testing them first killed a landing that the game lets through: Can't Let
  // Go frame 2437, the real run drops past a spike's tip while its edge
  // overlaps the next block by 0.74 units, the block lifts it to y=45, and it
  // jumps on — the port died on the spike from the pre-landing position.
  const hb: Box = { x: player.x, y: player.y, hw: modeHalf * debugFlags.hazardScale, hh: modeHalf * debugFlags.hazardScale };
  for (const c of teleporting ? [] : near) {
    if (c.kind !== "hazard") continue;
    const hit = c.obb && c.radius === undefined && !turned ? touchesTilted(hb, c) : hitsHazard(hb, c);
    if (hit) { die(s, "hazard", c.id); return; }
  }

  // **Stick to the ground** (`postCollision`, m1 0x37cea4–0x37d0f8): a player
  // who did not land this step but landed on a solid last step is placed back
  // on it when its top is less than 5·dt (1.25 at a 240 Hz step) below the
  // player's underside and they still overlap across; failing that — when the
  // last ground was a moving block — on a moving block found the same way
  // (`testForMoving` m1 0x37dde4, `[0x5f8]`). Geometrical Dominator f21373: a
  // mini ship walks off descending block 469 onto 468 (0.05 lower, same group)
  // and the real ship is on 468's top that same step.
  // APPROXIMATION (A53): the 10·dt ([0xb08]) and 20·dt ([0x514]) tolerances,
  // the `[0x650]` gate and sideways play are not modelled.
  if (!grounded && s.stick && !turned && !teleporting && player.yVel * g <= 0) {
    const tol = 5 * dt * 60;
    const bottom = player.y - g * half;
    const stickTo = (c: Collider): boolean => {
      if (c.kind !== "solid" || c.slope || Math.abs(player.x - c.x) > b.hw + c.hw) return false;
      const top = g > 0 ? c.y + c.hh : c.y - c.hh;
      const gap = (bottom - top) * g;
      if (gap < 0 || gap >= tol) return false;
      player.y = top + g * half;
      player.yVel = 0;
      grounded = true;
      floorAt = top;
      b.y = player.y;
      landedOn = c;
      s.ground = world.isDynamic(c.index) ? { index: c.index, y: c.y } : null;
      return true;
    };
    const last = near.find((c) => c.index === s.stick!.index);
    if (!(last && stickTo(last)) && s.stick.moving) {
      for (const c of near) if (world.isDynamic(c.index) && c.index !== s.stick.index && stickTo(c)) break;
    }
  }
  s.stick = landedOn ? { index: landedOn.index, moving: world.isDynamic(landedOn.index), ...(landedOn.material ? { material: landedOn.material } : {}) } : undefined;

  // **A player who walks off the platform this step is not carried by it**:
  // Dash f543, the real cube leaving a platform that is still easing to a stop
  // drops exactly one gravity step, without the platform's last 0.002.
  if (!grounded && carried !== 0) player.y -= carried;
  // **A solid that was lifting the player faster than 5 a frame and slows by
  // more than half a unit, or is left, throws them on at its old speed**
  // (`postCollision` win 0x38eb5c-0x38ec6f: +0x638 last step's rise, +0x630
  // this step's, from the solid's own movement over dt — 0x391db5, 0x39269a;
  // capped at 20, and only when it beats the velocity they already have).
  // Dont Boost Y (key 496, +0x51d -> +0xae4, 0x392672) switches it off.
  // a slope's rise comes from the routine (win 0x390912-0x390927), read and
  // cleared as the game does once a step (0x38ef0a)
  const slopeRise = nativeOn && ns ? ns.groundYVelocity : 0;
  if (nativeOn && ns) ns.groundYVelocity = 0;
  const lift = (grounded && s.ground
    && s.triggers?.level.objects[s.ground.index]?.props.get(496) !== "1" ? carried * g / (dt * 60) : 0) || slopeRise;
  const lifted = s.rise ?? 0;
  s.rise = lift;
  if (lifted > 5 && lifted - lift > 0.5 && Math.min(lifted, 20) * RAW_VELOCITY >= player.yVel * g) {
    // the boost routine (win 0x39fee0): velocity to 0.001, launch flag, boosted latch, off the ground
    player.yVel = Math.round(Math.min(lifted, 20) * 1000) / 1000 * RAW_VELOCITY * g;
    player.noClamp = player.boosted = true;
    grounded = false;
  }
  if (grounded) {
    // (a pad that fired after this step's landing has already started its spin)
    // (the ground plane is met before the walk, win 0x213b87-0x214120: a
    // portal crossed on it leaves that landing to the mode it was in)
    if (!player.rotLaunched && !(onPlane && !landedOn && player.mode !== boxMode0)) {
      landRotation(player, !!player.ns?.isOnSlope, !!player.ns?.wasOnSlope);
      player.rotLanded = !onPlane;
    }
    player.onGround = true;
    player.groundGrace = 0;
  } else if (player.yVel !== 0) {
    s.ground = null;
    // An upside-down player off its surface keeps its jump while it is still
    // drifting slowly back toward that surface: `0 ≤ yVel ≤ 2·m_gravity` raw (see
    // `GROUND_GRACE` below).
    // In a dual the right-way-up player has the same grace, mirrored (the
    // test at win 0x39a430 negates gravity under +0xa99)
    const rise = speedConstants(s.run.speed).rise;
    const still = !isFlyingMode(player.mode) && (player.onGround || player.groundGrace > 0)
      && (player.gravityFlipped ? player.yVel >= 0 && player.yVel <= rise
        : player.inDual === true && player.yVel <= 0 && player.yVel >= -rise);
    player.groundGrace = still ? 1 : 0;
    player.onGround = false;
  }

  // **Player squeeze** (level header kA31, "Destroys player when squeezed
  // between two objects"; `postCollision` m1 0x37c6bc): a step that touched
  // both a floor and a ceiling whose gap is under 0.7 of the player's height
  // destroys it (0.8 in platformer). Without it a flier caught between a floor
  // and a descending crusher was flattened and lived.
  if (player.squeeze && floorAt !== undefined && ceilAt !== undefined
    && Math.abs(ceilAt - floorAt) < 0.7 * 2 * half) {
    die(s, "squeeze", 0);
    return;
  }

  // --- slope launch ---
  // `getModifiedSlopeYVel()` decompiles as:
  //     if (diff > 0.1) { if (diff * 10.0 > 0.4) return v * diff; else return v * 0.4f; }
  //     else return v * 1.f;
  // The inner test is **dead code** — under `diff > 0.1`, `diff * 10` is always
  // above 0.4 — which is the signature of a lost `* 10.0`. Read literally the
  // launch off a two-tile ramp is 60 u/s, an apex of 0.6 units: invisible, and
  // players report ramps should hop you. Read as `clamp(diff * 10, 0.4, 1)` it
  // is 312 u/s, an apex of ~17 units — a small hop, which matches. Taking the
  // clamped reading; revisit if a cleaner decompilation turns up.
  if (nativeOn && ns && slopeView) {
    if (nativePostCollision(player, ns, slopeView)) player.noClamp = player.boosted = true;
    const lgo = ns.lastGroundObject;
    if (lgo) {
      const obj = s.triggers?.level.objects[lgo.id - 1];
      try {
        nativeSlopeFollow(slopeHost(nativeOut), ns, slopeView, obj?.props.get(289) === "1", !!s.stick?.material);
      } catch (e) { if (e !== DIED) throw e; }
      if (nativeOut.died) { die(s, "slope", obj?.id ?? 0); return; }
    }
    // what `updateJump`'s slope boost reads next step (see applySlopeBoost)
    player.slopeVelocity = ns.slopeVelocity * RAW_VELOCITY;
    player.slopeTime = ns.isOnSlope || ns.wasOnSlope ? ns.time - ns.slopeStartTime : 0;
  } else {
  player.slopeBumpRide = bumpRide;
  if (!bumpRide) player.slopeBumpLedge = false;
  if (onSlope || bumpRide) {
    player.slopeTime += dt;
  } else if (player.slopeTime > 0) {
    const diff = player.slopeTime;
    const launch = player.slopeVelocity * Math.min(1, Math.max(0.4, diff * 10));
    // a bump launch points away from the ramp, whichever way gravity pulls
    const dir = player.slopeBumpLaunch ? Math.sign(launch) : g;
    if (launch * dir > player.yVel * dir) {
      player.yVel = launch;
      player.noClamp = true;
    }
    player.slopeBumpLaunch = false;
    player.slopeTime = 0;
    player.slopeVelocity = 0;
  }
  }

  // --- portals / orbs / pads / coins ---
  // Tested against the player's full box, not a centre point. A pad lies flat
  // on the floor (box y = 0..4) while a grounded player's centre sits at y=15,
  // so a point test can never reach one — ground pads simply never fired.
  // The wave meets them with its own small rect (10 x 10 x scale — see the
  // `toggleDartMode` note below), not the 30-unit box.
  // (queried with the wave's real 10 x 10 x scale rect — see the
  // `toggleDartMode` note below; querying with the inner box never fetched the
  // objects only that rect reaches: Deadlocked f18783, ship portal #178)
  const pb: Box = { x: b.x, y: b.y, hw: pb0.hw, hh: pb0.hh };
  let anyPad = false;
  let anyOrb = false;
  /** rebuilt from scratch each step, so leaving an interactive re-arms it */
  const nowTouching = new Set<number>();
  // and so does the touched ring: `_touchedRingObject` only ever names a ring
  // the player is on *now*, or a press made long after leaving one would still
  // fire it from across the level
  s.touchedOrb = null;
  /** the rings under the player now, those it was already on first */
  const ringsNow: Interactive[] = [];
  /** teleports run after every other portal in this pass — see below */
  const teleports: Interactive[] = [];
  // `_touchedPadObject` is set the instant a pad fires and is read by the next
  // pad in the *same* collision pass, so start from last step's value and
  // update it immediately. Reading only last step's value let two pads whose
  // trigger ranges overlap both fire on the same step — two gravity flips that
  // cancel, which is why level 12's pair did nothing unless you clipped the
  // leading edge of the first one on its own.
  for (const it of world.nearInteractives(pb, s.triggers?.rt, true)) {
    const was = s.touching.has(it.index);
    // **The box is the one the pass started with**, whatever a portal earlier
    // in the pass turns the player into (`getObjectRect()` reads the size the
    // mode switch leaves, but the whole pass runs on the same rect). Both
    // directions are in the runs: Geometrical Dominator f19315 (a wave's rect
    // meets the UFO and mini portals in one pass) and Dash f20236 (a cube's
    // box meets the wave portal and the size portal just past it).
    const cur = pb;
    // **The wave meets portals, orbs and pads with a 10 x 10 rect**, scaled
    // by the player's scale: `toggleDartMode` (m1 0x38cf84) sets the wave's
    // `m_width = m_height = 10` (+0x2fc/+0x300), and `collisionCheckObjects`
    // tests objects against `getObjectRect()` = size x `m_playerScale`. This
    // replaces two fitted sizes (3.75 for size portals, 5.25 for gravity and
    // dual portals — the latter's 4.9-5.8 fit contains the real 5). Resync
    // 49 -> 48: Blast Processing and Fingerdash gain, Deadlocked f867 and Dash
    // f20237 (mini/2.2 wave cases) do not — see BUGS.
    const inside = it.obb && !turned ? touchesTilted(cur, it) : touchesRect(cur, it);
    if (!inside) continue;
    // GJBaseGameLayer::gravBumpPlayer (m1 0x1006dc) rejects a blue pad
    // unless isFacingDown() matches the player's gravity. The facing test
    // truncates rotation to integer degrees and XORs the Y flip
    // (GameObject::isFacingDown, 0x4f9198). Reject before recording contact:
    // a co-located portal may change gravity while we're still inside it.
    if (it.kind === "pad" && it.id === 67 && !gravityPadFaces(it, player)) continue;
    // (a pad the walk refused before a portal turned gravity stays refused this step)
    if (padsRefused.has(it.index) && it.index < flippedAt) continue;
    nowTouching.add(it.index);
    switch (it.kind) {
      case "portal":
      case "speed":
        // A teleport is deferred to the end of the pass: it moves the player,
        // and levels stack other portals at the same spot (level 20 x=3327 has
        // a normal-gravity portal on top of the teleport). Firing the teleport
        // first carries the player out of the gravity portal's reach, so it
        // never applies and you arrive at the destination still flipped — the
        // pads there then launch you *into* the floor.
        if (it.id === 747 || it.id === 2902) { teleports.push(it); break; }
        break;
      case "orb":
        // A ring this player has already activated is skipped before the
        // overlap test (`collisionCheckObjects`, vtable +0x560 at win
        // 0x214a83-0x214a94): it is not touched, not powered, and does not
        // take the next press from the spider's teleport or the cube's jump.
        if (s.usedOrbs.has(it.index)) break;
        anyOrb = true;
        // `playerTouchedRing` (win 0x217e40) powers the ring on every step it
        // is touched; `RingObject::powerOnObject` (0x4a1d10) answers the first
        // of them with `spawnCircle` unless the ring has No Effects (key 116,
        // +0x41c) or is id 3643. It powers off the step it stops being touched.
        if (!was && !propBool(it.props, 116) && it.id !== 3643) {
          root.effects.push({ kind: "orbTouch", player: s === root ? 0 : 1, obj: it.obj, id: it.id, index: it.index, ...toWorld(player, it.x, it.y) });
        }
        // the touched ring, for the press that arrives before the next step
        // (`pushButton`) — see `fireTouchedOrb`.
        // A press takes one ring of each kind (`PlayerObject::ringJump`, win
        // 0x398c00: flags [0x98b] jump rings, [0x98c] toggle orbs — type 36 —
        // and [0x98d] teleport orbs), and the first `ringJump` reached takes
        // it. Orbit x 810 stacks two toggle orbs on one spot; only the first
        // spawns the group that moves the spikes away.
        if (!s.usedOrbs.has(it.index) && !(it.id === 1594 && s.touchedOrb?.id === 1594)) s.touchedOrb = it;
        ringsNow.push(it);
        break;
      case "pad":
        anyPad = true;
        // Auto-fire on entry. Nothing else holds a gravity pad back: the
        // facing test above is the game's whole guard (see `gravityPadFaces`),
        // so a pad on the opposite surface fires while the first is still touched.
        if (!padsFired.has(it.index) && !was && !padSpent(s, it)) {
          const wasFlipped = player.gravityFlipped;
          firePad(s, root, it, player, wasFlipped, world);
          root.effects.push({ kind: "pad", player: s === root ? 0 : 1, obj: it.obj, id: it.id, index: it.index, ...toWorld(player, it.x, it.y) });
          spendPad(s, it);
          note(s, `pad ${it.id}`);
        }
        break;
      case "coin":
        if (!s.collected.has(it.index)) {
          s.collected.add(it.index);
          s.destroyed.add(it.obj);
          root.effects.push({ kind: "coin", player: s === root ? 0 : 1,
            obj: it.obj, id: it.id, index: it.index, ...toWorld(player, it.x, it.y) });
          run.coins++;
          // "user coin" (`checkCollisions`, win 0x215c5a)
          if (s.triggers) gameEvent(s.triggers.rt, 62);
        }
        break;
      case "collect":
        // The collectible (1614). `collisionCheckObjects` (+1516..1628) guards
        // it with `hasBeenTriggered`/`storeTriggeredID` — once per object per
        // attempt — then runs the object's own pickup (`collectPickup`). The
        // object is removed from the level, so the scene stops drawing it.
        if (!s.collected.has(it.index)) {
          s.collected.add(it.index);
          s.destroyed.add(it.obj);
          // "pickup item" (the collectible's entry of the table at win 0x232560)
          if (s.triggers) gameEvent(s.triggers.rt, 63);
          // `destroyObject` (win 0x216106): with a particle id (key 440,
          // +0x6ac) the item spawns that group's particle objects where it
          // is, as a Spawn Particle trigger would, in place of its own puff
          const particle = propInt(it.props, 440, 0), at = toWorld(player, it.x, it.y);
          root.effects.push({ kind: "collect", player: s === root ? 0 : 1,
            obj: it.obj, id: it.id, index: it.index, ...at, ...(particle > 0 ? { ownParticle: true } : {}) });
          if (!skipTriggers && s.triggers) {
            if (particle > 0) s.triggers.rt.particleSpawns.push({ group: particle, posGroup: 0, x: at.x, y: at.y, dx: 0, dy: 0, rot: 0, scale: 1, matchRot: false });
            collectPickup(s.triggers.rt, it.props);
          }
          note(s, `collect ${it.id}`);
        }
        break;
    }
  }

  // Teleports last, on ordinary box overlap. (A centre-reached rule used to
  // stand in for the hitbox's 12-unit offset, which interactives did not
  // apply; with the offset turned with the portal, plain overlap matches the
  // real runs — Fingerdash f4923, and three fewer faults in Deadlocked.)
  let teleportedNow = false;
  for (const it of teleports) {
    if (s.usedPortals.has(it.index)) continue;
    s.usedPortals.add(it.index);
    teleportedNow = true;
    const before = player.y;
    const anchor = it.id === 2902 && s.triggers
      ? groupAnchor(s.triggers.level, s.triggers.rt, propInt(it.props, P.TARGET_GROUP_ID, -1), true)
      : null;
    // the step runs in the player's frame (src/game/frame.ts)
    const exit = anchor && toLocal(player, anchor.x, anchor.y);
    applyPortal(it.id, it.props, player, run, onDual, exit);
    if (s.triggers?.rt.eventListeners.size) {
      gameEvent(s.triggers.rt, 59);
      // "teleported" (`teleportPlayer`, win 0x2107be)
      gameEvent(s.triggers.rt, 25, 0, s === root ? 1 : 2);
    }
    player.teleported = true;
    s.teleportedStep = true;
    if (propBool(it.props, 464)) root.camSnap = true;
    note(s, `portal ${it.id} y${before.toFixed(0)}->${player.y.toFixed(0)}`);
    // **A teleport always reaches the player before the block that stopped
    // it**: `checkCollisions` (m1 0xfe188) walks the sections through
    // 0xff074, which acts on portals, pads and orbs as it meets them but only
    // *collects* solids (type 0/0x15, into [0x3008]) and resolves them after
    // the walk, last collected first (0xfecf8 → `collidedWithObject`). So the
    // player leaves with the velocity it had before this pass's blocks: Dash
    // f14826 (a cube on a block, gravity step kept), Deadlocked f14070 (a
    // flipped ship on a ceiling block). This replaces the fitted section-order
    // test (BUGS PHY-88/92) and is fault-neutral against it.
    if (zeroedBy && zeroedBy.index >= 0) {
      player.yVel = velBeforeCollisions;
    }
    // **The pass carries on at the exit, in object order**: objects listed
    // *after* the teleport are tested at the new position in this same pass
    // (`collisionCheckObjects` walks one list), earlier ones next frame.
    // Deadlocked f11480: teleport #122 drops the flipped cube onto yellow pad
    // #124 and normal-gravity portal #125 — the real cube leaves at exactly
    // -345.6, the pad's -691.2 (fired while still flipped) halved by the
    // flip. Fingerdash f4712 (portal #19 before teleport #20) and Deadlocked
    // f2531 (pads #28/#29 before teleport #30) meet theirs a step later.
    const h = player.mode === "wave" ? 5 * (player.mini ? MINI_SCALE : 1) : b.hw;
    const at: Box = { x: player.x, y: player.y, hw: h, hh: h };
    const there = world.nearInteractives(at, s.triggers?.rt)
      .filter((o) => o.index > it.index && !nowTouching.has(o.index) && touchesRect(at, o))
      .sort((p, q) => p.index - q.index);
    const seen = new Set<number>();
    for (const o of there) {
      if (seen.has(o.index)) continue;
      seen.add(o.index);
      if (o.kind === "pad" && !padSpent(s, o) && (o.id !== 67 || gravityPadFaces(o, player))) {
        nowTouching.add(o.index);
        const wasFlipped = player.gravityFlipped;
        firePad(s, root, o, player, wasFlipped, world);
        spendPad(s, o);
        root.effects.push({ kind: "pad", player: s === root ? 0 : 1, obj: o.obj, id: o.id, index: o.index, ...toWorld(player, o.x, o.y) });
        note(s, `pad ${o.id} at teleport exit`);
      } else if ((o.kind === "portal" || o.kind === "speed") && o.id !== 747 && o.id !== 2902
        && o.id !== 286 && o.id !== 287 && !s.usedPortals.has(o.index)) {
        // (any portal or speed change: Deadlocked f7240, a speed portal listed
        // after the teleport sets the new speed on the exit frame)
        s.usedPortals.add(o.index);
        nowTouching.add(o.index);
        applyPortal(o.id, o.props, player, run, onDual);
        note(s, `portal ${o.id} at teleport exit`);
      }
    }
  }

  // **The solids of a teleport step are those around the entry, tested at
  // the exit.** The walk collects every solid of the nine 100-unit sections
  // around the place the player stood when it began (win 0x2141fc-0x2142a0,
  // +0x36a0 = 0.01; 0x215f33), on either side of the teleport, and the pass
  // after it tests each against the rect read again where the teleport left
  // the player (0x214494, 0x21460c-0x214661), last collected first.
  if (teleporting && teleportedNow) {
    const ex = Math.floor(b.x / 100), ey = Math.floor(b.y / 100);
    b.x = player.x; b.y = player.y;
    grounded = false;
    if (resolveSolids(lastCollectedFirst(world.near(b, rt, true).filter((c) => !s.destroyed.has(c.index)
      && Math.abs(Math.floor(c.x / 100) - ex) <= 1 && Math.abs(Math.floor(c.y / 100) - ey) <= 1)))) return;
    if (grounded) { player.onGround = true; player.groundGrace = 0; }
    const xb: Box = { x: player.x, y: player.y, hw: modeHalf * debugFlags.hazardScale, hh: modeHalf * debugFlags.hazardScale };
    for (const c of near) if (c.kind === "hazard" && hitsHazard(xb, c)) { die(s, "hazard", c.id); break; }
  }

  // force blocks (world boxes), sideways too: Dash f17615, a sideways robot
  // reaches the 1.4 block at (20085, 1725) on the step a Rotate Gameplay turns
  // it upright, and the real one gets that step's push on the handed-over
  // velocity (421.2 - 10.53 + 15.3 = 425.95)
  if (s.forces?.length) {
    const wb = world instanceof LocalWorld ? boxToWorld(world.frame, b) : b;
    // (blocks sharing a force ID, key 530, push once: Dash's pair at x 21555)
    const seen = new Set<number>();
    for (const f of s.forces) {
      let hit: boolean;
      if (f.radius) {
        // `playerCircleCollision` (win 0x211df0), the round hazards' own test:
        // centre distance against radius + half the player's width under the
        // level's Fix Radius Collision (kA39, `[0x1cf]`), else `cornersHitCircle`
        hit = f.byCentre ? Math.hypot(wb.x - f.x, wb.y - f.y) <= f.radius + wb.hw : cornersHitCircle(wb, f.x, f.y, f.radius);
      } else hit = Math.abs(wb.x - f.x) < wb.hw + f.hw && Math.abs(wb.y - f.y) < wb.hh + f.hh;
      if (hit) {
        if (f.id !== 0) { if (seen.has(f.id)) continue; seen.add(f.id); }
        player.pendingForce = (player.pendingForce ?? 0) + forceY(f, wb.x, wb.y) * 0.9 * 54 * 60 * dt;
      }
    }
  }
  // an orb without multi-activate is spent for the attempt: `ringJump` ends in
  // `activatedByPlayer` (win 0x399cbd), which only a reset clears, and the
  // collision pass skips the ring from then on (0x214a8c)
  const was = s.touchedRings ?? [];
  s.touchedRings = [...was.flatMap((o) => ringsNow.filter((it) => it.index === o.index)),
    ...ringsNow.filter((it) => !was.some((o) => o.index === it.index))];
  s.touching = nowTouching;
  s.onPad = anyPad;
  s.onOrb = anyOrb;
}

/**
 * Advance the whole attempt by one physics step: player 1, then the dual
 * partner if one exists.
 *
 * **Why the partner is a whole `SimState` rather than a second `PlayerState`:**
 * almost everything in `stepOne` is per-player — the interactives it is
 * touching, the orbs it has spent, the portals it has used, whether it is on a
 * pad. In the original these all live on the `PlayerObject`, and two players
 * genuinely do trigger their own copies of the same portal. Giving the partner
 * its own state gets all of that for free and leaves `stepOne` untouched;
 * splitting `PlayerState` out of `SimState` instead would have meant rewriting
 * 300 lines of collision code that is currently correct.
 *
 * Two things are deliberately **shared** rather than copied, by holding the
 * same object on both sides: the **trigger runtime** (one world, one set of
 * tweens — see `skipTriggers`) and the **destroyed** set (a breakable block
 * smashed by one player is gone for both).
 */
/**
 * **An upside-down player that runs off a surface can still jump while it is
 * slow.** Native, logged per step with the game's own `m_isOnGround`
 * (gd-ui-capture `vseek`, 2026-10-03): an upside-down cube or ball that walks
 * off its ceiling keeps the flag while its world y velocity is still small —
 * Cycles f8759–8761 (ball, +0.129/+0.258/+0.387 raw, grounded), Electroman
 * f15576 (cube, +0.216, grounded) — and loses it once past `2·m_gravity` raw
 * (`updateJump`'s clearing test, m1 0x3773bc, compares the velocity with
 * ±2·`[0x790]`); upright players lose it at once (Hexagon Force f2322, Time
 * Machine f11334). That is ~9 steps for a cube at 1x and ~15 for a ball, which
 * is why every fixed window from 5 to 10 fit the runs and 11 did not (Hexagon
 * Force f1778). A player moving away from the surface (a ball's flip off
 * it, Hexagon Force f13130–13160: grounded 0 throughout) has no grace. The
 * flying modes have no jump to keep. The 0.05 s hold-off at the same site is platformer-only
 * (`[0xb08]` = `m_isPlatformer`). `groundGrace` is 1 while the rule holds.
 */
export const GROUND_GRACE = 1;

/** `PlayerObject::isFlying`: the modes that clamp against a ceiling */
function isFlyingMode(m: Gamemode): boolean {
  return m === "ship" || m === "ufo" || m === "wave" || m === "swing";
}

/**
 * How many times faster than real time the steps must be run: the game feeds
 * its step counter frame time already scaled by the warp, and each step is
 * min(1, warp)/240 long, so a warp above 1 runs warp times as many steps.
 */
export function timeWarpSteps(s: SimState): number {
  return Math.max(1, s.triggers?.rt.timeWarp ?? 1);
}

export function simStep(
  s: SimState, world: CollisionWorld, dt: number, holding: boolean,
  onDual?: () => void,
) {
  // one step's worth of presentation events, drained by the scene
  s.effects.length = 0;
  // Once the ending has triggered the players are locked — `lockPlayer`
  // stops their update — but the level's triggers carry on.
  if (s.ended) {
    if (s.triggers) {
      updateTriggers(s.triggers.rt, s.triggers.list, s.player.x, dt, s.player.y);
    }
    return;
  }
  s.steps++;
  // button edges reach the Touch triggers (1595), once for each player
  const trt = s.triggers?.rt;
  if (trt && holding !== trt.touchHeld) {
    trt.touchHeld = holding;
    // `handleButton` (win 0x233a30): jump push 69 / release 70, per player
    gameEvent(trt, holding ? 69 : 70, 0, 1);
    if (s.dual) gameEvent(trt, holding ? 69 : 70, 0, 2);
    if (trt.touchActions.length) {
      playerButton(trt, holding, true);
      if (s.dual) playerButton(trt, holding, false);
    }
  }
  // a Player Control trigger let go of the button: held input does not count
  // again until it has really been released
  // (per player: its P1 / P2 flags choose whose button it lets go of)
  const cut = trt?.jumpCut;
  if (cut && (cut[0] || cut[1])) {
    if (!holding) cut[0] = cut[1] = false;
    else {
      if (cut[0]) s.player.queuedHold = s.player.justHeld = false;
      if (cut[1] && s.dual) s.dual.player.queuedHold = s.dual.player.justHeld = false;
    }
  }
  const held = (i: 0 | 1) => holding && !cut?.[i];
  const hadDual = s.dual;
  s.player.inDual = !!s.dual;
  if (s.dual) s.dual.player.inDual = true;
  if (s.dual) {
    const edge = s.player.dualGroundless ? undefined
      : isFlyingMode(s.player.mode) || isFlyingMode(s.dual.player.mode) ? 150 : 135;
    s.player.dualEdge = edge;
    s.dual.player.dualEdge = edge;
  }
  // both players move before either one's collisions: a speed portal player 1
  // meets this step must not speed up player 2's move of the same step
  const speedAtStart = s.run.speed;
  // controls switched off by an Options trigger (2899) read as released
  const off = s.triggers?.rt.controlsOff;
  stepOne(s, world, dt, held(0) && !off?.[0], onDual, false);
  const dual = s.dual;
  if (dual && dual !== hadDual && !s.dead && s.player.onGround && s.player.yVel === 0 && s.player.mode === "cube" && dual.player.mode === "cube") {
    dual.player.y = s.player.y;
    dual.player.yVel = 0;
  }
  // A partner the portal spawned during this step already stands where
  // player 1 ended it — it is not stepped again: Deadlocked f17088, native p2
  // is at p1's own (x, y) on its first frame, not one step ahead.
  if (dual && dual === hadDual && !s.dead) {
    // the partner takes the same input, and the run state (speed, camera
    // centre) is the level's, not the player's — keep them in step
    dual.run = s.run;
    // Hexagon Force f12691 (native capture 2026-09-29): player 1 takes speed
    // portal 202 and the real player 2 still moves at the old speed that step
    // — both keep the same x (the port's partner ran 0.314 ahead ever after).
    const speedAfterP1 = s.run.speed;
    s.run.speed = speedAtStart;
    stepOne(dual, world, dt, held(1) && !off?.[1], undefined, true, s);
    if (s.run.speed === speedAtStart) s.run.speed = speedAfterP1;
    // either player dying ends the attempt
    if (dual.dead) {
      s.dead = true;
      s.deathCause = dual.deathCause && { ...dual.deathCause, reason: `P2 ${dual.deathCause.reason}` };
    }
  }
  // `PlayLayer::checkForEnd` (m1 0xa84a0): player 1 reaching the portal's
  // spawn x, 300 short of `m_levelLength`, starts the ending — unless dead
  // (`EndPortalObject::triggerObject` +20..36 checks `m_isDead`).
  // A 2.2 End trigger (3600) ends the level on the step the player passes it
  // — after the move, as the real run locks at x 21853.89 (Dash f21714).
  // The End trigger (3600) ends the level only by being activated — passed,
  // touched or spawned like any other trigger (`EndTriggerGameObject::triggerObject`
  // win 0x4bccd0 -> `PlayLayer::activatePlatformerEndTrigger` 0x3ac2d0). The
  // game checks which triggers were passed after the player has moved
  // (`checkSpawnObjects`, win 0x23861f, after `PlayerObject::update`), so an
  // x-activated one ends the level on this step: Dash locks at f21714. One
  // that is touch- or spawn-triggered, or whose group is off, does nothing
  // when merely walked past.
  const endHit = !!s.triggers?.rt.endHit;
  const endTrig = !s.triggers ? undefined
    : endHit ? (s.triggers.rt.endBy !== undefined ? s.triggers.list[s.triggers.rt.endBy] : undefined)
    // the game's own test of a position trigger: the player's reverse state
    // is no part of it (`checkSpawnObjects` win 0x21aa47-0x21aac6)
    : endTriggerReached(s.triggers.rt, s.triggers.list, s.player.x, s.player.y, s.player.sideways);
  const endPassed = endHit || !!endTrig;
  const endX = endTriggerX(s.levelLength, s.triggers?.rt.zoom);
  if (!s.dead && (s.player.x >= endX || endPassed)) {
    s.ended = true;
    if (endPassed && s.player.x < endX) {
      s.endByTrigger = true;
      if (endTrig && s.triggers) s.endAt = endTriggerInfo(s.triggers.rt, endTrig);
    }
    note(s, "level end");
  }
}
