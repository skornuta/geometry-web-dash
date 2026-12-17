// Loads a level into everything needed to draw it: the flattened sprite list,
// the background/ground textures, and the resolved channel colours.
// Shared by the static viewer (levelView) and gameplay (playLevel).
import "../gd/objectsExtra.ts";
import { Renderer, type BlendMode } from "../engine/renderer.ts";
import { loadAtlas, loadImage, imgW, imgH, createTexture, type SpriteFrame } from "../engine/atlas.ts";
import * as save from "../gd/save.ts";
import {
  decodeLevelString, type Level, type LevelObject, type ColorChannel,
} from "../gd/level.ts";
import {
  OBJECT_DEFS, EDITOR_ONLY_IDS, INVISIBLE_GAMEPLAY_BLOCKS, type ChildDef, type ColorSlot, type SheetName,
} from "../gd/objects.ts";
import { SHEET_FILES, HD } from "../gd/sheets.ts";
import { P, propInt, propFloat, propBool, propText } from "../gd/props.ts";
import { LoadedFont } from "../engine/bmfont.ts";
import { parseHSV, transformColor, isNoHSV, type HSV } from "../gd/color.ts";
import {
  CUSTOM_GLOW_HSV, INVISIBLE_IDS, TINTED_GLOW_IDS, GLOW_OFF_KEYS, glowFrameFor,
} from "../gd/glow.ts";
import { invisibleFade } from "../gd/invisible.ts";
import { AUDIO_SCALE, KEY_NO_AUDIO_SCALE, audioScaleFactor } from "../gd/audioPulse.ts";
import { CCEmitter, additiveQuad, particleConfigFromPlist, type ParticleConfig } from "../engine/ccparticles.ts";
import { parsePlist } from "../engine/plist.ts";
import { PLIST_PARTICLE_OBJECTS, plistParticleColors, scaledDefaults, type PlistParticleObject } from "../gd/particleObjects.ts";
import { portalBackId } from "../gd/portalBacks.ts";
import { rodBallFor, rodBallFrame, rodAsDrawn } from "../gd/rodBalls.ts";
import { pitFrames } from "../gd/pits.ts";
import { BEASTS } from "../gd/beasts.ts";
import {
  advanceBeast, beastPart, freshBeastState, playBeast, restPart, type BeastState,
} from "../gd/beastAnim.ts";
import {
  CUSTOM_PARTICLE_ID, KEY_ANIMATE_ON_TRIGGER, KEY_PARTICLE_DATA, KEY_QUICK_START, KEY_UNIFORM_OBJECT_COLOR, KEY_USE_OBJECT_COLOR,
  customParticleConfig, type ParticleStruct,
} from "../gd/customParticles.ts";
import { DEFAULT_CAMERA_Y_CENTER, GD_Y_OFFSET } from "../gd/camera.ts";
import { CHILD_OFFSETS, MAIN_SPRITE_FIX } from "../gd/nativeGeometry.ts";
import {
  activeEnterEffects, customEnter, type EnterTint, edgeFade, enterTransform, enterTriggers, NO_ENTER_CODE, CUSTOM_ENTER_CODE, EDGE_FADE_WHEN_BLENDING_IDS, skipsEdgeFade,
  type EnterTrigger,
} from "../gd/enterEffect.ts";
import {
  buildTriggers, groupState, orbitGroupsInto, ORBIT, isTrigger, counterText, parseGroups, positionedGroups, type TriggerRuntime,
  resolveColor as channelColor, applyGroupPulses, soleColourIsDetail, groupAnchor, areaValue, areaEased, areaRandom, areaCentre, turnsWithGroup, scalePoint, scaleSize } from "../gd/triggers.ts";
import { gradientCorners } from "../gd/gradient.ts";
import { HIDES_OWN_SPRITE, VERTEX_MODS, type VertexMod } from "../gd/vertexMods.ts";
import {
  animationFor, frameIndexAt, rotationFor, type AnimTiming,
  activeOnlyStart, freshActiveOnly, type ActiveOnlyState,
} from "../gd/objectAnim.ts";
import { coinPickupPose, type CoinPickup } from "../gd/coinPickup.ts";
import { ASSET } from "../assetBase.ts";

/** hd art is 2x the world unit scale (1 block = 30 world units = 60 hd px) */
export { HD };
/** visible world height, matching the game's 320-unit design height */
export const VIEW_H = 320;
/**
 * The background's on-screen speed as a fraction of the camera's, on both
 * axes. **Read out of the shipping binary** (GD 2.2081 arm64): level setup calls
 * `GJBaseGameLayer::updateBGArtSpeed(0.1f, 0.1f)` (m1 `0xc37d8`), which stores
 * the pair at `+0x314`; `updateCameraBGArt` (m1 `0x12a788`) then shifts the
 * background by `cameraDelta * mod * zoom`. A BG Speed trigger is the only other
 * writer. (The main menu's `m_realBackgroundPosition * -0.1` is the same 0.1.)
 */
const BG_PARALLAX = 0.1;
const DEG = Math.PI / 180;

/**
 * An object's **rotation X and Y** (keys 131 and 132, 2.2's warp tool), as
 * cocos2d-x 2.2's `CCNode::nodeToParentTransform` composes them: the x axis
 * is turned by rotation **Y** and the y axis by rotation **X**
 * (`(cy·sX, sy·sX, −sx·sY, cx·sY)` with `cx = cos(−rotX)`, `cy = cos(−rotY)`).
 * Equal angles are an ordinary rotation (key 6). Returns the two axis angles
 * CCW in radians, or null when the object is not skewed.
 */
function axesOf(props: Map<number, string>): { ax: number; ay: number } | null {
  if (!props.has(131) && !props.has(132)) return null;
  const r = propFloat(props, P.ROTATION, 0);
  const rx = propFloat(props, 131, r), ry = propFloat(props, 132, r);
  if (rx === ry) return null;
  return { ax: -ry * DEG, ay: -rx * DEG };
}

/** the plain rotation an object draws at: key 6, or 131/132 when they agree */
function plainRotation(props: Map<number, string>): number {
  if (props.has(131) && props.has(132) && propFloat(props, 131, 0) === propFloat(props, 132, 0)) {
    return propFloat(props, 131, 0);
  }
  return propFloat(props, P.ROTATION, 0);
}

/**
 * The slope pits (366 at 45°, 367 at 30°): the game lays out a strip plus a
 * child copy of the same strip rotated onto the ramp, centred in the object's
 * box (data/native-geometry.jsonl), and the screen shows only the strip along
 * the ramp — Geometrical Dominator 25% natively has a smooth scalloped edge.
 * Drawing the unrotated main strip as well stuck black rectangles out of every
 * such slope. TO CONFIRM against an on-screen `sprites` dump in the next
 * native session (main hidden, or rotated onto the child — the same pixels).
 */
// 363 and 364 are the same pair in the pit_01 art (Cataclysm's wave): one
// object type, the same `customSetup` ramp offset (`OFFSET4_IDS`), and drawn
// twice they show a second row of spikes standing off the slope
const RAMP_STRIP_ONLY: ReadonlySet<number> = new Set([363, 364, 366, 367]);

/** key 19 (legacy colour) → channel, as native dumps show it */
/** the x index's bucket width, world units */
const X_BUCKET = 256;
/** how far past the view an indexed sprite is still considered (enter effects slide 100) */
const X_MARGIN = 150;

const LEGACY_OBJECT_COLOR: Record<number, number> = { 1: 1005, 2: 1006, 5: 1007 };

/**
 * World position of the first background tile at or before the view's
 * bottom-left corner, for tiles `t` units square.
 *
 * The background is drawn through the world camera, so to *appear* to move at
 * BG_PARALLAX of the camera's speed its tiling has to follow the camera by the
 * rest. (It used to be anchored at `-camX * 0.2` — moving the other way — which
 * scrolled it at 1.2x the level, faster than the blocks, and left it fixed in
 * the world vertically.) The y anchor is the default camera centre, so the
 * tiling there is exactly what it always was.
 */
export function bgTileStart(
  camX: number, camY: number, left: number, bottom: number, t: number,
  shift?: { x: number; y: number },
): { x0: number; y0: number } {
  const originX = shift ? camX - shift.x : camX * (1 - BG_PARALLAX);
  const originY = shift ? camY - DEFAULT_CAMERA_Y_CENTER - shift.y : (camY - DEFAULT_CAMERA_Y_CENTER) * (1 - BG_PARALLAX);
  return {
    x0: left - (((left - originX) % t) + t) % t,
    y0: bottom - (((bottom - originY) % t) + t) % t,
  };
}

/**
 * The far end of a teleport pair — the orange portal (749's art). The pair
 * is blue → orange: `PlayLayer::addObject` gives 747 the back `portal_15` and
 * 749 `portal_16`, the sheet's blue and orange teleports, and a 2.2
 * playthrough (YouTube g3_XUbK-PP0, Deadlocked 58%) shows a blue entrance
 * with orange exits. The port had OpenGD's yellow 18 / green 19.
 */
const TELEPORT_EXIT_FRAME = "portal_16_front_001.png";

/**
 * The text object. Both id->texture sources give it only an editor icon
 * (OpenGD's LongData.cpp: `edit_eStartPosBtn_001`), because its art is not a
 * sprite at all — it draws the base64 string in key 31 with the level font.
 * Levels 19-22 carry 35 of them ("Go!", "Hold", ...), and before this they were
 * the last ids the audit reported as missing art.
 */
const TEXT_OBJECT_ID = 914;

/**
 * The item-counter label (`LabelGameObject`, m1 `0x178db4`). It prints the live
 * value of the item named by key 80, so unlike a text object it cannot be baked
 * into `items` — the digits are laid out every frame in `drawCounters`.
 * Fingerdash has the only one in the 22 levels; its nine instant-count triggers
 * pulse and move it as the small coins are picked up.
 */
const COUNTER_OBJECT_ID = 1615;

/**
 * World units per bigFont pixel at the object's scale 1.
 *
 * Not sourced from the binary. Picked so a capital letter stands one 30-unit
 * block tall, which is what the in-game text measures against the blocks it sits
 * beside in Clubstep and Deadlocked. Adjust here if it ever reads too large.
 */
const TEXT_SCALE = HD;

type Sheet = Awaited<ReturnType<typeof loadAtlas>>;

interface Tex {
  tex: WebGLTexture;
  texW: number;
  texH: number;
  frame: SpriteFrame;
}

/** one sprite, fully resolved to world space at load time */
interface DrawItem {
  tex: WebGLTexture;
  texW: number;
  texH: number;
  frame: SpriteFrame;
  x: number; y: number; w: number; h: number;
  rot: number;
  /**
   * A skewed object's sprite axes at build time (unit-scale columns, x axis
   * then y axis, CCW world frame); `rot` is then the rotation they were
   * built at, and anything the frame adds to it (groups, spin) turns them.
   */
  mat?: [number, number, number, number];
  /** the sprite's vertex modifiers, top-left and top-right (`gd/vertexMods.ts`) */
  vmod?: readonly [number, number];
  r: number; g: number; b: number; a: number;
  blend: BlendMode;
  flipX: boolean; flipY: boolean;
  cull: number;
  /** the object's enter channel (key 343), read once */
  enterCh?: number;
  /** colour channel that produced r/g/b (M5 re-resolves it per frame), or -1 */
  ch: number;
  /** drawn from the object's detail slot; a pulse's main-only/detail-only reads it */
  detail: boolean;
  /**
   * The object's own HSV shift for this sprite's slot (keys 41/43 main, 42/44
   * detail), laid over the live channel colour every frame, as
   * `GameObject::updateMainColor` / `updateSecondaryColor` pass the channel
   * colour through `GameToolbox::transformColor` when `m_usesHSV` is set.
   * `hsvKey` is its raw string, the cache key.
   */
  hsv?: HSV;
  hsvKey?: string;
  /** the object's own sprite, as opposed to a child or its glow (tooling reads it) */
  main?: boolean;
  /**
   * The sprite that decides which of its z layer's two batches this one draws
   * in: the **object's own main sprite**, set by `assignPassChannels`. Native
   * sorts whole objects into the per-layer blending and normal
   * `CCSpriteBatchNode`s, and every object in the Dash x=9500 `objects` dump
   * reports the default `ONE, ONE_MINUS_SRC_ALPHA` sprite blend — the additive
   * state lives on the batch, so a child cannot pick a different one from its
   * parent. Undefined means "this sprite's own colour decides".
   */
  passOwner?: DrawItem;
  /** group ids for trigger move/alpha/toggle; empty for almost everything */
  groups: number[];
  /**
   * Index into `level.objects`, matching `Collider.index`. Lets the scene hide
   * a breakable block the player has smashed — collision drops it from
   * `SimState.destroyed`, and without this it would carry on being drawn.
   */
  obj: number;
  /**
   * The "already collected" art for a secret coin — the game swaps a coin you
   * have picked up before for a white outline on every later attempt. Only set
   * for coin sprites that have a `_b_` counterpart in the atlas.
   */
  outline?: SpriteFrame;
  /** Saved outline spins on the same clock, with its own trim geometry. */
  outlineFrames?: SpriteFrame[];
  /**
   * An object's glow (`gd/glow.ts`): `white`, or `bg` for the few ids whose
   * glow `PlayLayer::updateVisibility` tints from the background channel. Pulses leave glows alone —
   * they recolour the object's channel sprites, and a glow is not one.
   */
  glow?: "white" | "bg";
  /**
   * Continuous rotation (`gd/objectAnim.ts`): signed degrees per second, CW
   * positive like the game's own `m_rotationDelta`. Zero for everything that
   * does not spin, which is all but 2,438 of the 175,138 objects.
   */
  spin: number;
  /** the object's centre — children orbit it, they do not spin in place */
  spinCX: number; spinCY: number;
  /** frame animation: the resolved 1-based frame list, shared per art name */
  animFrames?: SpriteFrame[];
  /** this object's own timing into `animFrames` */
  animT?: AnimTiming;
  /**
   * Animated sprites only. The frames of one animation differ in trimmed size
   * and offset (the secret coin's 80x80 narrows to 20x80 edge-on), so w/h and
   * the frame offset cannot stay baked. These are the position *before* the
   * frame offset and the world units per atlas pixel, so the draw loop can lay
   * the current frame out the way `emit` laid out the first one.
   */
  animBaseX?: number; animBaseY?: number; animKX?: number; animKY?: number;
  /** an animated monster's part, glow or extra: re-posed every frame (`beastPose`) */
  beast?: {
    anim: import("../gd/beasts.ts").BeastAnim; objId: number; tag: number;
    kind: "part" | "glow" | "extra";
    /** a glow's own frame (a swapping glow follows the part's texture instead) */
    glow?: { frame: string; swaps: boolean; sx: number; sy: number };
    objX: number; objY: number; rot: number; scale: number; fx: number; fy: number;
  };
  /**
   * Key **123** (`m_animateOnTrigger`): the object holds its first frame until
   * an animate trigger (1585) fires for one of its groups, and then runs from
   * that instant. 15 objects in Deadlocked, none anywhere else.
   */
  animWait?: boolean;
  /** key 214 with it: Animate triggers only count while the object is on screen (`activeOnlyStart`) */
  animActive?: ActiveOnlyState;
  /**
   * One of the four invisible objects (144, 145, 205, 459). Their opacity and
   * colour are recomputed every frame from where they are on screen — see
   * `gd/invisible.ts`. The value is the object's half-width, which the
   * original's edge fade subtracts.
   */
  invisibleHW?: number;
}

/** one item-counter label (1615); its digits are laid out at draw time */
interface CounterLabel {
  /** key 80 — which item's count to print */
  item: number;
  /** key 466: print timer `item`'s time instead */
  timer: boolean;
  /** key 389: a timer shows whole seconds only */
  secondsOnly: boolean;
  /** key 390: a negative value names a special value instead of the item */
  special: number;
  /** key 391: 1 left edge, 2 right edge on the object, else centred */
  align: number;
  /** key 488: extra font pixels before and after every glyph */
  kern: number;
  x: number; y: number;
  /** world units per font pixel */
  scale: number;
  rot: number;
  col: Rgba;
  groups: number[];
  obj: number;
}

/** trigger-moved sprites sharing one set of moving groups, by x */
interface MovingCluster {
  groups: number[];
  /** its sprites' shared group list (`gsets`) */
  gset: number;
  items: Int32Array;
  /** each sprite's x (its orbit centre if it spins), ascending */
  xs: Float64Array;
  /** the widest any of them reaches from that x */
  reach: number;
  /** each one's own reach */
  reaches: Float64Array;
  /** each sprite's y (its orbit centre's if it spins) */
  ys: Float64Array;
  /** how far each can be from the object it belongs to: what a scale about the object's own spot multiplies */
  own: Float64Array;
  /** 1 for each sprite that beats with the music (made when first asked for) */
  pulse?: Uint8Array;
}

interface Rgba {
  r: number; g: number; b: number; a: number; blend: BlendMode; ch: number;
  /** came from the object's *detail* slot — a pulse's key 65/66 select on this */
  detail?: boolean;
}

const WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1, blend: "normal", ch: -1 };
/** `createGlow`'s sprite: white, opacity 255, in an additive batch */
const GLOW_WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1, blend: "additive", ch: -1 };

function toRgba(c: ColorChannel, ch: number): Rgba {
  return {
    r: c.r / 255, g: c.g / 255, b: c.b / 255,
    a: c.opacity, blend: c.blending ? "additive" : "normal", ch,
  };
}

async function loadLooseTexture(renderer: Renderer, url: string): Promise<Tex> {
  const img = await loadImage(url);
  return {
    tex: createTexture(renderer.ctx, img),
    texW: imgW(img), texH: imgH(img),
    frame: {
      x: 0, y: 0, w: imgW(img), h: imgH(img), rotated: false,
      offsetX: 0, offsetY: 0, sourceW: imgW(img), sourceH: imgH(img),
    },
  };
}

/** numeric header value, e.g. kA13 song offset in seconds */
export function headerFloat(level: Level, key: string, def = 0): number {
  const kv = level.rawHeader.split(",");
  const i = kv.indexOf(key);
  if (i < 0 || i + 1 >= kv.length) return def;
  const n = parseFloat(kv[i + 1]);
  return Number.isFinite(n) ? n : def;
}

type GroupSetState = {
  groups: number[]; stamp: number; hidden: boolean;
  dx: number; dy: number; alpha: number; rot: number; spin: number;
  gsx: number; gsy: number; scx: number; scy: number; scaleOwn: boolean; sAng: number; sMove: boolean;
  /** one of its groups is turned, spinning or scaled */
  whole: boolean;
  /** how many of its groups are turned, and the centre the last of them turns about */
  turning: number; rcx: number; rcy: number;
  states?: ReturnType<typeof groupState>[]; statesFor?: unknown; statesGen?: number;
};

export class LevelScene {
  level!: Level;
  /**
   * Tooling only: when set, `drawObjects` appends every sprite it draws (with
   * its final colour and opacity), for diffing against the game's own
   * `objects` dump (`scripts/port-at.mjs`).
   */
  /** Tooling only: off, turned and scaled clusters go to the draw loop whole, as they did before they were tested here */
  cullTurned = true;
  /**
   * Objects whose drawn pose the caller wants each frame: their particles sit
   * on the object, at its scale, and stop with its opacity (`claimParticle`
   * win 0x198db0, `updateParticleOpacity` win 0x198ab0). `fxFrame` is the
   * caller's frame count; a pose with an older stamp was not drawn.
   */
  fxWatch: Set<number> | null = null;
  readonly fxPose = new Map<number, { x: number; y: number; a: number; kx: number; ky: number; stamp: number; main: boolean }>();
  fxFrame = 0;
  captureDraws?: {
    obj: number; id: number; main: boolean; detail: boolean; glow: string;
    x: number; y: number; w: number; h: number;
    /** radians CCW, and the texture flips; `w`/`h` carry a mirror as their sign */
    rot: number; flipX: boolean; flipY: boolean;
    /** drawn through two axes (keys 131/132), so `rot` alone is not its angle */
    skew: boolean;
    r: number; g: number; b: number; a: number; blend: string; ch: number;
  }[];
  /** set while the object's own sprite is being emitted (see DrawItem.main) */
  private curMain = false;
  /** the level's enter-effect triggers, in x order (built on first draw) */
  private enterTrigs?: EnterTrigger[];
  private customEnters?: boolean;
  maxX = 0;
  items: DrawItem[] = [];
  /** where each z-layer run of `items` starts (glows first), for gradients */
  private layerStarts: { z: number; index: number }[] = [];
  /**
   * Per z-layer run, where its sprites are: sprites no trigger can move
   * (`positionedGroups`) are bucketed by x (`X_BUCKET` units, over their whole cull reach — a spinning
   * one over its orbit), the rest (any group) are checked every frame. Dash
   * walked every one of its sprites each frame — 11 ms of a 120 fps frame's
   * 8.3 ms (USER-07).
   */
  private xIndex: { buckets: Map<number, number[]>; dynamic: number[]; clusters: MovingCluster[] }[] | null = null;
  private seenStamp: Int32Array | null = null;
  /** each sprite's group-list number (0: no groups), and the lists' summed states */
  private gsetOf: Int32Array | null = null;
  private readonly quadCol: [number, number, number, number] = [1, 1, 1, 1];
  private gsets: GroupSetState[] = [];
  private gsetStamp = 0;
  /** each list's summed state as the cluster pass reads it: the pass it is from, its x shift, hidden (1) and whole (2) */
  private gsStamp = new Int32Array(0);
  private gsFlags = new Uint8Array(0);
  private gsDx = new Float64Array(0);
  private clusterPack = new WeakMap<MovingCluster[], { gset: Int32Array; first: Float64Array; last: Float64Array; reach: Float64Array }>();
  /**
   * The summed state of one list of groups, worked out once a draw pass —
   * the same sums, in the same order, the draw loop made per sprite. A level
   * like B has thousands of sprites on screen under a few hundred lists.
   */
  private groupSet(rt: TriggerRuntime, id: number): GroupSetState {
    const s = this.gsets[id];
    if (s.stamp === this.gsetStamp) return s;
    s.stamp = this.gsetStamp;
    let dx = 0, dy = 0, alpha = 1, rot = 0, spin = 0;
    let gsx = 1, gsy = 1, scx = 0, scy = 0, scaleOwn = true, sAng = 0, sMove = false, hidden = false, whole = false;
    let turning = 0, rcx = 0, rcy = 0;
    // (its groups' states, looked up once and kept while the runtime's table is the same one)
    let st = s.states;
    if (!st || s.statesFor !== rt.groups || s.statesGen !== (rt.groupsGen ?? 0)) {
      st = s.states = s.groups.map((g) => groupState(rt, g));
      s.statesFor = rt.groups; s.statesGen = rt.groupsGen ?? 0;
    }
    for (let i = 0; i < st.length; i++) {
      const gs = st[i];
      if (gs.rot || gs.spin || gs.sx !== 1 || gs.sy !== 1) whole = true;
      dx += gs.dx; dy += gs.dy; alpha *= gs.alpha;
      rot += gs.rot;
      if (gs.rot) { turning++; rcx = gs.cx; rcy = gs.cy; }
      spin += gs.spin;
      if (gs.sx !== 1 || gs.sy !== 1) {
        gsx *= gs.sx; gsy *= gs.sy;
        if (!gs.scaleOwn) { scx = gs.scx; scy = gs.scy; scaleOwn = false; sAng = gs.sAng ?? 0; }
        sMove = !!gs.sMove;
      }
      if (!gs.enabled) hidden = true;
    }
    s.turning = turning; s.rcx = rcx; s.rcy = rcy;
    s.dx = dx; s.dy = dy; s.alpha = alpha; s.rot = rot; s.spin = spin;
    s.gsx = gsx; s.gsy = gsy; s.scx = scx; s.scy = scy; s.scaleOwn = scaleOwn; s.sAng = sAng; s.sMove = sMove;
    s.hidden = hidden || alpha <= 0.001;
    s.whole = whole;
    return s;
  }
  private stampNo = 0;
  /** level objects by group id, for gradient edge objects (built lazily) */
  private groupObjects: Map<number, number[]> | null = null;
  /** a white texel for untextured quads (gradients) */
  private whiteTex: WebGLTexture | null = null;
  /** source object index for whatever is being emitted right now */
  private curObj = -1;
  /** Objects removed this attempt (breakable blocks and collected coins). */
  destroyed?: Set<number>;
  /** removed objects still playing their pickup: lifted, scaled and faded on the way out */
  pickupFx?: Map<number, { dy: number; scale: number; alpha: number }>;
  /** mod menu Show Layout: when set, only these objects (the ones that collide or act) are drawn */
  layoutOnly?: Set<number> | null;
  /**
   * Object indices of secret coins already collected **in a previous session**
   * (from the save). Those draw as white outlines, as the game does. Coins
   * picked up during the current attempt disappear via `destroyed`; their
   * separate pickup sprite retains the gold/outline choice from this set.
   */
  collectedCoins?: Set<number>;
  skipped = 0;
  /**
   * Of `skipped`, the objects that are *supposed* to be invisible: triggers and
   * editor-only ids, which the real game does not draw either. Counting these
   * as "unplaced" made the M8 audit read 9.75% missing when nearly all of it is
   * working as intended — see `skippedArt` for the number that matters.
   */
  skippedInvisible = 0;
  /**
   * Of `skipped`, the objects that should have been drawn and were not: a real
   * hole in the object table. This is the audit's actionable figure.
   */
  skippedArt = 0;
  unknownIds = new Set<number>();
  /** item-counter labels (1615), drawn live rather than baked — see `drawCounters` */
  private counters: CounterLabel[] = [];
  private sheets = new Map<SheetName, Sheet>();
  /** the level font, loaded only when the level contains a text object */
  private font: LoadedFont | null = null;
  private bgTex!: Tex;
  /** every background this level can switch to (Change BG, 3029), loaded up front */
  private bgTexes = new Map<number, Tex>();
  /** the grounds and middle grounds Change Ground / Change MG (3030 / 3031) swap in */
  private groundTexes = new Map<number, [Tex, Tex | null]>();
  private mgTexes = new Map<number, [Tex, Tex | null]>();
  /** player 1's y, for effects centred on the player (area tint's special target −1) */
  playerY = 0;
  /** the middle ground's two layers (`fg_NN_001`, `fg_NN_2_001`), when the level has one (kA25) */
  private mgTex: [Tex, Tex | null] | null = null;
  private groundTex!: Tex;
  /** the ground's second layer (`groundSquare_NN_2_001`, channel 1009), for the grounds that have one */
  private ground2Tex: Tex | null = null;
  private bg: Rgba = WHITE;
  private ground: Rgba = WHITE;
  private lineCol: Rgba = WHITE;
  private lineSheet: Sheet | undefined;
  private lineFrame: SpriteFrame | null = null;
  private renderer!: Renderer;
  /** M5: when set, channel colours and group transforms come from here */
  private rt?: TriggerRuntime;

  /** point the scene at the live trigger state (gameplay); omit for the viewer */
  setTriggerRuntime(rt: TriggerRuntime | undefined) {
    this.rt = rt;
  }

  /**
   * Current colour of a channel: the trigger runtime's value if triggers are
   * running, else the level header's. Returns null when the channel is unset so
   * callers keep their baked fallback.
   */
  private liveRgba(ch: number, fallback: Rgba): Rgba {
    if (ch < 0) return fallback;
    // 1007 (LBG) is always derived, whether or not a trigger ever touched it
    // (1007 is derived and 1005/1006 are the player's colours — always live)
    if (!this.rt || (!this.rt.colors.has(ch) && ch !== 1007 && ch !== 1005 && ch !== 1006)) return fallback;
    // resolveColor, not a raw lookup: a channel may copy another one, and the
    // source is still being animated by its own triggers
    // One resolve per channel per frame: a frame draws thousands of sprites
    // from a few dozen channels, and each resolve walks copy sources and
    // pulses. The cache is dropped whenever the runtime or its clock changes
    // (every sim step) and at the top of each frame (`drawBackground`).
    // Callers treat the result as read-only (they spread before changing it).
    if (this.rgbaCacheRt !== this.rt || this.rgbaCacheTime !== this.rt.time) {
      this.rgbaCache.clear();
      this.hsvFrame = new WeakMap();
      this.rgbaCacheRt = this.rt;
      this.rgbaCacheTime = this.rt.time;
    }
    const hit = this.rgbaCache.get(ch);
    if (hit) return hit;
    const c = channelColor(this.rt, ch);
    const out: Rgba = {
      r: c.r / 255, g: c.g / 255, b: c.b / 255, a: c.opacity,
      blend: c.blending ? "additive" : "normal", ch,
    };
    this.rgbaCache.set(ch, out);
    return out;
  }
  private rgbaCache = new Map<number, Rgba>();

  /**
   * The HSV shift the current object applies to a sprite coloured `col`: the
   * main slot's (41/43), or the detail slot's (42/44) for a detail sprite of
   * a two-colour object. A one-colour object keeps its colour in key 21
   * whatever its type, and its HSV in 43 with it. The fixed black parts of an
   * object's art are not a colour slot and take none.
   */
  private objectHsv(col: Rgba): { hsv: HSV; key: string } | undefined {
    if (col.ch < 0 || this.curObj < 0) return undefined;
    const o = this.level.objects[this.curObj];
    if (!o) return undefined;
    const two = (OBJECT_DEFS.get(o.id)?.secondaryCh ?? -1) >= 0;
    const detail = col.detail === true && two;
    if (col.ch === 1010 && propInt(o.props, detail ? P.SECONDARY_COLOR : P.MAIN_COLOR, 0) !== 1010) return undefined;
    if (!propBool(o.props, detail ? P.SECONDARY_HSV_ENABLED : P.MAIN_HSV_ENABLED)) return undefined;
    const key = o.props.get(detail ? P.SECONDARY_HSV : P.MAIN_HSV);
    if (!key) return undefined;
    const hsv = parseHSV(key);
    return isNoHSV(hsv) ? undefined : { hsv, key };
  }

  /** `col` through an object's HSV; cached per channel and shift until the colours change */
  private hsvShift(col: Rgba, hsv: HSV, key: string): Rgba {
    // a frame's sprites share a few colour objects (`liveRgba` hands out one
    // per channel), so look the shift up by that object first: building the
    // string key for every sprite was the loop's main source of garbage
    let byKey = this.hsvFrame.get(col);
    if (!byKey) this.hsvFrame.set(col, byKey = new Map());
    const quick = byKey.get(key);
    if (quick) return quick;
    const ck = `${col.ch}|${col.r}|${col.g}|${col.b}|${key}`;
    let out = this.hsvCache.get(ck);
    if (!out) {
      const t = transformColor({ r: col.r * 255, g: col.g * 255, b: col.b * 255 }, hsv);
      out = { ...col, r: t.r / 255, g: t.g / 255, b: t.b / 255 };
      if (this.hsvCache.size > 20000) this.hsvCache.clear();
      this.hsvCache.set(ck, out);
    }
    byKey.set(key, out);
    return out;
  }
  private hsvCache = new Map<string, Rgba>();
  private hsvFrame = new WeakMap<Rgba, Map<string, Rgba>>();
  private rgbaCacheRt: TriggerRuntime | null = null;
  private rgbaCacheTime = NaN;

  /** whether an object's main sprite draws in the blending layer (`[0x458]`) */
  private mainBlending(o: LevelObject): boolean {
    if (!EDGE_FADE_WHEN_BLENDING_IDS.has(o.id)) return false;
    const ch = propInt(o.props, P.MAIN_COLOR, OBJECT_DEFS.get(o.id)?.primaryCh ?? 1004);
    const c = this.liveRgba(ch, this.channelRgba(ch) ?? WHITE);
    return c.blend === "additive";
  }

  private channelRgba(ch: number): Rgba | null {
    if (ch < 0) return null;
    const c = this.level.colors.get(ch);
    return c ? toRgba(c, ch) : null;
  }

  /**
   * A sprite's colour **bound to its channel**, even when the header never
   * sets that channel. `GJEffectManager::activeColorForIndex` (m1 0x278138)
   * answers 1010 with black and every other channel from the live colour
   * table, whose entries start white — so a channel a level only sets by
   * trigger, or never sets at all, is white until something colours it. The
   * object table's baked tints (OpenGD's cyan/yellow editor colours) are never
   * what the game shows for a channel-coloured sprite: they were the cyan gear
   * rings and portal arrows of Electroman, Electrodynamix and Hexagon Force.
   * Channel 0 means "the object's default" and resolves to nothing here.
   */
  private boundChannel(ch: number): Rgba | null {
    if (ch <= 0) return null;
    if (ch === 1010) return this.channelRgba(ch) ?? { r: 0, g: 0, b: 0, a: 1, blend: "normal", ch };
    return this.channelRgba(ch) ?? { ...WHITE, ch };
  }

  /**
   * `base` uses property 21, `detail` property 22, each falling back to the
   * object's default channel; `black` is the level's black channel (or literal
   * black); `none` leaves the art untinted. `baked` is the editor-default tint
   * from the object table, used when no channel resolves.
   */
  private resolveColor(
    props: Map<number, string>, slot: ColorSlot,
    primaryCh: number, secondaryCh: number, baked?: { r: number; g: number; b: number },
    /**
     * Multiplies the result's alpha — the object definition's own intrinsic
     * opacity (`ObjectDef.opacity`, e.g. id 668, BUG-12), not an editor key.
     */
    opacity = 1,
  ): Rgba {
    // The pre-2.0 colour key 19 picks a channel for objects that set neither
    // 21 nor 22: on the detail colour when the object has one, else the main.
    // Native dumps (ToE 2, Geometrical Dominator…): 1 → P1 1005, 2 → P2 1006,
    // 5 → LBG 1007 (the only values the captures show).
    const legacy = LEGACY_OBJECT_COLOR[propInt(props, 19, 0)];
    if (legacy !== undefined && !props.has(P.MAIN_COLOR) && !props.has(P.SECONDARY_COLOR)) {
      if (secondaryCh >= 0) secondaryCh = legacy; else primaryCh = legacy;
    }
    const fallback: Rgba = baked
      ? { r: baked.r / 255, g: baked.g / 255, b: baked.b / 255, a: 1, blend: "normal" as BlendMode, ch: -1 }
      : WHITE;
    const withOpacity = (c: Rgba): Rgba => opacity === 1 ? c : { ...c, a: c.a * opacity };
    switch (slot) {
      case "black":
        return withOpacity(this.channelRgba(1010) ?? { r: 0, g: 0, b: 0, a: 1, blend: "normal", ch: 1010 });
      case "base":
        return withOpacity(this.boundChannel(propInt(props, P.MAIN_COLOR, primaryCh)) ?? fallback);
      case "detail": {
        // A single-colour object whose one colour is detail-typed still keeps
        // it in key 21, the editor's "Main": Deadlocked's acid (1052/1228,
        // 21=71) is green natively and was drawn in its default 1007 here.
        const ch = secondaryCh >= 0
          ? propInt(props, P.SECONDARY_COLOR, secondaryCh)
          : propInt(props, P.MAIN_COLOR, propInt(props, P.SECONDARY_COLOR, primaryCh));
        const c = this.boundChannel(ch) ?? fallback;
        // (a single-colour object set to "Base" answers pulses as a base colour)
        return withOpacity({ ...c, detail: secondaryCh >= 0 || soleColourIsDetail(props) });
      }
      default:
        return withOpacity(fallback);
    }
  }

  /** untrimmed world size of an object's main frame, for collision boxes */
  frameSize(id: number): { w: number; h: number } | null {
    const def = OBJECT_DEFS.get(id);
    if (!def) return null;
    const f = this.sheets.get(def.sheet)?.atlas.get(def.frame);
    return f ? { w: f.sourceW * HD, h: f.sourceH * HD } : null;
  }

  static async load(renderer: Renderer, levelNum: number, customData?: string): Promise<LevelScene> {
    const s = new LevelScene();
    s.renderer = renderer;
    // a custom level (.gmd, `?custom=1`) brings its own encoded string
    const text: string = customData !== undefined ? customData
      : await fetch(`${ASSET}levels/${levelNum}.txt`).then((r) => {
        if (!r.ok) throw new Error(`level ${levelNum} not found (${r.status})`);
        return r.text();
      });
    s.level = await decodeLevelString(text);
    if (customData === undefined) s.level.mainLevelId = levelNum;

    // only load the atlases this level actually references
    const needed = new Set<SheetName>();
    const collect = (kids: ChildDef[] | undefined) => {
      for (const c of kids ?? []) { needed.add(c.sheet); collect(c.children); }
    };
    for (const o of s.level.objects) {
      const def = OBJECT_DEFS.get(o.id);
      if (def) { needed.add(def.sheet); collect(def.children); }
      if (glowFrameFor(o.id)) needed.add("glow");
    }
    needed.add("icons"); // the player sprite
    if (s.level.objects.some((o) => o.id === CUSTOM_PARTICLE_ID)) needed.add("particle");

    const bgId = s.level.bgStyle || 1;
    const groundId = s.level.groundStyle || 1;
    const pad2 = (n: number) => String(n).padStart(2, "0");

    const names = [...needed];
    // The text object (914) draws with the game's own bigFont, the same one the
    // HUD uses. Only loaded when the level actually has one — 18 of the 22 do
    // not. `kA18` selects the font in 2.2, but every classic level leaves it 0.
    const wantsFont = s.level.objects.some(
      (o) => o.id === TEXT_OBJECT_ID || o.id === COUNTER_OBJECT_ID);
    const [loaded, bgTex, groundTex, font] = await Promise.all([
      Promise.all(names.map((n) =>
        loadAtlas(renderer, `${ASSET}${SHEET_FILES[n]}.plist`, `${ASSET}${SHEET_FILES[n]}.png`))),
      loadLooseTexture(renderer, `${ASSET}game_bg_${pad2(bgId)}_001-hd.png`),
      loadLooseTexture(renderer, `${ASSET}groundSquare_${pad2(groundId)}_001-hd.png`),
      wantsFont
        ? LoadedFont.load(renderer, `${ASSET}bigFont-hd.fnt`, `${ASSET}bigFont-hd.png`)
            .catch(() => null)
        : Promise.resolve(null),
    ]);
    s.font = font;
    names.forEach((n, i) => s.sheets.set(n, loaded[i]));
    // the plist particle objects' systems and their two loose textures
    const plists = new Set<string>();
    for (const o of s.level.objects) { const sp = PLIST_PARTICLE_OBJECTS.get(o.id); if (sp) plists.add(sp.plist); }
    await Promise.all([...plists].map(async (n) => {
      try {
        const xml = await fetch(`${ASSET}${n}.plist`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); });
        const cfg = particleConfigFromPlist(parsePlist(xml) as Record<string, unknown>);
        s.plistParticles.set(n, cfg);
        if (!s.looseParticleTex.has(cfg.texture)) s.looseParticleTex.set(cfg.texture, await loadLooseTexture(renderer, `${ASSET}${cfg.texture}`));
      } catch (e) { console.warn(`particle plist ${n} unavailable`, e); }
    }));
    s.bgTex = bgTex;
    s.bgTexes.set(bgId, bgTex);
    s.ground2Tex = await loadLooseTexture(renderer, `${ASSET}groundSquare_${pad2(groundId)}_2_001-hd.png`)
      .catch(() => null);
    if (s.level.mgStyle > 0) {
      const n = pad2(s.level.mgStyle);
      try {
        const [a, b] = await Promise.all([
          loadLooseTexture(renderer, `${ASSET}fg_${n}_001-hd.png`),
          loadLooseTexture(renderer, `${ASSET}fg_${n}_2_001-hd.png`).catch(() => null),
        ]);
        s.mgTex = [a, b];
      } catch { /* no art: no middle ground */ }
    }
    // the backgrounds a Change BG trigger (3029, key 533) swaps in, loaded now
    // so the swap is not a frame of nothing
    const swaps = new Set(s.level.objects.filter((o) => o.id === 3029)
      .map((o) => propInt(o.props, 533, 0)).filter((n) => n > 0 && n !== bgId));
    await Promise.all([...swaps].map(async (n) => {
      try { s.bgTexes.set(n, await loadLooseTexture(renderer, `${ASSET}game_bg_${pad2(n)}_001-hd.png`)); }
      catch { /* missing art: keep the level's own */ }
    }));
    s.groundTex = groundTex;
    // likewise the grounds (3030) and middle grounds (3031), as the triggers clamp them
    const gSwaps = new Set(s.level.objects.filter((o) => o.id === 3030)
      .map((o) => Math.max(1, Math.min(22, propInt(o.props, 533, 0)))));
    const mSwaps = new Set(s.level.objects.filter((o) => o.id === 3031)
      .map((o) => propInt(o.props, 533, 0)).filter((n) => n !== 0).map((n) => Math.max(1, Math.min(3, n))));
    await Promise.all([
      ...[...gSwaps].map(async (n) => {
        try {
          const a = await loadLooseTexture(renderer, `${ASSET}groundSquare_${pad2(n)}_001-hd.png`);
          const b = await loadLooseTexture(renderer, `${ASSET}groundSquare_${pad2(n)}_2_001-hd.png`).catch(() => null);
          s.groundTexes.set(n, [a, b]);
        } catch { /* missing art: keep the level's own */ }
      }),
      ...[...mSwaps].map(async (n) => {
        try {
          const a = await loadLooseTexture(renderer, `${ASSET}fg_${pad2(n)}_001-hd.png`);
          const b = await loadLooseTexture(renderer, `${ASSET}fg_${pad2(n)}_2_001-hd.png`).catch(() => null);
          s.mgTexes.set(n, [a, b]);
        } catch { /* no art */ }
      }),
    ]);

    s.bg = s.channelRgba(1000) ?? WHITE;
    s.ground = s.channelRgba(1001) ?? WHITE;
    s.lineCol = s.channelRgba(1002) ?? WHITE;
    s.lineSheet = s.sheets.get("game02");
    s.lineFrame = s.lineSheet?.atlas.get("floorLine_01_001.png") ?? null;

    s.build();
    return s;
  }

  sheet(name: SheetName): Sheet | undefined {
    return this.sheets.get(name);
  }

  /** spin/animation for the object being emitted right now (see `emitObject`) */
  /**
   * The object's 2.2 per-axis scale (keys 128/129) relative to its uniform
   * key-32 scale, applied in the object's own frame to every sprite it emits.
   * Dash's pixel art is scaled this way (e.g. 128 = 129 = 3.592); drawing it
   * at the uniform scale left most of it tiny.
   */
  /**
   * The music pulse (`FMODAudioEngine`'s `m_pulse1`) the audio-scale objects
   * beat with this frame — set by the play loop; `null` draws them unscaled
   * (menus, previews). See `gd/audioPulse.ts`.
   */
  audioPulse: number | null = null;
  /** level object index -> its audio-scale range (null: the plain pulse) and whether it is a ring (orb) */
  private audioObjs = new Map<number, { range: readonly [number, number] | null; ring: boolean }>();
  /** 1 for each object index in `audioObjs`: the draw loop asks for every sprite */
  private audioFlag = new Uint8Array(0);
  /**
   * Objects the game builds that the level file does not hold (the rods' tip
   * balls, `gd/rodBalls.ts`), indexed after the level's own: `level.objects.length + k`.
   */
  private synth: LevelObject[] = [];
  /** the frame each ground pit was given at load (`gd/pits.ts`), by object index */
  private pits = new Map<number, string>();
  /** a level object or one of `synth`, by the index a draw item carries */
  /** whether a Rotate trigger turns object `i`'s facing (`turnsWithGroup`), remembered */
  private turnCache = new Map<number, boolean>();
  private turns(i: number): boolean {
    const known = this.turnCache.get(i);
    if (known !== undefined) return known;
    const o = this.objAt(i);
    const v = !o || turnsWithGroup(this.level, OBJECT_DEFS.get(o.id)?.type ?? 7, o.props.get(121) === "1");
    this.turnCache.set(i, v);
    return v;
  }
  private objAt(i: number): LevelObject | undefined {
    const n = this.level.objects.length;
    return i < n ? this.level.objects[i] : this.synth[i - n];
  }
  /**
   * The custom particle objects (2065), one `CCParticleSystemQuad` each while
   * their object is in view — see `gd/customParticles.ts` and `stepParticles`.
   */
  private particles: CustomParticle[] = [];
  /** the plists of `PLIST_PARTICLE_OBJECTS` this level needs, and the loose textures they name */
  private readonly plistParticles = new Map<string, ParticleConfig>();
  private readonly looseParticleTex = new Map<string, Tex>();
  /** the skewed axes of the object being emitted (`axesOf`), or null */
  private curAxes: { ax: number; ay: number } | null = null;
  /** the vertex modifiers of the sprite being emitted, and the object's whole list (`gd/vertexMods.ts`) */
  private curVmod: readonly [number, number] | undefined;
  private curVmods: readonly VertexMod[] | undefined;
  /** the frame of an object's own sprite when the game does not draw it (`HIDES_OWN_SPRITE`) */
  private curHidden: string | undefined;
  private curSX = 1;
  private curSY = 1;
  private curSpin = 0;
  private curAnim: AnimTiming | null = null;
  private curAnimWait = false;
  private curAnimActive = false;
  private curInvisibleHW: number | undefined;
  /** `sheet|base|frames` -> the resolved frame list, shared by every instance */
  private animLists = new Map<string, SpriteFrame[] | null>();
  /**
   * The `<base>_001.png` .. `<base>_<n>.png` run for one sprite, or undefined
   * when this art is not animated (a child that is not part of the animation,
   * such as id 1050's static `_base` sprite).
   *
   * A name the atlas does not have holds the previous frame — see A24.
   */
  private animFrameList(
    sheetName: SheetName, sheet: Sheet, frameName: string, frames: number,
  ): SpriteFrame[] | undefined {
    const m = /^(.*)_(\d+)\.png$/.exec(frameName);
    if (!m) return undefined;
    const base = m[1], pad = m[2].length;
    const key = `${sheetName}|${base}|${frames}`;
    const hit = this.animLists.get(key);
    if (hit !== undefined) return hit ?? undefined;
    const out: SpriteFrame[] = [];
    let last: SpriteFrame | null = null;
    let found = 0;
    for (let i = 1; i <= frames; i++) {
      const f = sheet.atlas.get(`${base}_${String(i).padStart(pad, "0")}.png`);
      if (f) { last = f; found++; }
      out.push((last ?? sheet.atlas.get(frameName))!);
    }
    // fill the leading holes with the first frame that did resolve
    for (let i = 0; i < out.length && !out[i]; i++) out[i] = out.find((x) => !!x)!;
    const list = found > 1 ? out : null;
    this.animLists.set(key, list);
    return list ?? undefined;
  }

  /** see `curSX` */
  private setAxisScale(o: LevelObject, scale: number) {
    const k = scale === 0 ? 1 : scale;
    this.curSX = o.props.has(128) ? propFloat(o.props, 128, 1) / k : 1;
    this.curSY = o.props.has(129) ? propFloat(o.props, 129, 1) / k : 1;
  }

  private emit(
    sheetName: SheetName, frameName: string, ox: number, oy: number,
    objX: number, objY: number, objRotCCW: number, scale: number,
    fx: number, fy: number, spriteRotCCW: number,
    flipX: boolean, flipY: boolean, col: Rgba, scaleX: number, scaleY: number,
    groups: number[] = [],
  ) {
    const sheet = this.sheets.get(sheetName);
    const frame = sheet?.atlas.get(frameName);
    if (!sheet || !frame) return;

    const lx = ox * fx * scale * this.curSX, ly = oy * fy * scale * this.curSY;
    const cos = Math.cos(objRotCCW), sin = Math.sin(objRotCCW);
    let x = objX + lx * cos - ly * sin;
    let y = objY + lx * sin + ly * cos;

    const kx = HD * scale * scaleX * this.curSX, ky = HD * scale * scaleY * this.curSY;
    const w = frame.w * kx;
    const h = frame.h * ky;
    const baseX = x, baseY = y;
    const tox = frame.offsetX * kx * (flipX ? -1 : 1);
    const toy = frame.offsetY * ky * (flipY ? -1 : 1);
    const sc = Math.cos(spriteRotCCW), ss = Math.sin(spriteRotCCW);
    x += tox * sc - toy * ss;
    y += tox * ss + toy * sc;
    // A skewed object: everything above was laid out unrotated around the
    // object; map the offset and the sprite's own axes through its two axes.
    let mat: DrawItem["mat"];
    let bx = baseX, by = baseY;
    const ax = this.curAxes;
    if (ax) {
      const e1x = Math.cos(ax.ax), e1y = Math.sin(ax.ax), e2x = -Math.sin(ax.ay), e2y = Math.cos(ax.ay);
      const map = (px: number, py: number): [number, number] => [px * e1x + py * e2x, px * e1y + py * e2y];
      [x, y] = map(x - objX, y - objY); x += objX; y += objY;
      [bx, by] = map(baseX - objX, baseY - objY); bx += objX; by += objY;
      const [c1x, c1y] = map(sc, ss), [c2x, c2y] = map(-ss, sc);
      mat = [c1x, c1y, c2x, c2y];
    }

    // `secretCoin_01_001` -> `secretCoin_b_01_001`: the outline the game shows
    // once you have already collected that coin. Resolve both animation lists
    // at build time; their frames have different trimmed sizes and offsets.
    const outline = frameName.startsWith("secretCoin_")
      ? sheet.atlas.get(frameName.replace(/^secretCoin_/, "secretCoin_b_"))
      : undefined;

    const animFrames = this.curAnim
      ? this.animFrameList(sheetName, sheet, frameName, this.curAnim.frames)
      : undefined;
    const outlineFrames = outline && this.curAnim
      ? this.animFrameList(sheetName, sheet, frameName.replace(/^secretCoin_/, "secretCoin_b_"), this.curAnim.frames)
      : undefined;
    const hsv = this.objectHsv(col);
    const hc = hsv && col.ch !== -1 ? this.hsvShift(col, hsv.hsv, hsv.key) : col;
    this.items.push({
      tex: sheet.tex, texW: sheet.texW, texH: sheet.texH, frame,
      x, y, w, h, rot: spriteRotCCW, mat, vmod: this.curVmod,
      r: hc.r, g: hc.g, b: hc.b, a: col.a, blend: col.blend,
      hsv: hsv?.hsv, hsvKey: hsv?.key,
      flipX, flipY,
      cull: Math.max(Math.abs(w), Math.abs(h)) * 0.75 + 30,
      ch: col.ch, detail: col.detail === true, main: this.curMain || undefined,
      groups, obj: this.curObj, outline, outlineFrames,
      spin: this.curSpin, spinCX: objX, spinCY: objY,
      invisibleHW: this.curInvisibleHW,
      animFrames, animT: animFrames ? this.curAnim! : undefined,
      animWait: animFrames && this.curAnimWait ? true : undefined,
      animActive: animFrames && this.curAnimWait && this.curAnimActive ? freshActiveOnly() : undefined,
      animBaseX: animFrames ? bx : undefined,
      animBaseY: animFrames ? by : undefined,
      animKX: animFrames ? kx : undefined,
      animKY: animFrames ? ky : undefined,
      // set later, if at all — named here so every sprite has one layout and
      // the draw loop's field reads stay on the engine's fast path
      glow: undefined, passOwner: undefined, beast: undefined, enterCh: undefined,
    });
  }

  /**
   * Emit one `DrawItem` per glyph of a text object (id 914).
   *
   * Glyphs go through the ordinary item list rather than a separate text pass so
   * they inherit everything sprites already get: z-ordering against the level
   * art, camera culling, colour-channel tinting, and group move/alpha/toggle.
   * The whole string shares one `obj` index and one group list, so a move
   * trigger slides the words as a unit.
   *
   * Returns false if the font failed to load, so the caller can still count the
   * object as missing art rather than silently dropping it.
   */
  private emitText(o: LevelObject, index: number): boolean {
    const font = this.font;
    if (!font) return false;
    const s = propText(o.props, P.TEXT);
    if (!s) return true; // an empty text object is legitimately invisible

    /*
     * Draw only text that actually decoded.
     *
     * Level 20 spells "I Like This Part:)" one text object per letter, and among
     * them at x=20001 sits a leftover whose key 31 is the raw plaintext
     * "ILikeThisPar". That happens to be syntactically valid base64, so a strict
     * decode does not fail — it yields 9 bytes of garbage, and rendering those
     * put a visible "Y8B" on screen underneath the caption. A string that did
     * not decode as text is not text, so it draws nothing.
     *
     * UNVERIFIED against the real game: whether the original shows garbage here
     * too has not been checked (it would need a capture of Clutterfunk at
     * x=20001). If it turns out RobTop's loader accepts plaintext key 31, the
     * fix is to fall back to the raw value here rather than to drop it.
     */
    if (s.includes("�")) return true;

    const sheet = { texW: font.font.scaleW, texH: font.font.scaleH };
    // 2.2 saves a scale as keys 128 / 129 (x / y), with or without key 32
    const scale = propFloat(o.props, P.SCALE, 1) * TEXT_SCALE;
    const sX = o.props.has(128) ? propFloat(o.props, 128, 1) * TEXT_SCALE : scale;
    const sY = o.props.has(129) ? propFloat(o.props, 129, 1) * TEXT_SCALE : scale;
    const rot = -propFloat(o.props, P.ROTATION, 0) * DEG;
    const col = this.resolveColor(o.props, "base", propInt(o.props, P.MAIN_COLOR, 1004), -1);
    const groups = parseGroups(o);
    const cos = Math.cos(rot), sin = Math.sin(rot);

    // the game centres a text object on its position, both axes
    // key 488, the label's extra kerning: added ahead of every glyph, as the counters do
    const kern = propInt(o.props, 488, 0);
    const width = (font.measure(s) + (kern ? [...s].length * kern : 0)) * sX;
    const lineH = font.font.lineHeight * sY;
    let penX = -width / 2;
    const baseY = -lineH / 2;
    let prev = -1;

    for (const ch of s) {
      const id = ch.codePointAt(0)!;
      const gl = font.font.glyphs.get(id);
      if (!gl) { prev = id; continue; }
      if (prev >= 0) penX += (font.font.kernings.get(`${prev},${id}`) ?? 0) * sX;
      penX += kern * sX;
      if (gl.w > 0 && gl.h > 0) {
        const w = gl.w * sX, h = gl.h * sY;
        // glyph centre in the text's own unrotated frame, then rotated onto it
        const lx = penX + gl.xoffset * sX + w / 2;
        // CCLabelBMFont::createFontChars: glyph centre `commonHeight - yoffset -
        // h/2` above the label's bottom (lineHeight, not the font's base), the
        // label anchored at its centre — ReTraY's counter box at x 9553
        const ly = baseY + (font.font.lineHeight - gl.yoffset - gl.h) * sY + h / 2;
        this.items.push({
          // (the same fields, in the same order, as a sprite's — see `emit`)
          tex: font.tex, texW: sheet.texW, texH: sheet.texH,
          frame: {
            x: gl.x, y: gl.y, w: gl.w, h: gl.h,
            rotated: false, offsetX: 0, offsetY: 0, sourceW: gl.w, sourceH: gl.h,
          },
          x: o.x + lx * cos - ly * sin,
          y: o.y + lx * sin + ly * cos,
          w, h, rot, mat: undefined, vmod: undefined,
          r: col.r, g: col.g, b: col.b, a: col.a, blend: col.blend,
          hsv: undefined, hsvKey: undefined,
          flipX: false, flipY: false,
          cull: Math.max(w, h) * 0.75 + 30,
          ch: col.ch, detail: col.detail === true, main: undefined,
          groups, obj: index, outline: undefined, outlineFrames: undefined,
          spin: 0, spinCX: o.x, spinCY: o.y,
          invisibleHW: undefined,
          animFrames: undefined, animT: undefined, animWait: undefined, animActive: undefined,
          animBaseX: undefined, animBaseY: undefined, animKX: undefined, animKY: undefined,
          glow: undefined, passOwner: undefined, beast: undefined, enterCh: undefined,
        });
      }
      penX += gl.xadvance * sX;
      prev = id;
    }
    return true;
  }

  private emitChildren(
    kids: ChildDef[] | undefined, props: Map<number, string>,
    primaryCh: number, secondaryCh: number,
    objX: number, objY: number, objRotCCW: number, scale: number,
    fx: number, fy: number, objFlipX: boolean, objFlipY: boolean,
    groups: number[] = [],
    nativeOffset?: ReadonlyMap<ChildDef, readonly [number, number]>,
    /** the parent object's own intrinsic opacity (`ObjectDef.opacity`) */
    opacity = 1,
  ) {
    for (const c of kids ?? []) {
      // mirrored in one axis only, by a flip or by a negative scale (keys
      // 128/129 keep their sign: the node's scale is flip * m_scaleX,
      // `setRScaleX` win 0x198510): the child's own turn runs the other way
      const mirrored = fx * fy * this.curSX * this.curSY < 0;
      const spriteRot = objRotCCW + (mirrored ? c.rot : -c.rot) * DEG;
      const col = this.resolveColor(props, c.color, primaryCh, secondaryCh, c, opacity);
      const [cdx, cdy] = nativeOffset?.get(c) ?? [c.dx, c.dy];
      // the cut of this child: the colour sprite and colour children are the
      // detail-coloured ones, told apart by where the game adds them
      const vm = this.curVmods?.find((e) => (c.color === "detail"
        ? (e.kind === "colorChild" && e.dx === c.dx) || (e.kind === "color" && c.dx === 0 && c.dy === 0 && /_color_/.test(c.frame))
        : e.kind === "child" && e.dx === c.dx));
      this.curVmod = vm ? [vm.tl, vm.tr] : undefined;
      // the object's colour sprite is not drawn either; the children under it are
      const hidden = this.curHidden !== undefined && c.frame === this.curHidden && c.dx === 0 && c.dy === 0;
      if (!hidden) this.emit(c.sheet, c.frame, cdx, cdy, objX, objY, objRotCCW, scale, fx, fy,
        spriteRot, objFlipX !== c.flipX, objFlipY !== c.flipY, col, c.scaleX, c.scaleY, groups);
      this.curVmod = undefined;
      this.emitChildren(c.children, props, primaryCh, secondaryCh, objX, objY, objRotCCW,
        scale, fx, fy, objFlipX !== c.flipX, objFlipY !== c.flipY, groups, undefined, opacity);
    }
  }

  private build() {
    // A z layer or z order of 0 means "the object's default":
    // `GameObject::getObjectZLayer` (m1 0x4e8278) returns `[0x464]` unless it
    // is 0, then the default `[0x45c]`; `getObjectZOrder` (m1 0x4ef420) the
    // same with `[0x468]`/`[0x418]`. Dash x 2300 (native dump 2026-09-29): its
    // lava-rock pixel art carries key 24 = 0 and sits at its default layer,
    // above the level's layer-1 blocks — read literally, it went under them.
    const layerOf = (o: LevelObject) =>
      propInt(o.props, P.Z_LAYER, 0) || (OBJECT_DEFS.get(o.id)?.zLayer ?? 1);
    const orderOf = (o: LevelObject) =>
      propInt(o.props, P.Z_ORDER, 0) || (OBJECT_DEFS.get(o.id)?.zOrder ?? 0);
    // each portal's back sprite (`gd/portalBacks.ts`): a second object of
    // its own in layer 4, z order the front's − 100, drawn as part of the
    // front's object (same index — it fades, moves and turns with it)
    const backs: { o: LevelObject; i: number }[] = [];
    this.level.objects.forEach((o, i) => {
      const id = portalBackId(o.id);
      if (id === null || propBool(o.props, GLOW_OFF_KEYS.NO_GLOW_135)) return;
      const props = new Map(o.props);
      props.delete(P.Z_LAYER);
      props.set(P.Z_ORDER, String(orderOf(o) - 100));
      backs.push({ o: { ...o, id, props }, i });
      // a teleport's exit (749's art, drawn by `emitObject`) has its own back
      const dy = o.id === 747 ? propFloat(o.props, P.TELEPORT_Y_OFFSET, 0) : 0;
      if (dy !== 0) {
        const ep = new Map(props);
        ep.set(P.FLIP_Y, propBool(o.props, P.FLIP_Y) ? "0" : "1");
        backs.push({ o: { ...o, id: portalBackId(749)!, y: o.y + dy, props: ep }, i });
      }
    });
    // each rod's tip ball (`gd/rodBalls.ts`): an object of its own, indexed after
    // the level's, carrying the rod's groups
    const nObj = this.level.objects.length;
    this.pits = pitFrames(this.level.objects);
    const ballFrame = rodBallFrame(nObj);
    this.synth = [];
    const balls: { o: LevelObject; i: number }[] = [];
    for (const o of this.level.objects) {
      if (propBool(o.props, GLOW_OFF_KEYS.NO_GLOW_135)) continue;
      const b = rodBallFor(o, ballFrame);
      if (b) { balls.push({ o: b, i: nObj + this.synth.length }); this.synth.push(b); }
    }
    const ordered = this.level.objects
      .map((o, i) => ({ o: rodAsDrawn(o), i }))
      .concat(backs)
      .concat(balls)
      .sort((a, b) => {
        const la = layerOf(a.o), lb = layerOf(b.o);
        if (la !== lb) return la - lb;
        const oa = orderOf(a.o), ob = orderOf(b.o);
        if (oa !== ob) return oa - ob;
        return a.i - b.i;
      });

    // Each z layer's glow batch sits just below that layer's objects
    // (`GJBaseGameLayer::setupLayers`), so the glows of a run of same-layer
    // objects go down before the objects themselves, in the same order.
    for (let k = 0; k < ordered.length;) {
      const layer = layerOf(ordered[k].o);
      let end = k;
      while (end < ordered.length && layerOf(ordered[end].o) === layer) end++;
      this.layerStarts.push({ z: layer, index: this.items.length });
      for (let j = k; j < end; j++) this.emitGlow(ordered[j].o, ordered[j].i);
      for (let j = k; j < end; j++) this.emitObject(ordered[j].o, ordered[j].i);
      k = end;
    }
    this.assignPassChannels();
    this.collectParticles(layerOf);

    this.maxX = this.level.objects.reduce((m, o) => Math.max(m, o.x), 0);
    this.audioObjs.clear();
    this.level.objects.forEach((o, i) => {
      if (AUDIO_SCALE.has(o.id) && !propBool(o.props, KEY_NO_AUDIO_SCALE)) {
        this.audioObjs.set(i, { range: AUDIO_SCALE.get(o.id)!, ring: OBJECT_DEFS.get(o.id)?.kind === "orb" });
      }
    });
    // the balls beat with the music: drawn at the rest scale 0.25, the pulse p
    // takes them to 0.5 p + 0.2, which the range [1, 3] gives (1 + (p - 0.1) * 2, x 0.25)
    this.synth.forEach((_, k) => this.audioObjs.set(nObj + k, { range: [1, 3], ring: false }));
    this.audioFlag = new Uint8Array(nObj + this.synth.length);
    for (const k of this.audioObjs.keys()) this.audioFlag[k] = 1;
  }

  /**
   * Point every sprite of an object at the channel that decides its z layer's
   * batch, which is the object's own main sprite (`DrawItem.main`). Native puts
   * a whole `GameObject` — main sprite, colour sprite, ordinary children and
   * all — into one `CCSpriteBatchNode`, chosen by the object's blending state;
   * the children keep their own z only *within* that batch. Reading each
   * sprite's own channel instead split Dash's object 2032 (main channel 148,
   * blending, under its `gj22_anim_13_color` child on the normal channel 149)
   * across the two passes and painted the normal child over the additive one.
   * An object with no main sprite (a slope's ramp strip) falls back to its
   * first non-glow child, and glows are left alone: they are additive by
   * construction and `drawObjects` gives them the first pass.
   */
  private assignPassChannels() {
    const owner = new Map<number, { main?: DrawItem; first?: DrawItem }>();
    for (const it of this.items) {
      if (it.glow) continue;
      const e = owner.get(it.obj);
      if (!e) owner.set(it.obj, { main: it.main ? it : undefined, first: it });
      else if (it.main) e.main = it;
    }
    for (const it of this.items) {
      if (it.glow) continue;
      const e = owner.get(it.obj);
      const pick = e?.main ?? e?.first;
      if (pick && pick !== it) it.passOwner = pick;
    }
  }

  /**
   * The object's glow, if it has one and its level data leaves it on — see
   * `gd/glow.ts` for where every rule here comes from. Same position, rotation,
   * scale, flip, groups and object index as the object, so a move, alpha or
   * toggle trigger carries the glow with it.
   */
  private emitGlow(o: LevelObject, i: number) {
    const frame = glowFrameFor(o.id);
    if (!frame) return;
    if (propBool(o.props, GLOW_OFF_KEYS.DISABLE_GLOW) || propBool(o.props, GLOW_OFF_KEYS.NO_GLOW_135)) return;
    this.curObj = i;
    // a saw's glow turns with the saw; the glow art has no frame sequence
    this.curSpin = rotationFor(o, i);
    this.curAnim = null;
    this.curInvisibleHW = this.invisibleHalfWidth(o);
    this.curAxes = axesOf(o.props);
    const objRotCCW = this.curAxes ? 0 : -plainRotation(o.props) * DEG;
    const scale = propFloat(o.props, P.SCALE, 1);
    this.setAxisScale(o, scale);
    const flipX = propBool(o.props, P.FLIP_X), flipY = propBool(o.props, P.FLIP_Y);
    const before = this.items.length;
    const groups = parseGroups(o);
    // The glow takes the object's own main colour: a real capture of Bloodbath
    // (Obj colour fading to red) shows red halos on its outlines and spikes,
    // where a white glow washed them out. With the default white Obj colour —
    // every main level — the two are the same. APPROXIMATION: the routine that
    // copies the colour onto the glow sprite has not been read; ids whose main
    // sprite is not the coloured one keep a white glow.
    const def = OBJECT_DEFS.get(o.id);
    const glowCol: Rgba = def?.color === "base" && !TINTED_GLOW_IDS.has(o.id)
      ? { ...this.resolveColor(o.props, "base", def.primaryCh, def.secondaryCh), blend: "additive" }
      : GLOW_WHITE;
    this.emit("glow", frame, 0, 0, o.x, o.y, objRotCCW, scale, flipX ? -1 : 1, flipY ? -1 : 1,
      objRotCCW, flipX, flipY, glowCol, 1, 1, groups);
    // A quarter-art object (saws, spike wheels: the main frame plus three
    // mirrored copies of it as children) has a quarter glow too, and the glow
    // is mirrored the same way — one glow per mirrored copy, or the saw glows
    // on one quadrant only (Hexagon Force 75%).
    for (const c of def?.children ?? []) {
      if (c.frame !== def!.frame) continue;
      const fx = flipX !== c.flipX, fy = flipY !== c.flipY;
      this.emit("glow", frame, 0, 0, o.x, o.y, objRotCCW, scale, fx ? -1 : 1, fy ? -1 : 1,
        objRotCCW, fx, fy, glowCol, 1, 1, groups);
    }
    for (let k = before; k < this.items.length; k++) {
      this.items[k].glow = TINTED_GLOW_IDS.has(o.id) ? "bg" : "white";
    }
    this.curSpin = 0;
    this.curInvisibleHW = undefined;
    this.curSX = this.curSY = 1;
    this.curAxes = null;
  }

  /**
   * The half-width `updateInvisibleBlock` subtracts, or undefined when the id
   * is not one of the four invisible objects. The original reads the object's
   * own `[0x34c]`; the port uses the art's, which is the same 30-unit block.
   */
  private invisibleHalfWidth(o: LevelObject): number | undefined {
    if (!INVISIBLE_IDS.has(o.id)) return undefined;
    return 15 * propFloat(o.props, P.SCALE, 1);
  }

  private readonly lowDetail = save.settings().lowDetail;

  private emitObject(o: LevelObject, i: number) {
    // Key 135 is the editor's **Hide** (`objectFromVector` m1 0x4f1bdc →
    // `m_isHide`, +0x50e): the object is not drawn in play (it still collides)
    // — native Dash x 2300 (dump 2026-09-29): the id-1 blocks under the rock
    // art have `m_isHide` and are invisible; the port drew them over the art.
    if (propBool(o.props, GLOW_OFF_KEYS.NO_GLOW_135)) return;
    // Low Detail Mode drops what the level's author marked high-detail (key 103)
    if (this.lowDetail && propBool(o.props, P.HIGH_DETAIL)) return;
    if (o.id === COUNTER_OBJECT_ID) {
      this.curObj = i;
      if (this.font) {
        this.counters.push({
          item: propInt(o.props, P.ITEM_ID, 0),
          timer: propBool(o.props, 466), secondsOnly: propBool(o.props, 389),
          special: propInt(o.props, 390, 0), align: propInt(o.props, 391, 0),
          kern: propInt(o.props, 488, 0),
          x: o.x, y: o.y,
          scale: propFloat(o.props, o.props.has(128) ? 128 : P.SCALE, 1) * TEXT_SCALE,
          rot: -propFloat(o.props, P.ROTATION, 0) * DEG,
          col: this.resolveColor(o.props, "base", propInt(o.props, P.MAIN_COLOR, 1004), -1),
          groups: parseGroups(o),
          obj: i,
        });
        return;
      }
      // no font: fall through to the ordinary "invisible id" bookkeeping
    }
    if (o.id === TEXT_OBJECT_ID) {
      this.curObj = i;
      this.curSpin = 0;
      this.curAnim = null;
      if (this.emitText(o, i)) return;
      // the font failed to load: this is genuinely missing art, not an
      // invisible-on-purpose id, so it must not be filed under EDITOR_ONLY.
      this.skipped++;
      this.skippedArt++;
      if (!this.unknownIds.has(o.id)) {
        this.unknownIds.add(o.id);
        console.warn(`text object ${o.id}: level font unavailable — skipping`);
      }
      return;
    }
    // invisible on purpose: art exists, but only for the editor. The plist
    // particle objects (1586, 1700) are their system alone in a level; their
    // sprite is the editor's "P" button (`gd/particleObjects.ts`).
    // APPROXIMATION: that the game hides the button in play is taken from how
    // the levels look, not from the code that hides it.
    if (INVISIBLE_GAMEPLAY_BLOCKS.has(o.id) || PLIST_PARTICLE_OBJECTS.has(o.id)) {
      this.skipped++;
      this.skippedInvisible++;
      return;
    }
    const def = OBJECT_DEFS.get(o.id);
    if (!def) {
      this.skipped++;
      // `isTrigger` only knows the triggers the runtime implements.
      // `EDITOR_ONLY_IDS` is every id whose only art in the game is an editor
      // icon — generated from the game's own ObjectToolbox, so an unimplemented
      // trigger no longer looks like missing art. What is left in the warning
      // is a real hole.
      if (isTrigger(o.id) || EDITOR_ONLY_IDS.has(o.id)) {
        this.skippedInvisible++;
      } else {
        this.skippedArt++;
        if (!this.unknownIds.has(o.id)) {
          this.unknownIds.add(o.id);
          console.warn(`no definition for object id ${o.id} — skipping`);
        }
      }
      return;
    }
    this.curObj = i;
    this.curSpin = rotationFor(o, i);
    this.curAnim = animationFor(o, i);
    this.curAnimWait = propBool(o.props, P.ANIMATE_ON_TRIGGER);
    this.curAnimActive = propBool(o.props, 214);
    this.curInvisibleHW = this.invisibleHalfWidth(o);
    // a skewed object is laid out unrotated and `emit` maps it through its axes
    this.curAxes = axesOf(o.props);
    const objRotCCW = this.curAxes ? 0 : -plainRotation(o.props) * DEG;
    const scale = propFloat(o.props, P.SCALE, 1);
    this.setAxisScale(o, scale);
    const flipX = propBool(o.props, P.FLIP_X), flipY = propBool(o.props, P.FLIP_Y);
    const fx = flipX ? -1 : 1, fy = flipY ? -1 : 1;
    const col = this.resolveColor(o.props, def.color, def.primaryCh, def.secondaryCh, undefined, def.opacity);

    const groups = parseGroups(o);
    // Where the game itself lays these sprites out (gd/nativeGeometry.ts) —
    // measured from the running game, so it wins over the table's offsets.
    const kids = def.children ?? [];
    const nativeKids = CHILD_OFFSETS.get(o.id);
    const kidOffset = nativeKids
      ? new Map(kids.map((c, k) => [c, nativeKids[k]] as const)) : undefined;
    const [mx, my] = MAIN_SPRITE_FIX.get(o.id) ?? [0, 0];
    // An animated monster (`AnimatedGameObject`) is drawn as its parts, one
    // per AnimDesc tag (`gd/beasts.ts`), re-posed every frame in
    // `drawObjects` from what it is playing (`gd/beastAnim.ts`). The glows
    // sit behind every part (z −1 under the animated sprite); the detail
    // colour goes on the colour part(s) and 918's extra `_03` child, the
    // main colour on the rest (`setChildColor` win 0x4a5830).
    const beast = BEASTS.get(o.id);
    if (beast) {
      const detailCol = this.resolveColor(o.props, "detail", def.primaryCh, def.secondaryCh);
      const sheet = beast.sheet ?? "fire";
      const tags = [...Array(beast.tags).keys()]
        .map((tag) => ({ tag, q: restPart(beast, tag) }))
        .filter((p): p is { tag: number; q: NonNullable<typeof p.q> } => !!p.q)
        .sort((a, b) => a.q.z - b.q.z || a.tag - b.tag);
      const put = (frame: string, q: (typeof tags)[number]["q"], c: Rgba, b: Omit<NonNullable<DrawItem["beast"]>, "anim" | "objId" | "objX" | "objY" | "rot" | "scale" | "fx" | "fy">) => {
        const n = this.items.length;
        this.emit(sheet, frame, q.x, q.y, o.x, o.y, objRotCCW, scale, fx, fy,
          objRotCCW - q.rot * DEG * fx * fy * Math.sign(this.curSX * this.curSY || 1), flipX !== q.flipX, flipY !== q.flipY, c, q.sx, q.sy, groups);
        if (this.items.length > n) {
          this.items[n].beast = { anim: beast, objId: o.id, objX: o.x, objY: o.y, rot: objRotCCW, scale, fx, fy, ...b };
        }
      };
      // glows go in the additive glow batch (APPROXIMATION: no animated-object
      // code sets their colour or blend — the port keeps the detail tint)
      const glowAdd: Rgba = { ...detailCol, blend: "additive" };
      for (const g of beast.glows) {
        const q = restPart(beast, g.tag);
        if (q) put(g.frame, q, glowAdd, { tag: g.tag, kind: "glow", glow: { frame: g.frame, swaps: g.swaps, sx: q.sx, sy: q.sy } });
      }
      tags.forEach(({ tag, q }, k) => {
        this.curMain = k === tags.length - 1;
        put(q.frame, q, beast.detail.includes(tag) ? detailCol : col, { tag, kind: "part" });
      });
      this.curMain = false;
      if (beast.extra) {
        const q = restPart(beast, beast.extra.tag);
        if (q) put(beast.extra.frame, q, detailCol, { tag: beast.extra.tag, kind: "extra" });
      }
      this.curSpin = 0;
      this.curAnim = null;
      this.curInvisibleHW = undefined;
      this.curSX = this.curSY = 1;
    this.curAxes = null;
      return;
    }
    const behind = kids.filter((c) => c.z < 0);
    const front = kids.filter((c) => c.z >= 0);
    this.curVmods = VERTEX_MODS.get(o.id);
    const selfMod = this.curVmods?.find((e) => e.kind === "self");
    this.curHidden = HIDES_OWN_SPRITE.has(o.id) ? def.frame : undefined;
    this.emitChildren(behind, o.props, def.primaryCh, def.secondaryCh,
      o.x, o.y, objRotCCW, scale, fx, fy, flipX, flipY, groups, kidOffset, def.opacity);
    if (!RAMP_STRIP_ONLY.has(o.id) && this.curHidden === undefined) {
      this.curMain = true;
      this.curVmod = selfMod ? [selfMod.tl, selfMod.tr] : undefined;
      this.emit(def.sheet, this.pits.get(i) ?? def.frame, mx, my, o.x, o.y, objRotCCW, scale, fx, fy,
        objRotCCW, flipX, flipY, col, 1, 1, groups);
      this.curVmod = undefined;
      this.curMain = false;
    }
    this.emitChildren(front, o.props, def.primaryCh, def.secondaryCh,
      o.x, o.y, objRotCCW, scale, fx, fy, flipX, flipY, groups, kidOffset, def.opacity);

    // A teleport portal is a *pair*: the game builds the exit portal itself
    // (`TeleportPortalObject::m_orangePortal`), so the level data holds only
    // one object. Draw the partner at the destination, otherwise the exit is
    // completely invisible — you get teleported into thin air.
    if (o.id === 747) {
      const dy = propFloat(o.props, P.TELEPORT_Y_OFFSET, 0);
      if (dy !== 0) {
        // The pair is two *different* colours — `TeleportPortalObject` tracks
        // which end you are looking at with `m_isYellowPortal`, and the sheet
        // ships both: portal_18 (the entrance, our table's frame for 747) and
        // portal_19 (the exit). Drawing 18 twice made the pair look identical.
        this.emit(def.sheet, TELEPORT_EXIT_FRAME, 0, 0, o.x, o.y + dy, objRotCCW,
          scale, fx, -fy, objRotCCW, flipX, !flipY, col, 1, 1, groups);
      }
    }
    this.curVmods = undefined;
    this.curHidden = undefined;
    this.curSpin = 0;
    this.curAnim = null;
    this.curInvisibleHW = undefined;
    this.curSX = this.curSY = 1;
    this.curAxes = null;
  }

  /**
   * How far the BG / MG art has scrolled once a speed trigger (3606 / 3612)
   * has changed its rate. `updateCameraBGArt` (win 0x23e450) adds the camera's
   * movement times the rate each frame, so a new rate bends the scroll from
   * where it is instead of jumping; until a trigger fires the art keeps the
   * closed form (camera × default rate) and this returns null.
   */
  private bgScroll = { on: false, x: 0, y: 0, lastX: 0, lastY: 0 };
  private mgScroll = { on: false, x: 0, y: 0, lastX: 0, lastY: 0 };
  private artShift(
    st: { on: boolean; x: number; y: number; lastX: number; lastY: number },
    speed: [number, number] | null, camX: number, camY: number, defX: number, defY: number,
  ): { x: number; y: number } | null {
    if (!speed) { st.on = false; return null; }
    if (!st.on) { st.on = true; st.x = camX * defX; st.y = camY * defY; }
    else { st.x += (camX - st.lastX) * speed[0]; st.y += (camY - st.lastY) * speed[1]; }
    st.lastX = camX; st.lastY = camY;
    return st;
  }

  drawBackground(camX: number, camY: number, viewW: number, viewH = VIEW_H) {
    const r = this.renderer;
    this.rgbaCache.clear(); // the frame's first draw: see `liveRgba`
    const bgTex = (this.rt?.bgIndex != null ? this.bgTexes.get(this.rt.bgIndex) : undefined) ?? this.bgTex;
    const t = bgTex.frame.w * HD;
    const left = camX - viewW / 2, right = camX + viewW / 2;
    const top = camY + viewH / 2, bottom = camY - viewH / 2;
    const bgShift = this.artShift(this.bgScroll, this.rt?.bgSpeed ?? null, camX, camY - DEFAULT_CAMERA_Y_CENTER, BG_PARALLAX, BG_PARALLAX);
    const { x0, y0 } = bgTileStart(camX, camY, left, bottom, t, bgShift ?? undefined);
    for (let x = x0; x < right + t; x += t) {
      for (let y = y0; y < top + t; y += t) {
        // (never additive, like the ground — see `drawGround`)
        const c = { ...this.liveRgba(1000, this.bg), blend: "normal" as BlendMode };
        r.draw(bgTex.tex, bgTex.texW, bgTex.texH, bgTex.frame,
          x + t / 2, y + t / 2, t, t, 0, c.r, c.g, c.b, c.a, c.blend);
      }
    }
  }

  /**
   * The middle ground (`GJMGLayer`), drawn in the screen's own points as
   * `GJBaseGameLayer::updateCameraBGArt` places it (m1 0x12a93c..0x12ab58):
   * scale 1.2·(1 − 0.3·(1 − zoom)) (`scaleGround`), bottom edge at
   * (base + MG offset)·(0.5 + 0.5·zoom) − 0.5·camera bottom, where base is
   * `defaultYOffsetForBG2` (m1 0x515b44: 25 for MG 1, 30 for 2 and 3) and the
   * offset is the MG trigger's (2999); x scrolls at the MG speed 0.3 (the
   * fallback pair (0.3, 0.5) of `updateMGArtSpeed`, m1 0x12944c). Layer 1
   * takes channel 1013, the `_2` layer over it 1014. APPROXIMATION A59: the x
   * phase follows the background's convention, not a decoded origin.
   */
  drawMiddleground(camX: number, camY: number, viewW: number, viewH: number, zoom: number) {
    const mgIdx = this.rt?.mgIndex ?? null;
    const mgStyle = mgIdx ?? this.level.mgStyle;
    const mgTex = mgIdx === null ? this.mgTex : mgIdx === 0 ? null : this.mgTexes.get(mgIdx) ?? this.mgTex;
    if (!mgTex) return;
    const base = mgStyle === 1 ? 25 : mgStyle <= 3 ? 30 : 0;
    const scale = 1.2 * (1 - 0.3 * (1 - Math.abs(zoom)));
    const off = this.rt?.mgOffsetY ?? 0;
    const bottom = camY - viewH / 2;
    // the native camera's bottom is the port's plus the 90-unit floor offset
    const mgShift = this.artShift(this.mgScroll, this.rt?.mgSpeed ?? null, camX, bottom + GD_Y_OFFSET, 0.3, 0.5);
    const screenY = (base + off) * (0.5 + 0.5 * zoom) - (mgShift ? mgShift.y : 0.5 * (bottom + GD_Y_OFFSET));
    const y0 = bottom + screenY / zoom;
    const left = camX - viewW / 2, right = camX + viewW / 2;
    const r = this.renderer;
    mgTex.forEach((tex, i) => {
      if (!tex) return;
      const w = (tex.frame.w * HD * scale) / zoom, h = (tex.frame.h * HD * scale) / zoom;
      const originX = mgShift ? camX - mgShift.x : camX * (1 - 0.3);
      const x0 = left - (((left - originX) % w) + w) % w;
      const c = this.liveRgba(i === 0 ? 1013 : 1014, WHITE);
      for (let x = x0; x < right + w; x += w) {
        r.draw(tex.tex, tex.texW, tex.texH, tex.frame, x + w / 2, y0 + h / 2, w, h, 0,
          c.r, c.g, c.b, c.a, c.blend);
      }
    });
  }

  /**
   * Seconds since the attempt began, driving rotation and frame animation.
   * Gameplay leaves it alone and lets the trigger runtime's clock win; the
   * static viewer sets it directly.
   */
  animTime = 0;

  /**
   * 2065s, by z layer. A custom particle object draws its system in its own z
   * layer (`ParticleGameObject::claimParticle`, m1 0x16c0ec: the layer's
   * `claimCustomParticle(key, struct, getObjectZLayer, getObjectZOrder)`); its
   * default layer is 7 (T2), as the native object dump reports it. Hidden
   * (key 135) ones are dropped like every other hidden object.
   */
  private collectParticles(layerOf: (o: LevelObject) => number) {
    this.particles = [];
    this.level.objects.forEach((o, i) => {
      const spec = PLIST_PARTICLE_OBJECTS.get(o.id);
      if (spec) {
        // hidden (key 135) or No Particles (key 507, `createAndAddParticle` win 0x198b9a makes none)
        if (propBool(o.props, GLOW_OFF_KEYS.NO_GLOW_135) || propBool(o.props, 507)) return;
        const base = this.plistParticles.get(spec.plist);
        if (!base) return;
        const def = OBJECT_DEFS.get(o.id);
        this.particles.push({
          obj: i, z: layerOf(o), cfg: spec.scaledDefaults ? scaledDefaults(base, propFloat(o.props, P.SCALE, 1) || 1) : base,
          plist: spec, loose: this.looseParticleTex.get(base.texture),
          grouped: spec.grouped, groups: parseGroups(o), quick: false, animate: false,
          seen: -Infinity, pending: false, useColor: true, uniform: false,
          mainCh: propInt(o.props, P.MAIN_COLOR, 0) || (def?.primaryCh ?? 1011),
          secCh: propInt(o.props, P.SECONDARY_COLOR, 0) || (def?.secondaryCh ?? 1011),
          mainHsv: slotHsv(o.props, P.MAIN_HSV_ENABLED, P.MAIN_HSV),
          secHsv: slotHsv(o.props, P.SECONDARY_HSV_ENABLED, P.SECONDARY_HSV),
          e: null,
        });
        return;
      }
      if (o.id !== CUSTOM_PARTICLE_ID || propBool(o.props, GLOW_OFF_KEYS.NO_GLOW_135)) return;
      const made = customParticleConfig(o.props.get(KEY_PARTICLE_DATA));
      if (!made) return;
      this.particles.push({
        obj: i, z: propInt(o.props, P.Z_LAYER, 0) || 7, struct: made.struct, cfg: made.cfg,
        grouped: made.grouped, groups: parseGroups(o),
        quick: propBool(o.props, KEY_QUICK_START),
        animate: propBool(o.props, KEY_ANIMATE_ON_TRIGGER),
        activeOnly: propBool(o.props, 214),
        seen: -Infinity, pending: false,
        useColor: propBool(o.props, KEY_USE_OBJECT_COLOR),
        uniform: propBool(o.props, KEY_UNIFORM_OBJECT_COLOR),
        mainCh: propInt(o.props, P.MAIN_COLOR, 0) || 1004,
        secCh: propInt(o.props, P.SECONDARY_COLOR, 0) || 1011,
        mainHsv: slotHsv(o.props, P.MAIN_HSV_ENABLED, P.MAIN_HSV),
        secHsv: slotHsv(o.props, P.SECONDARY_HSV_ENABLED, P.SECONDARY_HSV),
        e: null,
      });
    });
    this.particles.sort((a, b) => a.z - b.z);
  }

  /** a new attempt: every custom particle system starts over */
  resetParticles() {
    this.particles = this.particles.filter((p) => !p.oneShot);
    for (const p of this.particles) { p.e = null; p.seen = -Infinity; p.pending = false; }
  }

  /**
   * Run the custom particle systems for `dt` seconds. A system exists while
   * its object is within 90 units of the view — the window the port uses for
   * the other object emitters (APPROXIMATION A55: the game claims and
   * unclaims on its section visibility). On activation:
   * - a finite duration (≥ 0) leaves it stopped (`claimParticle` calls
   *   `stopSystem`); with key 123 an Animate trigger restarts it (below) —
   *   every such string in Dash has duration 0 and emission rate −1, a burst
   *   of its whole budget; without key 123 it stays idle here (A55);
   * - quick start (key 211) runs `update(min(life / 10, 0.2))` ten times
   *   (`particleWasActivated`, m1 0x16c6e0).
   * `applyParticleSettings` (m1 0x16c244): a grouped system takes the
   * object's rotation and scale, a free/relative one neither (its emission
   * angle turns with the object instead — A55); key 146 takes the start/end
   * RGB from the object's main/secondary colours, key 147 makes them the
   * uniform colours; the system is additive when its string says so or the
   * object's main channel blends.
   */
  /** objects part-way through a custom enter effect, and on which side */
  private enterSides = new Map<number, "enter" | "exit">();
  private enterSidesT = 0;

  /**
   * The custom enter tints (3021) on one sprite (win 0x3b0c40), in list
   * order, from the raw v: toward channel [260] (0 and 1011 white, 1010
   * black) by f = min(1, 1 − strength·(1 − v)), each channel truncated — or,
   * with HSV on, the colour shifted by the HSV [49] scaled by (1 − v). A
   * main-only tint skips the detail sprites, a detail-only one the rest.
   */
  private enterTint(col: Rgba, tints: readonly EnterTint[], detail: boolean): Rgba {
    let r = col.r * 255, g = col.g * 255, b = col.b * 255;
    for (const { c, v } of tints) {
      if (detail ? c.mainOnly : c.detailOnly) continue;
      if (c.hsv !== null) {
        const h = parseHSV(c.hsv), k = 1 - v;
        const o = transformColor({ r, g, b }, {
          h: h.h * k, s: h.sAbsolute ? h.s * k : h.s * k + v, v: h.vAbsolute ? h.v * k : h.v * k + v,
          sAbsolute: h.sAbsolute, vAbsolute: h.vAbsolute,
        });
        r = o.r; g = o.g; b = o.b;
        continue;
      }
      const tc = c.tintCh === 0 || c.tintCh === 1011 ? WHITE : c.tintCh === 1010 ? { r: 0, g: 0, b: 0 } : this.liveRgba(c.tintCh, WHITE);
      const f = Math.min(1, 1 - c.tint * (1 - v));
      const mix = (cc: number, t: number) => f <= 0 ? t : f === 1 ? cc : Math.trunc(t + (cc - t) * f);
      r = mix(r, Math.round(tc.r * 255)); g = mix(g, Math.round(tc.g * 255)); b = mix(b, Math.round(tc.b * 255));
    }
    return { ...col, r: r / 255, g: g / 255, b: b / 255 };
  }

  /** each animated monster's playback, by object index */
  private beasts = new Map<number, BeastState>();

  /**
   * What a monster plays now. Once per object per draw: a clock that stepped
   * back (a new attempt, a checkpoint) starts it over on its default; coming
   * back into view after a while off it is an activation — the default
   * restarts at a random phase (`updateObjectAnimation` win 0x4a38a0), a
   * triggered animation from its frame 1; an Animate fire on its groups not
   * yet seen plays key 76's animation; and a finished animation hands over
   * to the next (`animationFinished`). APPROXIMATION: "in view" stands for
   * the game's active region, and a checkpoint replays the latest fire
   * rather than the saved animation id.
   */
  private beastState(it: DrawItem, t: number, rt: TriggerRuntime | undefined): BeastState {
    const b = it.beast!;
    const now = performance.now();
    let st = this.beasts.get(it.obj);
    if (!st || t < st.lastT) {
      st = freshBeastState(b.anim, t, Math.random());
      this.beasts.set(it.obj, st);
    } else if (now - st.pass > 250) {
      if (st.seen > -Infinity) { st.start = t; st.from = null; }
      else st.start = t - Math.random();
    }
    st.pass = now;
    st.lastT = t;
    if (rt) {
      let at = -Infinity, id = 0;
      for (const g of it.groups) {
        const f = rt.animated.get(g);
        if (f !== undefined && f > at && f <= t) { at = f; id = rt.animIds.get(g) ?? 0; }
      }
      if (at > st.seen) { st.seen = at; playBeast(b.objId, st, id, at); }
    }
    advanceBeast(b.objId, b.anim, st, t, Math.random);
    return st;
  }

  /**
   * `tryGetMainObject` (win 0x224520): a group's parent (key 34), else its
   * object when it has exactly one; `any` takes the first member instead
   * (`tryGetObject`, win 0x224590).
   */
  private groupMainObject(group: number, any = false): LevelObject | null {
    let only: LevelObject | null = null, n = 0;
    for (const o of this.level.objects) {
      if (!parseGroups(o).includes(group)) continue;
      if (any) return o;
      if (propBool(o.props, P.GROUP_PARENT)) return o;
      only = o; n++;
    }
    return n === 1 ? only : null;
  }

  stepParticles(dt: number, left: number, right: number) {
    const rt = this.rt;
    // Spawn Particle (3608): a copy of each particle object in the group, at
    // the position group's object or the trigger (m1 0x12b938), drawn in the
    // source's z layer
    if (rt && rt.particleSpawns.length) {
      for (const req of rt.particleSpawns.splice(0)) {
        let at = { x: req.x, y: req.y }, rot = req.rot;
        if (req.posGroup > 0) {
          const g = groupAnchor(this.level, rt, req.posGroup);
          if (g) at = g;
          // Match Rotation: the position object's own rotation (static —
          // APPROXIMATION: a rotate trigger's live turn is not added)
          const po = req.matchRot && g ? this.groupMainObject(req.posGroup, true) : null;
          if (po) rot += propFloat(po.props, P.ROTATION, 0);
        }
        at = { x: at.x + req.dx, y: at.y + req.dy };
        const scale = req.scale === 0 ? 1 : req.scale;
        // `spawnParticleTrigger` (win 0x23feb0): with a main object for the
        // group (its group parent, else its only object) each copy keeps its
        // place relative to it, turned by −rot and scaled; without one,
        // every copy sits on the spawn point. Each takes its source's
        // rotation + rot and scale × scale.
        const main = this.groupMainObject(req.group);
        for (const src of this.particles.filter((q) => !q.oneShot && !q.plist && q.groups.includes(req.group))) {
          const so = this.level.objects[src.obj];
          let x = at.x, y = at.y;
          if (main) {
            const a = -rot * DEG, ox = so.x - main.x, oy = so.y - main.y;
            x += scale * (Math.cos(a) * ox - Math.sin(a) * oy);
            y += scale * (Math.sin(a) * ox + Math.cos(a) * oy);
          }
          const e = new CCEmitter({ ...src.cfg });
          const r = propFloat(so.props, P.ROTATION, 0) + rot;
          e.scale = propFloat(so.props, P.SCALE, 1) * scale;
          if (src.grouped) { e.positionType = "grouped"; e.rotation = r; }
          else { e.positionType = "relative"; e.cfg.angle = src.cfg.angle - r; }
          e.x = x; e.y = y;
          const copy: CustomParticle = { ...src, e, oneShot: { x, y }, animate: false, pending: false };
          // keep the list in z order for `drawParticlesUpTo`
          let k = this.particles.findIndex((q) => q.z > copy.z);
          if (k < 0) k = this.particles.length;
          this.particles.splice(k, 0, copy);
        }
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (!p.oneShot) continue;
      const e = p.e!;
      this.colorParticles(p, e);
      e.update(dt);
      if (!e.active && e.count === 0) this.particles.splice(i, 1);
    }
    for (const p of this.particles) {
      if (p.oneShot) continue;
      const o = this.level.objects[p.obj];
      // Animate (1585) on one of its groups: `updateSyncedAnimation` (m1
      // 0x16d1bc) restarts an animate-on-trigger system (`resetSystem`) the
      // next time it runs — a pending fire waits until the system exists
      if (p.animate && rt) {
        let last = -Infinity;
        for (const g of p.groups) { const t = rt.animated.get(g); if (t !== undefined && t > last) last = t; }
        if (last > p.seen) { p.seen = last; if (!p.activeOnly || p.e) p.pending = true; }
      }
      let dx = 0, dy = 0;
      if (rt) for (const g of p.groups) { const gs = groupState(rt, g); dx += gs.dx; dy += gs.dy; }
      const x = o.x + dx;
      if (x < left - 90 || x > right + 90) { p.e = null; continue; }
      let e = p.e;
      if (!e) {
        e = p.e = new CCEmitter(p.cfg);
        const rot = propFloat(o.props, P.ROTATION, 0);
        if (p.grouped) {
          e.positionType = "grouped";
          e.rotation = rot;
          // `applyParticleSettings` (win 0x4a0230): setScaleX(getScaleX()), setScaleY(getScaleY())
          const [psx, psy] = particleObjectScale(o.props);
          e.scale = psx;
          e.scaleY = psy === psx ? undefined : psy;
        } else {
          e.positionType = "relative";
          // (1586 keeps its plist's angle: `claimParticle` turns it to 0, win 0x198fab)
          if (!p.plist) e.cfg.angle = p.cfg.angle - rot;
        }
        e.x = x; e.y = o.y + dy;
        // the settings — colours included — are applied when the system is
        // claimed (win 0x4a0219), before quick start runs it ahead
        this.colorParticles(p, e);
        if (p.cfg.duration >= 0) e.stop();
        else if (p.quick) {
          const step = Math.min(p.cfg.life / 10, 0.2);
          for (let k = 0; k < 10; k++) e.update(step);
        }
      }
      e.x = x; e.y = o.y + dy;
      if (p.pending && p.animate) { e.reset(); p.pending = false; }
      this.colorParticles(p, e);
      e.update(dt);
    }
  }

  private colorParticles(p: CustomParticle, e: CCEmitter) {
    let main = this.liveRgba(p.mainCh, this.boundChannel(p.mainCh) ?? WHITE);
    e.cfg.additive = (p.struct?.additive ?? p.cfg.additive) || main.blend === "additive";
    if (p.plist) {
      let det = this.liveRgba(p.secCh, this.boundChannel(p.secCh) ?? WHITE);
      if (p.mainHsv) main = this.hsvShift(main, p.mainHsv.hsv, p.mainHsv.key);
      if (p.secHsv) det = this.hsvShift(det, p.secHsv.hsv, p.secHsv.key);
      const c = plistParticleColors(p.plist, p.cfg, main, det);
      e.cfg.startColor = c.start; e.cfg.endColor = c.end;
      return;
    }
    if (!p.useColor && !p.uniform) return;
    let sec = this.liveRgba(p.secCh, this.boundChannel(p.secCh) ?? WHITE);
    // the colours are the object's own (`getColor`, win 0x4a0325), which carry its HSV (41/43, 42/44)
    if (p.mainHsv) main = this.hsvShift(main, p.mainHsv.hsv, p.mainHsv.key);
    if (p.secHsv) sec = this.hsvShift(sec, p.secHsv.hsv, p.secHsv.key);
    if (p.useColor) {
      e.cfg.startColor = [main.r, main.g, main.b, p.cfg.startColor[3]];
      e.cfg.endColor = [sec.r, sec.g, sec.b, p.cfg.endColor[3]];
    } else if (e.cfg.gd) {
      e.cfg.gd = { ...e.cfg.gd, uniformColor: { start: [main.r, main.g, main.b], end: [sec.r, sec.g, sec.b] } };
    }
  }

  /** draw the custom particle systems of every z layer up to `z` not yet drawn */
  private drawParticlesUpTo(z: number, from: number): number {
    const sheet = this.sheets.get("particle");
    let k = from;
    for (; k < this.particles.length && this.particles[k].z <= z; k++) {
      const p = this.particles[k];
      const e = p.e;
      const tex = p.loose ?? sheet;
      if (!e || !e.count || !tex) continue;
      const frame = p.loose ? p.loose.frame : sheet!.atlas.get(p.cfg.texture);
      if (!frame) continue;
      let alpha = 1;
      if (this.rt) {
        let hidden = false;
        for (const g of p.groups) {
          const gs = groupState(this.rt, g);
          alpha *= gs.alpha;
          if (!gs.enabled) hidden = true;
        }
        if (hidden) continue;
      }
      const add = e.cfg.additive;
      const c = this.quadCol;
      e.forEach((q) => {
        if (add) additiveQuad(q, alpha, c);
        else { c[0] = q.r; c[1] = q.g; c[2] = q.b; c[3] = q.a * alpha; }
        this.renderer.draw(tex.tex, tex.texW, tex.texH, frame, q.x, q.y, q.size, q.size, q.rot,
          c[0], c[1], c[2], c[3], add ? "particleAdd" : "normal");
      });
    }
    return k;
  }

  private buildXIndex(runs: { z: number; index: number }[]) {
    const out: { buckets: Map<number, number[]>; dynamic: number[]; clusters: MovingCluster[] }[] = [];
    const moving = positionedGroups(buildTriggers(this.level));
    const reachOf = (it: DrawItem) => it.cull * 1.25 + (it.spin ? Math.hypot(it.x - it.spinCX, it.y - it.spinCY) : 0);
    // Sprites with the same list of groups share one summed group state a
    // draw pass (see `groupSet`): each list gets a number here, 0 for none
    const setOf = new Map<string, number>();
    this.gsetOf = new Int32Array(this.items.length);
    this.gsets = [null as unknown as GroupSetState]; this.gsStamp = new Int32Array(0);
    for (let ii = 0; ii < this.items.length; ii++) {
      const gs = this.items[ii].groups;
      if (!gs.length) continue;
      const key = gs.join(".");
      let id = setOf.get(key);
      if (id === undefined) {
        setOf.set(key, id = this.gsets.length);
        this.gsets.push({ groups: gs, stamp: 0, hidden: false, dx: 0, dy: 0, alpha: 1, rot: 0, spin: 0, turning: 0, rcx: 0, rcy: 0,
          gsx: 1, gsy: 1, scx: 0, scy: 0, scaleOwn: true, sAng: 0, sMove: false, whole: false });
      }
      this.gsetOf[ii] = id;
    }
    for (let run = 0; run < runs.length; run++) {
      const end = run + 1 < runs.length ? runs[run + 1].index : this.items.length;
      const buckets = new Map<number, number[]>();
      const dynamic: number[] = [];
      for (let ii = runs[run].index; ii < end; ii++) {
        const it = this.items[ii];
        if (it.groups.some((g) => moving.has(g))) { dynamic.push(ii); continue; }
        // a spinning sprite orbits its object's centre
        const reach = it.cull * 1.25 + (it.spin ? Math.hypot(it.x - it.spinCX, it.y - it.spinCY) : 0);
        const cx = it.spin ? it.spinCX : it.x;
        const b0 = Math.floor((cx - reach) / X_BUCKET), b1 = Math.floor((cx + reach) / X_BUCKET);
        for (let b = b0; b <= b1; b++) {
          let list = buckets.get(b);
          if (!list) buckets.set(b, list = []);
          list.push(ii);
        }
      }
      // Trigger-moved sprites, grouped by the moving groups they share: they
      // all shift by the same offset, so one binary search per group set
      // finds the ones on screen. A level like Grief has 140 000 of them;
      // walking them all, twice a layer, every frame held it near 30 fps.
      const byKey = new Map<string, { groups: number[]; list: number[] }>();
      for (const ii of dynamic) {
        const it = this.items[ii];
        const gs = it.groups.filter((g) => moving.has(g));
        // (one cluster per whole group list, so a toggled-off one is skipped at once)
        const key = String(this.gsetOf[ii]);
        let c = byKey.get(key);
        if (!c) byKey.set(key, c = { groups: gs, list: [] });
        c.list.push(ii);
      }
      const clusters: MovingCluster[] = [];
      for (const { groups, list } of byKey.values()) {
        const cx = (ii: number) => { const it = this.items[ii]; return it.spin ? it.spinCX : it.x; };
        list.sort((a, b) => cx(a) - cx(b));
        let reach = 0;
        const xs = new Float64Array(list.length), reaches = new Float64Array(list.length);
        const ys = new Float64Array(list.length), own = new Float64Array(list.length);
        for (let k = 0; k < list.length; k++) {
          const it = this.items[list[k]], ob = this.objAt(it.obj);
          xs[k] = cx(list[k]); reaches[k] = reachOf(it);
          ys[k] = it.spin ? it.spinCY : it.y;
          own[k] = (ob ? Math.hypot(it.x - ob.x, it.y - ob.y) : 0) + reaches[k];
          reach = Math.max(reach, reaches[k]);
        }
        clusters.push({ groups, reaches, ys, own, gset: this.gsetOf[list[0]], items: Int32Array.from(list), xs, reach });
      }
      out.push({ buckets, dynamic, clusters });
    }
    this.seenStamp = new Int32Array(this.items.length);
    return out;
  }

  /** this run's sprites that can be in `[lo, hi]`, in draw order */
  /**
   * UI objects (trigger 3613) and where each sits on screen, by object index —
   * see gd/uiObjects.ts. They skip the world passes and draw with
   * `drawObjects(..., ui = true)` under a screen-space camera.
   */
  uiPos: Map<number, { x: number; y: number }> | null = null;
  private uiFlag = new Uint8Array(0);
  private uiFlagKeys: number[] = [];
  private uiFlagFor: Map<number, { x: number; y: number }> | null = null;
  private uiRuns: number[][] | null = null;
  private uiRunsFor: unknown = null;
  /** a layer run's UI sprites, in draw order */
  private uiRunItems(run: number): number[] {
    if (!this.uiRuns || this.uiRunsFor !== this.uiPos) {
      const runs = this.layerStarts.length ? this.layerStarts : [{ z: 0, index: 0 }];
      this.uiRuns = runs.map(() => []);
      let r = 0;
      for (let i = 0; i < this.items.length; i++) {
        while (r + 1 < runs.length && runs[r + 1].index <= i) r++;
        if (this.uiPos?.has(this.items[i].obj)) this.uiRuns[r].push(i);
      }
      this.uiRunsFor = this.uiPos;
    }
    return this.uiRuns[run] ?? [];
  }

  /** scratch lists for one layer run: its candidates, then the two passes' */
  private candBuf = new Int32Array(4096);
  private passBuf = new Int32Array(4096);
  /** fills `candBuf` with the run's candidates in draw order; returns how many */
  private runCandidates(run: number, lo: number, hi: number): number {
    const ix = this.xIndex![run];
    const stamp = ++this.stampNo;
    const seen = this.seenStamp!;
    let out = this.candBuf, n = 0, last = -1, sorted = true;
    const rt = this.rt;
    const gstamp = this.gsetStamp, clusters = ix.clusters;
    const pickupsOn = !!this.pickupFx?.size;
    // Most clusters are off to one side of the view. What that test needs of
    // each (its group list, first and last x, widest reach) is packed side by
    // side, with the lists' summed state beside it, so the pass over thousands
    // of clusters reads a few flat arrays and opens only the ones in view.
    let pk = this.clusterPack.get(clusters);
    if (!pk) {
      const m = clusters.length;
      pk = { gset: new Int32Array(m), first: new Float64Array(m), last: new Float64Array(m), reach: new Float64Array(m) };
      for (let i = 0; i < m; i++) {
        const c = clusters[i], k = c.xs.length;
        pk.gset[i] = c.gset; pk.reach[i] = c.reach;
        // (an empty cluster fails the test as `b === 0` did)
        pk.first[i] = k ? c.xs[0] : Infinity; pk.last[i] = k ? c.xs[k - 1] : -Infinity;
      }
      this.clusterPack.set(clusters, pk);
    }
    if (this.gsStamp.length < this.gsets.length) {
      this.gsStamp = new Int32Array(this.gsets.length).fill(-1);
      this.gsFlags = new Uint8Array(this.gsets.length);
      this.gsDx = new Float64Array(this.gsets.length);
    }
    const gsStamp = this.gsStamp, gsFlags = this.gsFlags, gsDx = this.gsDx;
    const pGset = pk.gset, pFirst = pk.first, pLast = pk.last, pReach = pk.reach;
    for (let ci = 0; ci < clusters.length; ci++) {
      // (the list's summed state: groups no trigger moves add nothing to it;
      // already worked out this pass for most, so the call is only for the rest)
      let dx = 0, whole = false;
      if (rt) {
        const id = pGset[ci];
        if (gsStamp[id] !== gstamp) {
          const g = this.groupSet(rt, id);
          gsStamp[id] = gstamp; gsDx[id] = g.dx; gsFlags[id] = (g.hidden ? 1 : 0) | (g.whole ? 2 : 0);
        }
        const f = gsFlags[id];
        if (f & 1) continue;
        // turned or scaled: where its sprites are is no longer a plain shift
        whole = (f & 2) !== 0; dx = gsDx[id];
      }
      if (!whole) {
        const r = pReach[ci];
        if (pLast[ci] < lo - dx - r || pFirst[ci] > hi - dx + r) continue;
      }
      const c = clusters[ci];
      let a = 0, b = c.items.length;
      if (!whole) {
        const from = lo - dx - c.reach, to = hi - dx + c.reach;
        let l = 0, h = c.xs.length;
        while (l < h) { const m = (l + h) >> 1; if (c.xs[m] < from) l = m + 1; else h = m; }
        a = l; h = c.xs.length;
        while (l < h) { const m = (l + h) >> 1; if (c.xs[m] <= to) l = m + 1; else h = m; }
        b = l;
      }
      if (whole) {
        // Turned or scaled sprites are no plain shift from where they were
        // built, so each is put through the same scale, turn and move the draw
        // loop gives it (about its orbit centre, with its reach grown to match)
        // and dropped only if that lands clear of the view with room to spare.
        // Nested turns, and a pickup playing, are left to the draw loop.
        const g = this.gsets[c.gset];
        const test = g.turning < 2 && !pickupsOn && this.cullTurned;
        const sx = g.gsx, sy = g.gsy, scaled = sx !== 1 || sy !== 1;
        const big = Math.max(Math.abs(sx), Math.abs(sy)), grow = Math.max(1, big);
        const sa = g.sAng, sc0 = sa ? Math.cos(sa) : 1, ss0 = sa ? Math.sin(sa) : 0;
        const ca = g.rot ? Math.cos(g.rot) : 1, sn = g.rot ? Math.sin(g.rot) : 0;
        const xs = c.xs, ys = c.ys, rs = c.reaches, own = c.own;
        const pulse = this.audioPulse === null ? null
          : c.pulse ??= Uint8Array.from(c.items, (ii) => this.audioFlag[this.items[ii].obj] ?? 0);
        for (let k = a; k < b; k++) {
          // (a sprite beating with the music has its scale changed by the pulse: the draw loop's to place)
          if (test && !(pulse !== null && pulse[k] === 1)) {
            let x = xs[k], y = ys[k], r = rs[k] * grow + 2;
            if (scaled) {
              if (g.scaleOwn) r += own[k] * (big + 1);
              else if (!sa) { x = g.scx + (x - g.scx) * sx; y = g.scy + (y - g.scy) * sy; }
              else {
                const qx = x - g.scx, qy = y - g.scy;
                const u = (qx * sc0 + qy * ss0) * sx, v = (-qx * ss0 + qy * sc0) * sy;
                x = g.scx + u * sc0 - v * ss0; y = g.scy + u * ss0 + v * sc0;
              }
            }
            if (g.rot) x = g.rcx + (x - g.rcx) * ca - (y - g.rcy) * sn;
            x += dx;
            if (x + r < lo || x - r > hi) continue;
          }
          const ii = c.items[k]; seen[ii] = stamp; {
            if (n === out.length) { const g2 = new Int32Array(out.length * 2); g2.set(out); out = this.candBuf = g2; }
            if (ii < last) sorted = false;
            out[n++] = last = ii;
          }
        }
      } else {
        // The search used the cluster's widest reach; each sprite's own is
        // the same test the fixed sprites' buckets make. One wide sprite in a
        // cluster no longer drags in every small one within its reach (Grief
        // x 20000: 5,000 of 10,000 candidates a frame were off screen in x).
        const xs = c.xs, rs = c.reaches;
        for (let k = a; k < b; k++) {
          const x = xs[k] + dx, rr = rs[k];
          if (x + rr < lo || x - rr > hi) continue;
          const ii = c.items[k]; seen[ii] = stamp; {
            if (n === out.length) { const g = new Int32Array(out.length * 2); g.set(out); out = this.candBuf = g; }
            if (ii < last) sorted = false;
            out[n++] = last = ii;
          }
        }
      }
    }
    const b0 = Math.floor(lo / X_BUCKET), b1 = Math.floor(hi / X_BUCKET);
    for (let b = b0; b <= b1; b++) {
      const list = ix.buckets.get(b);
      if (!list) continue;
      for (let k = 0; k < list.length; k++) { const ii = list[k]; if (seen[ii] !== stamp) { seen[ii] = stamp; {
            if (n === out.length) { const g = new Int32Array(out.length * 2); g.set(out); out = this.candBuf = g; }
            if (ii < last) sorted = false;
            out[n++] = last = ii;
          } } }
    }
    // (a typed array sorts numerically, with no comparator calls)
    if (!sorted) out.subarray(0, n).sort();
    return n;
  }

  /**
   * Draw the object layers `zLo..zHi` (native z values: B5 −5 … B1 3, the
   * portal backs' 4, T1 5 … T4 11). The scene draws B5–B1 and 4, then the
   * player, then T1–T4, as the game's layer nodes stack; a screen shader
   * (`ShaderLayer`) takes a sub-range of them (see `shaderZRange`).
   */
  drawObjects(camX: number, viewW: number, playerX = camX, camY = 0, viewH = 320,
    zLo = -Infinity, zHi = Infinity, ui = false, cullY = false) {
    const r = this.renderer;
    const uiPos = this.uiPos;
    if (ui && !uiPos?.size) return;
    // gradient layers (2903) go in below the first layer run at or above
    // their own z; the rest after every object
    const grads = this.rt && !ui ? this.gradientsToDraw(this.rt) : [];
    let gi = 0;
    // an earlier range call drew what lies below this one
    while (gi < grads.length && grads[gi].z < zLo) gi++;
    const drawGradsBelow = (z: number) => {
      while (gi < grads.length && grads[gi].z <= z) this.drawGradient(grads[gi++].props, camX, camY, viewW, viewH);
    };
    const left = camX - viewW / 2, right = camX + viewW / 2;
    const bottom = camY - viewH / 2, top = camY + viewH / 2;
    // area effects in force, and each one's centre for this frame
    const areaFx = this.rt && this.rt.areaFx.length ? this.rt.areaFx : null;
    const areaCentres = areaFx?.map((a) => areaCentre(a, this.level, this.rt!, playerX, this.playerY,
      left, camY - viewH / 2, viewW, viewH));
    const rt = this.rt;
    // the enter effect in force (legacy triggers 22-28/55-59 fire as the
    // player passes them) — see gd/enterEffect.ts
    this.enterTrigs ??= enterTriggers(this.level.objects);
    // Sprites above or below the view are dropped before any other work. An
    // enter effect can still carry one in from off screen: the built-in ones
    // move it 100 units at most (`enterTransform`), so the early test leaves
    // 400 of room and is off altogether while an area effect or a custom
    // enter effect — which move by whatever the level says — can apply. The
    // exact test, on the sprite's final place, is just before the draw.
    this.customEnters ??= this.enterTrigs.some((e) => e.custom !== undefined);
    const yRoom = cullY && !ui && !areaFx && !this.customEnters ? 400 : -1;
    const pickups = this.pickupFx?.size ? this.pickupFx : null;
    const destroyed = this.destroyed?.size ? this.destroyed : null;
    const uiMap = uiPos?.size ? uiPos : null;
    // which objects are UI objects, as flags: set afresh when the placement map is a new one
    if (uiMap !== this.uiFlagFor) {
      for (const k of this.uiFlagKeys) this.uiFlag[k] = 0;
      this.uiFlagKeys = uiMap ? [...uiMap.keys()] : [];
      const top = this.uiFlagKeys.reduce((m, k) => Math.max(m, k), -1);
      if (top >= this.uiFlag.length) { const g = new Uint8Array(top + 1024); g.set(this.uiFlag); this.uiFlag = g; }
      for (const k of this.uiFlagKeys) this.uiFlag[k] = 1;
      this.uiFlagFor = uiMap;
    }
    const uiFlag = this.uiFlag;
    // In the UI pass a sprite's place is its place on screen, so an area
    // effect centred on a UI object is measured from that object's place on
    // screen too (both sit in the one UI layer, moved there together).
    if (ui && uiMap && areaFx && areaCentres) {
      for (let ai = 0; ai < areaFx.length; ai++) {
        const first = areaFx[ai].center > 0 ? this.firstOfGroup(areaFx[ai].center) : -1;
        const up = first >= 0 ? uiMap.get(first) : undefined;
        if (!up) continue;
        const co = this.level.objects[first];
        areaCentres[ai] = { x: areaCentres[ai].x + up.x - co.x, y: areaCentres[ai].y + up.y - co.y };
      }
    }
    // the effects in force per enter channel (key 343 on the object) and side
    const enterCache = new Map<number, ReturnType<typeof activeEnterEffects>>();
    const enterFor = (ch: number, enterSide: boolean) => {
      const key = ch * 2 + (enterSide ? 1 : 0);
      let c = enterCache.get(key);
      if (c === undefined) enterCache.set(key, c = activeEnterEffects(this.enterTrigs!, playerX, ch, enterSide));
      return c;
    };
    // `updateRotateAction` and `updateSyncedAnimation` both run off game time,
    // which is what `TriggerRuntime.time` already is.
    const t = rt ? rt.time : this.animTime;
    // a new attempt (the clock went back) starts every object on no side
    if (t < this.enterSidesT) this.enterSides.clear();
    this.enterSidesT = t;
    // Each z layer draws as two batches: the **blending** one (the objects whose
    // main colour channel blends additively) below the normal one — native
    // Geometrical Dominator 25%: the additive water wave 1050 sits in the B2
    // blending batch (z −340) under the B2 fills 976/1043 (z −320), so the
    // ramp's fill covers it. The split is per *object*, since that is what
    // goes into a `CCSpriteBatchNode` — see `assignPassChannels`. Glows go with
    // the first pass, as before.
    const runs = this.layerStarts.length ? this.layerStarts : [{ z: 0, index: 0 }];
    this.xIndex ??= this.buildXIndex(runs);
    this.gsetStamp++;
    const gsetOf = this.gsetOf!;
    let pi = 0;
    while (pi < this.particles.length && this.particles[pi].z < zLo) pi++;
    for (let run = 0; run < runs.length; run++) {
    if (runs[run].z < zLo || runs[run].z > zHi) continue;
    drawGradsBelow(runs[run].z);
    // a layer with particles but no objects of its own still goes in its place
    if (!ui) pi = this.drawParticlesUpTo(runs[run].z - 1, pi);
    let nVisible: number;
    if (ui) {
      const list = this.uiRunItems(run);
      if (list.length > this.candBuf.length) this.candBuf = new Int32Array(list.length * 2);
      this.candBuf.set(list);
      nVisible = list.length;
    } else nVisible = this.runCandidates(run, left - X_MARGIN, right + X_MARGIN);
    const visible = this.candBuf;
    // Split the run into its two passes once: blending sprites first, then
    // the rest (`passBuf` holds the first from the front and the second from
    // the back, reversed). Sprites that cannot be on screen drop out here.
    if (this.passBuf.length < nVisible) this.passBuf = new Int32Array(visible.length);
    const passBuf = this.passBuf;
    let nA = 0, nB = 0;
    for (let k = 0; k < nVisible; k++) {
      const ii = visible[k];
      const it = this.items[ii];
      if (yRoom >= 0 && it.groups.length === 0 && !pickups && !it.beast && !it.spin
        && (it.y - it.cull - yRoom > top || it.y + it.cull + yRoom < bottom)) continue;
      // a sprite under a toggled-off or faded-out group never draws
      const gset = rt && gsetOf[ii] ? this.groupSet(rt, gsetOf[ii]) : null;
      if (gset && gset.hidden) continue;
      // The pass loop's own early test for a sprite that is only moved (see
      // there), made here so one off screen costs nothing more. The x index
      // hands over everything within its margin and bucket: about half of a
      // dense level's candidates are off screen in x.
      if (!ui && !pickups && !it.beast && !it.animFrames && !it.outlineFrames && !it.spin
        && (!gset || (!gset.rot && gset.gsx === 1 && gset.gsy === 1))
        && (this.audioPulse === null || this.audioFlag[it.obj] !== 1)) {
        const qx = gset ? it.x + gset.dx : it.x;
        if (qx + it.cull < left || qx - it.cull > right) continue;
        if (yRoom >= 0 && gset) {
          const qy = it.y + gset.dy;
          if (qy - it.cull - yRoom > top || qy + it.cull + yRoom < bottom) continue;
        }
      }
      // (a glow is additive: first pass only — `pass === 0` here drew every
      // glow in both passes, twice as bright)
      const own = it.passOwner ?? it;
      const additive = it.glow ? true
        : (own.ch >= 0 ? this.liveRgba(own.ch, own).blend : own.blend) === "additive";
      if (additive) passBuf[nA++] = ii; else passBuf[nVisible - 1 - nB++] = ii;
    }
    for (let pass = 0; pass < 2; pass++) {
    const count = pass === 0 ? nA : nB;
    for (let k = 0; k < count; k++) {
      const ii = pass === 0 ? passBuf[k] : passBuf[nVisible - 1 - k];
      const it = this.items[ii];
      // Removed objects (including collected coins) no longer draw, apart
      // from a collectible that is still playing its pickup
      const pf = pickups?.get(it.obj);
      if (!pf && destroyed?.has(it.obj)) continue;
      if (this.layoutOnly && !this.layoutOnly.has(it.obj)) continue;
      // UI objects (3613) draw in their own pass, at their place on screen
      const up = uiMap !== null && uiFlag[it.obj] === 1 ? uiMap.get(it.obj) : undefined;
      if (ui ? !up : !!up) continue;
      // group transform first: a moved sprite has to be culled where it is now
      let dx = 0, dy = 0, alpha = 1;
      if (up) { const uo = this.objAt(it.obj); if (uo) { dx = up.x - uo.x; dy = up.y - uo.y; } }
      let rot = 0, spin = 0, gdx = 0, gdy = 0;
      let gsx = 1, gsy = 1, scx = 0, scy = 0, scaleOwn = true, sAng = 0, sMove = false;
      if (rt && it.groups.length) {
        if (up) {
          // (a UI object starts from its screen offset, so its sums are its own)
          let hidden = false;
          for (const g of it.groups) {
            const gs = groupState(rt, g);
            dx += gs.dx; dy += gs.dy; alpha *= gs.alpha;
            gdx += gs.dx; gdy += gs.dy;
            rot += gs.rot;
            spin += gs.spin;
            if (gs.sx !== 1 || gs.sy !== 1) {
              gsx *= gs.sx; gsy *= gs.sy;
              if (!gs.scaleOwn) { scx = gs.scx; scy = gs.scy; scaleOwn = false; sAng = gs.sAng ?? 0; }
              sMove = !!gs.sMove;
            }
            if (!gs.enabled) hidden = true;
          }
          if (hidden || alpha <= 0.001) continue;
        } else {
          const s = this.groupSet(rt, gsetOf[ii]);
          if (s.hidden) continue;
          dx = gdx = s.dx; dy = gdy = s.dy; alpha = s.alpha; rot = s.rot; spin = s.spin;
          gsx = s.gsx; gsy = s.gsy; scx = s.scx; scy = s.scy; scaleOwn = s.scaleOwn; sAng = s.sAng; sMove = s.sMove;
        }
      }
      if (pf) { dy += pf.dy; alpha *= pf.alpha; gsx *= pf.scale; gsy *= pf.scale; }
      // A sprite that is only *moved* (no rotate/scale trigger, no animation,
      // spin, beast pose or music pulse of its own) sits at `it.x + dx`, which
      // is exactly what the cull further down tests — so test it here, before
      // the rest of the work. Trigger-moved sprites are not in the x index, so
      // this is the only early exit they get.
      if (!rot && gsx === 1 && gsy === 1 && !it.beast && !it.animFrames && !it.outlineFrames
        && !it.spin && (this.audioPulse === null || this.audioFlag[it.obj] !== 1)) {
        const qx = it.x + dx;
        if (qx + it.cull < left || qx - it.cull > right) continue;
        if (yRoom >= 0 && !pf) {
          const qy = it.y + dy;
          if (qy - it.cull - yRoom > top || qy + it.cull + yRoom < bottom) continue;
        }
      }
      // A rotate trigger orbits the sprite about its group's centre — and the
      // collision world does exactly the same in `near`, so the art cannot end
      // up somewhere the hitbox is not.
      // an already-collected secret coin draws as its white outline instead
      const already = it.outline && this.collectedCoins?.has(it.obj);
      let frame = already ? it.outline! : it.frame;
      let iw = it.w, ih = it.h, ix = it.x, iy = it.y;
      let irot = it.rot;
      if (it.beast) {
        const st = this.beastState(it, t, rt);
        const bp = beastPose(it.beast, st, t, this.sheets.get(it.beast.anim.sheet ?? "fire")!.atlas);
        if (!bp) continue;
        frame = bp.frame; ix = bp.x; iy = bp.y; iw = bp.w; ih = bp.h; irot = bp.rot;
      }
      const animFrames = already ? it.outlineFrames : it.animFrames;
      if (animFrames) {
        // key 123 holds frame 1 until an animate trigger starts the loop
        let at = t;
        if (it.animWait) {
          let started = -1;
          if (rt) for (const g of it.groups) {
            const s0 = rt.animated.get(g);
            if (s0 !== undefined && s0 > started) started = s0;
          }
          // an untriggered key-123 object is hidden: the reset routine
          // (m1 0x201aa4) clears its trigger flag, sets +0x306 and hides it,
          // and only the Animate trigger shows it again (Dash x 15555's flash
          // drew a white dot the 2.2 playthrough does not have)
          if (it.animActive) started = activeOnlyStart(it.animActive, started, t);
          if (started < 0) continue;
          at = t - started - it.animT!.offset;
        }
        frame = animFrames[frameIndexAt(it.animT!, at) - 1];
        const kx = it.animKX!, ky = it.animKY!;
        iw = frame.w * kx;
        ih = frame.h * ky;
        const tox = frame.offsetX * kx * (it.flipX ? -1 : 1);
        const toy = frame.offsetY * ky * (it.flipY ? -1 : 1);
        const sc = Math.cos(irot), ss = Math.sin(irot);
        ix = it.animBaseX! + tox * sc - toy * ss;
        iy = it.animBaseY! + tox * ss + toy * sc;
      }
      // Continuous rotation (`gd/objectAnim.ts`). The game turns the whole
      // object, so a child sprite orbits the object's centre rather than
      // spinning about its own — the same transform the rotate trigger uses.
      // Saws are circles in the collision world, so nothing here can put the
      // art somewhere the hitbox is not.
      if (it.spin) {
        const a = -it.spin * DEG * t;
        const ca = Math.cos(a), sa = Math.sin(a);
        const px = ix - it.spinCX, py = iy - it.spinCY;
        ix = it.spinCX + px * ca - py * sa;
        iy = it.spinCY + px * sa + py * ca;
        irot += a;
      }
      // the music pulse scales the object about its own spot (`setRScale`)
      if (this.audioPulse !== null && this.audioFlag[it.obj] === 1) {
        const a = this.audioObjs.get(it.obj)!;
        const k = audioScaleFactor(a.range, this.audioPulse, a.ring);
        gsx *= k; gsy *= k;
      }
      // Scale trigger (2067): about the centre group, or the object's own spot
      if (gsx !== 1 || gsy !== 1) {
        const ob = this.objAt(it.obj);
        const ax = scaleOwn ? (ob?.x ?? ix) : scx, ay = scaleOwn ? (ob?.y ?? iy) : scy;
        // (Relative Rotation turns the axes; Only Move leaves the object's size)
        ({ x: ix, y: iy } = scalePoint(ix, iy, ax, ay, gsx, gsy, scaleOwn ? 0 : sAng));
        const [kw, kh] = sMove && !scaleOwn ? [1, 1] : scaleSize(gsx, gsy, scaleOwn ? 0 : sAng, irot);
        iw *= kw; ih *= kh;
      }
      if (rot && rt) {
        // (nested rotations included — `orbitGroups`; its moves replace the
        // groups' share of dx, dy)
        orbitGroupsInto(rt, it.groups, ix, iy);
        const o = ORBIT;
        ix = o.x; iy = o.y;
        dx += o.dx - gdx; dy += o.dy - gdy;
        if (this.turns(it.obj)) irot += o.face;
      }
      if (spin && this.turns(it.obj)) irot += spin;
      let x = ix + dx;
      const cull = it.cull * Math.max(1, Math.abs(gsx), Math.abs(gsy));
      if (x + cull < left || x - cull > right) continue;
      // Edge fade and enter effect (`PlayLayer::updateVisibility`): measured
      // from the *object's* position, and applied about it, so every sprite of
      // one object — children and glow included — moves as one.
      let edgeA = 1, ey = iy + dy, ew = iw, eh = ih;
      // an Area Tint (3010): toward channel `tintCh` by `tintK`
      let tintK = 0, tintCh = 0;
      // the custom enter tints (3021) in force, applied in list order
      let enterTints: EnterTint[] | null = null;
      const o = this.objAt(it.obj);
      // invisible blocks fade through their own rule (`updateInvisibleBlock`)
      if (o && it.invisibleHW === undefined && !ui) {
        const ox = o.x + dx;
        const fade = edgeFade(ox, left, right);
        // an object part-way through a custom effect keeps that side's list
        // until it is through (`updateVisibility` win 0x3afd27: the
        // object's enter / exit state before the screen centre)
        const sticky = this.enterSides.size ? this.enterSides.get(it.obj) : undefined;
        const enterSide = sticky === "enter" ? true : sticky === "exit" ? false : fade.right;
        const ch = it.enterCh ??= propInt(o.props, 343, 0);
        const eff = enterFor(ch, enterSide);
        const enterCode = eff.code;
        if (enterCode === CUSTOM_ENTER_CODE) {
          // no custom effect at all under Don't Enter (key 67)
          if (!propBool(o.props, P.DONT_ENTER)) {
            const ce = customEnter(eff.customs, ox, left, right, enterSide,
              (k) => areaRandom(it.obj, k), propBool(o.props, P.DONT_FADE));
            if (ce.active) this.enterSides.set(it.obj, enterSide ? "enter" : "exit");
            else if (sticky !== undefined && sticky === (enterSide ? "enter" : "exit")) this.enterSides.delete(it.obj);
            edgeA *= ce.opacity;
            if (ce.tints.length) enterTints = ce.tints;
            const oy = o.y + dy;
            if (ce.sx !== 1 || ce.sy !== 1) {
              x = ox + (x - ox) * ce.sx; ey = oy + (ey - oy) * ce.sy;
              ew *= ce.sx; eh *= ce.sy;
            }
            if (ce.rot !== 0) {
              const ar = -ce.rot * DEG, ca = Math.cos(ar), sa = Math.sin(ar);
              const px = x - ox, py = ey - oy;
              x = ox + px * ca - py * sa; ey = oy + px * sa + py * ca;
              irot += ar;
            }
            x += ce.dx; ey += ce.dy;
          }
        } else if (fade.t < 1 && enterCode !== NO_ENTER_CODE) {
          if (!propBool(o.props, P.DONT_FADE) && !skipsEdgeFade(o.id, enterCode, this.mainBlending(o))) edgeA = fade.t;
          if (!propBool(o.props, P.DONT_ENTER)) {
            const oy = o.y + dy;
            const e = enterTransform(enterCode, fade.t, oy > camY,
              ((it.obj * 2654435761) % 360) - 180);
            x = ox + (x - ox) * e.scale + e.dx;
            ey = oy + (ey - oy) * e.scale + e.dy;
            ew *= e.scale; eh *= e.scale;
          }
        }
      }
      let col = it.ch >= 0
        ? this.liveRgba(it.ch, it as unknown as Rgba)
        : (it as unknown as Rgba);
      // the item's own r/g/b already carry the shift; a live channel does not
      // `GameObject::colorForMode` (win 0x1a1f90): the channel's colour, then
      // every pulse on the object's groups (0x1a2001), and only then the
      // object's own HSV (0x1a2049) — so a shifted object bends the pulse too
      let pulsed = false;
      if (it.hsv && col !== (it as unknown as Rgba)) {
        if (rt && rt.pulses.length && it.groups.length && !it.glow) {
          col = groupPulsed(rt, it.groups, it.detail, col);
          pulsed = true;
        }
        col = this.hsvShift(col, it.hsv, it.hsvKey!);
      }
      if (enterTints) col = this.enterTint(col, enterTints, it.detail === true);
      // Area Tint (3010): toward the tint channel by (1 − v)·amount
      if (rt && rt.areaTints.length && o) {
        for (const a of rt.areaTints) {
          if (!it.groups.includes(a.target) || (a.detailOnly && !it.detail)) continue;
          const c = a.centerGroup === -1 ? { x: playerX, y: this.playerY }
            : a.centerGroup > 0 ? groupAnchor(this.level, rt, a.centerGroup) : null;
          if (!c) continue;
          let v = Math.hypot(o.x + dx - c.x, o.y + dy - c.y) / a.length;
          if (a.deadzone > 0) v = (v - a.deadzone) / (1 - a.deadzone);
          v = Math.min(1, Math.max(0, v));
          if (a.inbound) v = 1 - v;
          const ramp = a.dur > 0 ? Math.min(1, (rt.time - a.t0) / a.dur) : 1;
          const k = (1 - v) * a.amount * ramp;
          if (k > tintK) { tintK = Math.min(1, k); tintCh = a.tintCh; }
        }
      }
      // Area Move / Rotate / Scale / Fade (3006..3009): `processAreaEffects`
      // (win 0x2283e0) recomputes every object's offset from its distance to
      // the effect's centre each frame; the whole object — children and glow
      // included — moves, turns and grows about its own position.
      if (areaFx && o) {
        const ox = o.x + dx, oy = o.y + dy;
        let amx = 0, amy = 0, arot = 0, asx = 1, asy = 1, fadeV = 2, fadeA = 1;
        for (let ai = 0; ai < areaFx.length; ai++) {
          const a = areaFx[ai];
          if (!it.groups.includes(a.target)) continue;
          const c = areaCentres![ai];
          const { v, show } = areaValue(a, ox, oy, c.x, c.y, it.obj);
          if (a.kind === "fade") {
            // `setAreaOpacity` (win 0x198770): the nearest effect's value wins
            if (v < fadeV) { fadeV = v; fadeA = a.fromOpacity + v * (a.toOpacity - a.fromOpacity); }
            continue;
          }
          if (v >= 1) continue;
          const k = 1 - areaEased(a, v, show);
          if (a.kind === "move") {
            if (a.xy) {
              amx += k * (a.moveX + a.moveXVar * areaRandom(it.obj, 8));
              amy += k * (a.moveY + a.moveYVar * areaRandom(it.obj, 9));
            } else {
              let dist = a.moveDist + (a.moveDistVar ? a.moveDistVar * areaRandom(it.obj, 10) : 0);
              if (dist === 0) continue;
              let ux = 0, uy = 0;
              if (a.relative) {
                // away from the centre, fading in over `relativeFade` units of distance
                const rx = ox - c.x, ry = oy - c.y, len = Math.hypot(rx, ry);
                if (a.relativeFade > len) dist *= len / a.relativeFade;
                if (len > 0) { ux = rx / len; uy = ry / len; }
              } else {
                // key 231 is degrees with 0 pointing up... the game takes (angle − 90)° as the heading
                const ang = (a.moveAngle + a.moveAngleVar * areaRandom(it.obj, 11) - 90) * DEG;
                ux = Math.cos(ang); uy = Math.sin(ang);
              }
              amx += k * dist * ux; amy += k * dist * uy;
            }
          } else if (a.kind === "scale") {
            const sx = a.scaleX + a.scaleXVar * areaRandom(it.obj, 12);
            const sy = a.scaleY + a.scaleYVar * areaRandom(it.obj, 13);
            if (sx === 0 && sy === 0) continue;
            asx *= (sx - 1) * k + 1; asy *= (sy - 1) * k + 1;
          } else {
            arot += k * (a.rot + a.rotVar * areaRandom(it.obj, 14));
          }
        }
        if (fadeV <= 1) edgeA *= Math.min(1, Math.max(0, fadeA));
        if (asx !== 1 || asy !== 1) {
          x = ox + (x - ox) * asx; ey = oy + (ey - oy) * asy;
          ew *= asx; eh *= asy;
        }
        if (arot !== 0) {
          const ar = -arot * DEG, ca = Math.cos(ar), sa = Math.sin(ar);
          const px = x - ox, py = ey - oy;
          x = ox + px * ca - py * sa; ey = oy + px * sa + py * ca;
          irot += ar;
        }
        x += amx; ey += amy;
      }
      if (tintK > 0) {
        const tc = this.liveRgba(tintCh, WHITE);
        col = { ...col, r: col.r + (tc.r - col.r) * tintK, g: col.g + (tc.g - col.g) * tintK, b: col.b + (tc.b - col.b) * tintK };
      }
      if (it.glow === "bg") col = this.customGlowRgba();
      // The invisible objects are drawn through `updateInvisibleBlock`: nearly
      // transparent around the player, fading in toward the screen edges and
      // mixing toward the background colour once they are nearly solid.
      let invisibleA = 1;
      if (it.invisibleHW !== undefined) {
        const f = invisibleFade(x, it.invisibleHW, camX, viewW);
        invisibleA = it.glow ? f.glowOpacity : f.opacity;
        if (f.mix > 0 && !it.glow) {
          const bg = this.liveRgba(1000, this.bg);
          col = {
            ...col,
            r: col.r * f.mix + bg.r * (1 - f.mix),
            g: col.g * f.mix + bg.g * (1 - f.mix),
            b: col.b * f.mix + bg.b * (1 - f.mix),
          };
        }
      }
      // a pulse aimed at one of this object's groups lays over the channel
      if (!pulsed && rt && rt.pulses.length && it.groups.length && !it.glow) {
        col = groupPulsed(rt, it.groups, it.detail, col);
      }
      if (edgeA <= 0 || ew === 0) continue;
      if (this.fxWatch !== null && o && !it.glow && this.fxWatch.has(it.obj)) {
        let p = this.fxPose.get(it.obj);
        if (!p) this.fxPose.set(it.obj, p = { x: 0, y: 0, a: 0, kx: 1, ky: 1, stamp: -1, main: false });
        // the object's own sprite speaks for it; any other only until that one is drawn
        if (p.stamp !== this.fxFrame || (it.main === true && !p.main)) {
          p.x = x - (it.x - o.x); p.y = ey - (it.y - o.y);
          p.a = col.a * alpha * invisibleA * edgeA;
          p.kx = it.w ? Math.abs(ew / it.w) : 1; p.ky = it.h ? Math.abs(eh / it.h) : 1;
          p.stamp = this.fxFrame; p.main = it.main === true;
        }
      }
      this.captureDraws?.push({
        obj: it.obj, id: o?.id ?? -1, main: it.main === true, detail: it.detail, glow: it.glow ?? "",
        x, y: ey, w: ew, h: eh, rot: irot, flipX: it.flipX, flipY: it.flipY, skew: it.mat !== undefined,
        r: col.r, g: col.g, b: col.b, a: col.a * alpha * invisibleA * edgeA, blend: col.blend, ch: it.ch,
      });
      if (cullY && !ui) {
        // the same reach the x test uses, grown with whatever scaled the sprite
        const reach = cull * Math.max(1, iw ? Math.abs(ew / iw) : 1, ih ? Math.abs(eh / ih) : 1);
        if (ey - reach > top || ey + reach < bottom) continue;
      }
      let mat = it.mat;
      if (mat && irot !== it.rot) {
        const c = Math.cos(irot - it.rot), sn = Math.sin(irot - it.rot);
        mat = [c * mat[0] - sn * mat[1], sn * mat[0] + c * mat[1], c * mat[2] - sn * mat[3], sn * mat[2] + c * mat[3]];
      }
      r.draw(it.tex, it.texW, it.texH, frame, x, ey, ew, eh, irot,
        col.r, col.g, col.b, col.a * alpha * invisibleA * edgeA,
        col.blend === "additive" ? "spriteAdd" : col.blend, it.flipX, it.flipY, mat, it.vmod);
    }
    }
    if (!ui) pi = this.drawParticlesUpTo(runs[run].z, pi);
    }
    if (!ui) this.drawParticlesUpTo(zHi, pi);
    drawGradsBelow(zHi);
    this.drawCounters(left, right);
  }

  /**
   * Draw a detached secret-coin pickup through the current world camera. The
   * caller owns lifetime/order; this deliberately ignores source-object removal
   * and subsequent group transforms. Uses atlas trim offsets; texture rotation
   * remains renderer-owned.
   */
  drawCoinPickup(state: CoinPickup) {
    const pose = coinPickupPose(state);
    if (pose.alpha <= 0) return;
    const sheet = this.sheets.get("game02");
    const name = `secretCoin_${pose.outline ? "b_" : ""}01_${String(pose.frame).padStart(3, "0")}.png`;
    const frame = sheet?.atlas.get(name);
    if (!sheet || !frame) return;
    const k = HD * pose.scale;
    this.renderer.draw(sheet.tex, sheet.texW, sheet.texH, frame,
      pose.x + frame.offsetX * k, pose.y + frame.offsetY * k,
      frame.w * k, frame.h * k, 0, 1, 1, 1, pose.alpha, "normal");
  }

  /**
   * The z each gradient layer (key 202) sits under. `triggerGradientCommand`
   * (m1 0x10e12c) parents layer 3..12 (B5, B4, B3, B2, B1, P, T1..T4) into the
   * object layer just below that layer's batch; 1/2 (BG, MG) are behind every
   * object, 13..15 (G, UI, Max) in front of them all.
   */
  private static readonly GRADIENT_Z: Record<number, number> = {
    1: -Infinity, 2: -Infinity, 3: -5, 4: -3, 5: -1, 6: 1, 7: 3, 8: 4, 9: 5, 10: 7, 11: 9, 12: 11,
    13: Infinity, 14: Infinity, 15: Infinity,
  };

  private gradientsToDraw(rt: TriggerRuntime): { z: number; props: Map<number, string> }[] {
    const out: { z: number; props: Map<number, string> }[] = [];
    for (const props of rt.gradients.values()) {
      out.push({ z: LevelScene.GRADIENT_Z[propInt(props, 202, 1)] ?? -Infinity, props });
    }
    return out.sort((a, b) => a.z - b.z);
  }

  private objectsOfGroup(group: number): number[] | undefined {
    if (!this.groupObjects) {
      this.groupObjects = new Map();
      this.level.objects.forEach((o, i) => {
        for (const g of parseGroups(o)) {
          const l = this.groupObjects!.get(g);
          if (l) l.push(i); else this.groupObjects!.set(g, [i]);
        }
      });
    }
    return this.groupObjects.get(group);
  }
  /** the index of a group's first object, or -1 */
  private firstOfGroup(group: number): number {
    return this.objectsOfGroup(group)?.[0] ?? -1;
  }

  /** the one object of a group at its current (trigger-moved) place, or null */
  private groupAnchor(group: number): { x: number; y: number } | null {
    if (group <= 0) return null;
    const list = this.objectsOfGroup(group);
    // `updateGradientLayers` only uses a group holding exactly one object
    if (!list || list.length !== 1) return null;
    const o = this.level.objects[list[0]];
    let x = o.x, y = o.y;
    if (this.rt) for (const g of parseGroups(o)) { const gs = groupState(this.rt, g); x += gs.dx; y += gs.dy; }
    return { x, y };
  }

  /**
   * One gradient layer (`updateGradientLayers` m1 0x10e7c0), edge mode: a
   * rect whose left/right/bottom/top come from the single objects of groups
   * 205/206/204/203, each side the view edge ±20 when unset; coloured as a
   * cocos `CCLayerGradient` (compressed interpolation) from the base channel
   * (key 21) to the detail channel (key 22) along (cos −θ, sin −θ), θ the
   * trigger's rotation. Blending (key 174): 1 additive; 0 normal; 2/3
   * (multiply/invert) are drawn normal — APPROXIMATION A44.
   */
  private drawGradient(props: Map<number, string>, camX: number, camY: number, viewW: number, viewH: number) {
    const r = this.renderer;
    // each end's colour goes through the trigger's own HSV for that slot:
    // `updateGradientLayers` (win 0x21fe00) transforms the base channel's
    // colour by the base colour's HSV (0x2201bb -> 0x220229) and the detail
    // channel's by the detail colour's (0x220242 -> 0x2202ad)
    const tone = (ch: number, baseAlpha: number, hsv: { hsv: HSV; key: string } | undefined) => {
      let c = this.liveRgba(ch, this.boundChannel(ch) ?? WHITE);
      if (hsv) c = this.hsvShift(c, hsv.hsv, hsv.key);
      return { r: c.r, g: c.g, b: c.b, a: c.a * baseAlpha };
    };
    let alpha = 1;
    if (this.rt) for (const g of parseGroups({ id: 2903, x: 0, y: 0, props })) alpha *= groupState(this.rt, g).alpha;
    const S = tone(propInt(props, P.MAIN_COLOR, 0), alpha, gradientHsv(props, false));
    const E = tone(propInt(props, P.SECONDARY_COLOR, 0), alpha, gradientHsv(props, true));
    if (S.a <= 0 && E.a <= 0) return;
    const q = gradientCorners(props, {
      x0: camX - viewW / 2 - 20, x1: camX + viewW / 2 + 20, y0: camY - viewH / 2 - 20, y1: camY + viewH / 2 + 20,
    }, (g) => this.groupAnchor(g));
    if (!q) return;
    const th = (-propFloat(props, P.ROTATION, 0) * Math.PI) / 180;
    let ux = Math.cos(th), uy = Math.sin(th);
    const c = Math.SQRT2, h2 = 1 / (Math.abs(ux) + Math.abs(uy));
    ux *= h2 * c; uy *= h2 * c;
    const mix = (k: number) => ({
      r: E.r + (S.r - E.r) * k, g: E.g + (S.g - E.g) * k, b: E.b + (S.b - E.b) * k, a: E.a + (S.a - E.a) * k,
    });
    const bl = mix((c + ux + uy) / (2 * c)), br = mix((c - ux + uy) / (2 * c));
    const tl = mix((c + ux - uy) / (2 * c)), tr = mix((c - ux - uy) / (2 * c));
    if (!this.whiteTex) {
      const cv = document.createElement("canvas");
      cv.width = cv.height = 2;
      const g = cv.getContext("2d")!;
      g.fillStyle = "#fff"; g.fillRect(0, 0, 2, 2);
      this.whiteTex = createTexture(r.ctx, cv);
    }
    const blend: BlendMode = propInt(props, 174, 0) === 1 ? "additive" : "normal";
    r.drawColorQuad(this.whiteTex, 0.5, 0.5, blend, [
      { ...q.tl, ...tl }, { ...q.tr, ...tr }, { ...q.br, ...br }, { ...q.bl, ...bl },
    ]);
  }

  /**
   * The item-counter labels (1615). Laid out with the same centred-on-position
   * rule as a text object, but from the live item count, so the digits change
   * and the string re-centres as the count grows.
   *
   * APPROXIMATION: drawn after every sprite rather than inside the object's own
   * z layer. There is one label in the 22 levels and it sits on a decoration
   * panel with nothing in front of it, so the order is not observable here.
   */
  private drawCounters(left: number, right: number) {
    const font = this.font;
    if (!font || !this.counters.length) return;
    const r = this.renderer;
    const rt = this.rt;
    for (const c of this.counters) {
      if (this.destroyed?.has(c.obj)) continue;
      let dx = 0, dy = 0, alpha = 1;
      if (rt && c.groups.length) {
        let hidden = false;
        for (const g of c.groups) {
          const gs = groupState(rt, g);
          dx += gs.dx; dy += gs.dy; alpha *= gs.alpha;
          if (!gs.enabled) hidden = true;
        }
        if (hidden || alpha <= 0.001) continue;
      }
      const cx = c.x + dx;
      if (cx + 120 < left || cx - 120 > right) continue;
      const text = rt ? counterText(rt, c) : "0";
      const col = c.col.ch >= 0 ? this.liveRgba(c.col.ch, c.col) : c.col;
      const cos = Math.cos(c.rot), sin = Math.sin(c.rot);
      const width = (font.measure(text) + [...text].length * c.kern) * c.scale;
      const lineH = font.font.lineHeight * c.scale;
      let penX = c.align === 1 ? 0 : c.align === 2 ? -width : -width / 2;
      const baseY = -lineH / 2;
      let prev = -1;
      for (const ch of text) {
        const id = ch.codePointAt(0)!;
        const gl = font.font.glyphs.get(id);
        if (!gl) { prev = id; continue; }
        if (prev >= 0) penX += (font.font.kernings.get(`${prev},${id}`) ?? 0) * c.scale;
        penX += c.kern * c.scale;
        if (gl.w > 0 && gl.h > 0) {
          const w = gl.w * c.scale, h = gl.h * c.scale;
          const lx = penX + gl.xoffset * c.scale + w / 2;
          // (as text objects: `commonHeight - yoffset - h/2`, centred)
          const ly = baseY + (font.font.lineHeight - gl.yoffset - gl.h) * c.scale + h / 2;
          r.draw(font.tex, font.font.scaleW, font.font.scaleH,
            { x: gl.x, y: gl.y, w: gl.w, h: gl.h, rotated: false,
              offsetX: 0, offsetY: 0, sourceW: gl.w, sourceH: gl.h },
            cx + lx * cos - ly * sin, c.y + dy + lx * sin + ly * cos,
            w, h, c.rot, col.r, col.g, col.b, col.a * alpha, col.blend, false, false);
        }
        penX += gl.xadvance * c.scale;
        prev = id;
      }
    }
  }

  /**
   * The tinted glow colour (`gd/glow.ts`): the live background colour through
   * `CUSTOM_GLOW_HSV`, still additive.
   */
  private customGlowRgba(): Rgba {
    const bg = this.liveRgba(1000, this.bg);
    const c = transformColor({ r: bg.r * 255, g: bg.g * 255, b: bg.b * 255 }, CUSTOM_GLOW_HSV);
    return { r: c.r / 255, g: c.g / 255, b: c.b / 255, a: 1, blend: "additive", ch: -1 };
  }

  /**
   * The ground, and in the flying modes and duals the ceiling too. `floor` is
   * the world y of the ground's top edge (0 for the level floor); `ceiling`,
   * when given, is where the mirrored top ground hangs from — the band edges
   * `changeGameMode` / `updateDualGround` move the two ground layers to.
   */
  drawGround(camX: number, camY: number, viewW: number, viewH = VIEW_H, floor = 0, ceiling?: number) {
    const gSwap = this.rt?.groundIndex != null ? this.groundTexes.get(this.rt.groundIndex) : undefined;
    const groundTex = gSwap ? gSwap[0] : this.groundTex, ground2Tex = gSwap ? gSwap[1] : this.ground2Tex;
    const r = this.renderer;
    const t = groundTex.frame.w * HD;
    // `GJGroundLayer::loadGroundSprites` (m1 0x51508c): ground 1's tiles hang
    // from y −(128 − h) (init m1 0x514c94: 128 less the art's height), so art
    // shorter than 128 points is bottom-aligned 128 below the floor; ground 2
    // (`_2`, channel 1009) hangs from the floor itself, over ground 1. The port
    // drew every ground as a square tile, stretching grounds 8/9/12 (L20/19/21),
    // and never drew ground 2 (Dash's orange lava at 1 %, 2.2 playthrough).
    const h1 = groundTex.frame.h * HD;
    const drop1 = Math.max(0, 128 - h1);
    const g2 = ground2Tex;
    const g2c = g2 ? { ...this.liveRgba(1009, this.ground), blend: "normal" as BlendMode } : null;
    const left = camX - viewW / 2, right = camX + viewW / 2;
    const bottom = camY - viewH / 2, top = camY + viewH / 2;
    // The ground is never drawn additively: a channel's blending flag only
    // picks an object batch, and the ground sprites are not in one. Hexagon
    // Force 21% (4K 2.2 recording, YouTube 2htgtTtviZw): its colour trigger
    // leaves 1001 dark purple *with* blending, and the ball band's floor and
    // ceiling are solid dark strips — added onto the orange they vanished.
    const gc = { ...this.liveRgba(1001, this.ground), blend: "normal" as BlendMode };
    const x0 = left - (((left % t) + t) % t);
    const lc = this.liveRgba(1002, this.lineCol);
    const line = (y: number, flip: boolean) => {
      if (!this.lineFrame || !this.lineSheet) return;
      // The native line is the sprite at 1.5x in both directions: 14 px tall at 2x
      // on the 1768-wide captures (native-hud, native-level-select) = 2.26 units,
      // and 666 wide, overhanging the 570-unit screen so its fade reaches the
      // edges. A wider window stretches it to cover.
      const sc = Math.max(1.5, (viewW + 8) / (this.lineFrame.w * HD));
      const h = this.lineFrame.h * HD * sc;
      r.draw(this.lineSheet.tex, this.lineSheet.texW, this.lineSheet.texH, this.lineFrame,
        camX, flip ? y - h / 2 : y + h / 2, this.lineFrame.w * HD * sc, h, 0,
        lc.r, lc.g, lc.b, lc.a, lc.blend, false, flip);
    };
    if (floor > bottom - h1 - drop1) {
      for (let x = x0; x < right + t; x += t) {
        for (let y = floor - drop1; y > bottom - h1; y -= h1) {
          r.draw(groundTex.tex, groundTex.texW, groundTex.texH, groundTex.frame,
            x + t / 2, y - h1 / 2, t, h1, 0, gc.r, gc.g, gc.b, gc.a, gc.blend);
        }
        if (g2 && g2c) {
          const h2 = g2.frame.h * HD;
          r.draw(g2.tex, g2.texW, g2.texH, g2.frame, x + t / 2, floor - h2 / 2, t, h2, 0,
            g2c.r, g2c.g, g2c.b, g2c.a, g2c.blend);
        }
      }
      line(floor, false);
    }
    if (ceiling !== undefined && ceiling < top + h1 + drop1) {
      for (let x = x0; x < right + t; x += t) {
        for (let y = ceiling + drop1; y < top + h1; y += h1) {
          r.draw(groundTex.tex, groundTex.texW, groundTex.texH, groundTex.frame,
            x + t / 2, y + h1 / 2, t, h1, 0, gc.r, gc.g, gc.b, gc.a, gc.blend, false, true);
        }
        if (g2 && g2c) {
          const h2 = g2.frame.h * HD;
          r.draw(g2.tex, g2.texW, g2.texH, g2.frame, x + t / 2, ceiling + h2 / 2, t, h2, 0,
            g2c.r, g2c.g, g2c.b, g2c.a, g2c.blend, false, true);
        }
      }
      line(ceiling, true);
    }
  }
}

/** one custom particle object (2065) and, while in view, its system */
interface CustomParticle {
  obj: number;
  z: number;
  /** a custom particle object's own settings; a plist particle object has none */
  struct?: ParticleStruct;
  /** set for 1586 / 1700 (`gd/particleObjects.ts`): the plist's system, coloured by `claimParticle`'s rule */
  plist?: PlistParticleObject;
  /** the loose texture a plist system draws with, in place of a particle sheet frame */
  loose?: Tex;
  cfg: ParticleConfig;
  grouped: boolean;
  groups: number[];
  quick: boolean;
  /** key 123: an Animate trigger restarts the system */
  animate: boolean;
  /** key 214: an Animate trigger that fires while the system is off screen is dropped (win 0x1a4b82) */
  activeOnly?: boolean;
  /** a copy a Spawn Particle trigger (3608) made: fixed in place, dropped when spent */
  oneShot?: { x: number; y: number };
  /** the latest Animate fire on its groups already taken, and one not yet run */
  seen: number;
  pending: boolean;
  useColor: boolean;
  uniform: boolean;
  mainCh: number;
  secCh: number;
  mainHsv?: { hsv: HSV; key: string };
  secHsv?: { hsv: HSV; key: string };
  e: CCEmitter | null;
}

/** an object's HSV for one colour slot, when it is switched on and changes anything */
function slotHsv(props: Map<number, string>, on: number, key: number): { hsv: HSV; key: string } | undefined {
  if (!propBool(props, on)) return undefined;
  const k = props.get(key);
  if (!k) return undefined;
  const hsv = parseHSV(k);
  return isNoHSV(hsv) ? undefined : { hsv, key: k };
}

/**
 * A grouped particle object's node scale: the object's own per axis (keys
 * 128/129, else key 32 for both — the loader's fallback, win 0x19dc25).
 */
/** `col` (0..1) under every live pulse on `groups`; `col` itself when none reaches it */
export function groupPulsed<T extends { r: number; g: number; b: number }>(
  rt: TriggerRuntime, groups: number[], detail: boolean | undefined, col: T,
): T {
  const c = { r: col.r * 255, g: col.g * 255, b: col.b * 255 };
  const p = applyGroupPulses(rt, groups, detail === true, c);
  return p === c ? col : { ...col, r: p.r / 255, g: p.g / 255, b: p.b / 255 };
}

/** the HSV a gradient trigger (2903) puts on its base (keys 41/43) or detail (42/44) end, if any */
export function gradientHsv(props: Map<number, string>, detail: boolean): { hsv: HSV; key: string } | undefined {
  return detail ? slotHsv(props, P.SECONDARY_HSV_ENABLED, P.SECONDARY_HSV) : slotHsv(props, P.MAIN_HSV_ENABLED, P.MAIN_HSV);
}

export function particleObjectScale(props: Map<number, string>): [number, number] {
  const s = propFloat(props, P.SCALE, 1) || 1;
  const sx = props.has(128) ? propFloat(props, 128, 0) : 0;
  const sy = props.has(129) ? propFloat(props, 129, 0) : 0;
  return sx === 0 && sy === 0 ? [s, s] : [sx || 1, sy || 1];
}

/**
 * Where a monster's part (or its glow, or 918's extra child) is this frame:
 * the part's pose from `beastPart`, placed the way `emit` places a sprite,
 * with the frame it shows now — the part's own texture swaps frame by frame
 * where the AnimDesc says so, and a swapping glow follows it. A part the
 * frame leaves out is hidden, its glow with it. A glow that does not take
 * its part's scale (918) keeps the scale it was set up with.
 */
function beastPose(
  b: NonNullable<DrawItem["beast"]>, st: BeastState, t: number, atlas: Map<string, SpriteFrame>,
): { frame: SpriteFrame; x: number; y: number; w: number; h: number; rot: number } | null {
  const q = beastPart(b.anim, st, b.tag, t);
  if (!q) return null;
  const name = b.kind === "part" ? q.frame
    : b.kind === "extra" ? b.anim.extra!.frame
    : b.glow!.swaps ? q.frame.replace(/_001\.png$/, "_glow_001.png") : b.glow!.frame;
  const frame = atlas.get(name);
  if (!frame) return null;
  const sx = b.kind === "glow" && !b.anim.followScale ? b.glow!.sx : q.sx;
  const sy = b.kind === "glow" && !b.anim.followScale ? b.glow!.sy : q.sy;
  const lx = q.x * b.fx * b.scale, ly = q.y * b.fy * b.scale;
  const cos = Math.cos(b.rot), sin = Math.sin(b.rot);
  let x = b.objX + lx * cos - ly * sin;
  let y = b.objY + lx * sin + ly * cos;
  const kx = HD * b.scale * sx, ky = HD * b.scale * sy;
  const rot = b.rot - q.rot * DEG * b.fx * b.fy;
  const fxs = (b.fx < 0) !== q.flipX ? -1 : 1, fys = (b.fy < 0) !== q.flipY ? -1 : 1;
  const tox = frame.offsetX * kx * fxs, toy = frame.offsetY * ky * fys;
  const sc = Math.cos(rot), ss = Math.sin(rot);
  x += tox * sc - toy * ss;
  y += tox * ss + toy * sc;
  return { frame, x, y, w: frame.w * kx, h: frame.h * ky, rot };
}
