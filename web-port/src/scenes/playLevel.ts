// M3 + M4: playable level — all 8 gamemodes, portals/orbs/pads, collision,
// death/retry and a progress bar.
import { levelLabel, track } from "../analytics.ts";
import { uiPlacement } from "../gd/uiObjects.ts";
import { SceneFade } from "../engine/transition.ts";
import { Renderer } from "../engine/renderer.ts";
import { createTexture, loadAtlas, loadImage, imgW, imgH, setRepeatWrap, type SpriteFrame } from "../engine/atlas.ts";
import { LevelScene, HD, headerFloat } from "./levelScene.ts";
import { CollisionWorld, PLAYER_INNER_HALF } from "../game/collision.ts";
import { cheating, CPS_CLICK_COLORS, gameSpeed, gigaHack, Macro, StepInputQueue } from "../gd/gigahack.ts";
import { gigaHackOpen, gigaHackToast, setGigaHackActionHandler } from "../ui/gigaHackMenu.ts";
import {
  advanceFixedSteps, applyPortalsBefore, applySmartStart, chosenStartPos, cloneSim, createSim, restoreSim, smartStart, startPositions, type StartPos, debugFlags, MAX_FRAME, resetSim, simPress, simStep, timeWarpSteps, STEP,
  type SimEffect, type SimState,
} from "../game/sim.ts";
import { CheckpointStack } from "../gd/checkpoints.ts";
import * as save from "../gd/save.ts";
import { showBugReport } from "../bugReport.ts";
import { showUpdates } from "../updates.ts";
import { PendingCoins } from "../gd/pendingCoins.ts";
import { savedSongUrl } from "../gd/savedLevels.ts";
import { createCoinPickup, stepCoinPickup, coinPickupPose, type CoinPickup } from "../gd/coinPickup.ts";
import { createDashArt, stepDashArt, dashArtSprites, nativeDashSpeed,
  type DashArtPlayer, type DashArtState } from "../gd/dashArt.ts";
import { ICON_TABS, iconFrames, playerColor, clampIcon, PLAYER_COLORS, playerGlow } from "../gd/icons.ts";
import { IconSheets } from "../gd/iconSheets.ts";
import { additiveQuad, type CCEmitter } from "../engine/ccparticles.ts";
import type { MotionStreak } from "../engine/streak.ts";
import {
  PlayerEffects, EffectPool, loadEffectLibrary, particleColors, deathExplosion, deathVehicleScale,
  DEATH_WAVES, DEATH_FRAME_DELAY, DEATH_FRAME_DELAY_VAR, DEATH_SCALE, DEATH_SCALE_VAR,
  DEATH_ROTATION_VAR, DEATH_LAST_FRAME, GLITTER_MODES, glitterEmitter, objectEmitter, oneShot, placeObjectEmitter, orbWaveColor, orbWaveFrom,
  ORB_WAVE_TO, ORB_WAVE_DURATION, speedEffectFor, Shake, DEATH_SHAKE, type WaveTrail, waveTrailHalfWidths,
  CameraShake,
} from "../gd/effects.ts";
import {
  NEW_BEST_FRAME, NEW_BEST_LABEL_SCALE, NEW_BEST_LABEL_Y, NEW_BEST_Y,
  deathPercent, newBestLabel, newBestScale, shouldShowNewBest,
} from "../gd/newBest.ts";
import { circleWaveAt, LEVEL_TIMESTAMP, progressPercent, type CircleWaveSpec } from "../gd/levelEnd.ts";
import { OBJECT_DEFS } from "../gd/objects.ts";
import { onlineProgress, recordOnlineProgress } from "../gd/onlineProgress.ts";
import { awardOrbs, mainLevelOrbs, onlineLevelOrbs } from "../gd/currency.ts";
import { starsFor } from "../gd/levels.ts";
import { RunRecorder, submitRun } from "../gd/account.ts";
import { P, propBool, propFloat } from "../gd/props.ts";
import { ROBOT_HOLD_MAX } from "../gd/gamemodes.ts";
import { SPEEDS, PLAYER_SIZE, MINI_SCALE, gravitySign, hitboxScale } from "../gd/physics.ts";
import { SPIDER_SIZE } from "../gd/interactives.ts";
import { setGamemode, type Gamemode, type PlayerState } from "../gd/gamemodes.ts";
import { isTrigger, movableGroups, resolveColor as channelColor } from "../gd/triggers.ts";

/** a colour channel as plain 0-255 rgb, for the effects that take one */
function channelRgb(
  rt: Parameters<typeof channelColor>[0], ch: number,
): [number, number, number] {
  const c = channelColor(rt, ch);
  return [c.r, c.g, c.b];
}
import { AudioEngine } from "../engine/audio.ts";
import { RELAY } from "../gd/online.ts";
import { sfxSources, songSources } from "../gd/audioPaths.ts";
import { activeNongs, jukeboxSongId, levelAudio, sfxKey, type NongPlay } from "../gd/jukebox.ts";
import { closeJukebox, jukeboxButton, jukeboxOpen, openJukebox, type JukeEntry } from "../ui/jukeboxPopup.ts";
import { AudioEffects, newPulse, stepPulse } from "../gd/audioPulse.ts";
import { AUDIO_STRINGS } from "../gd/audioStrings.ts";
import { LoadedFont } from "../engine/bmfont.ts";
import {
  currentPercent, currentPercentInt, drawHud, hudGeometry, PAUSE_SIZE_MULT, type HudSettings,
} from "../ui/gameplayHud.ts";
import { UiSprites, contentSize, drawNineSlice, drawUiSprite, type UiFrame } from "../ui/sprites.ts";
import { MenuHost, toDesignSpace } from "../ui/controls.ts";
import { TogglePopup } from "../ui/optionsOverlay.ts";
import {
  DROP_DIM_OPACITY, DROP_DURATION, GAME_OPTIONS, GAME_OPTIONS_Y_OFFSET,
  SLIDER_BAR, SLIDER_GROOVE, SLIDER_THUMB, SLIDER_THUMB_SEL, drawLabel, dropDownLayout,
} from "../ui/optionsMenu.ts";
import { VolumeSliders } from "../ui/volumeSliders.ts";
import { drawDropDownPanel } from "../ui/optionsOverlay.ts";
import {
  COIN_BLANK_FRAME, COIN_FILLED_FRAME, COMPLETE_FRAME, END_LEVEL_FRAMES,
  END_LEVEL_HEIGHT, END_LEVEL_Y_NUDGE, MENU_FRAME, PRACTICE_COMPLETE_FRAME,
  RESTART_CHECKPOINT_FRAME, REPLAY_FRAME, drawEndLevel, endLevelLayout,
  randomEndText, type EndLevelStats,
} from "../ui/endLevelMenu.ts";
import {
  DIM_COLOR, DIM_OPACITY, GEAR_SCALE, NAME_SCALE, PANEL_OPACITY, PAUSE_FRAMES,
  PRACTICE_OFF_FRAME, ROW_PADDING, SLIDER_LABEL_DY, SLIDER_LABEL_SCALE, SLIDER_SCALE,
  drawPauseBar, pauseLayout, pauseRow, showPracticeHint,
} from "../ui/pauseMenu.ts";
import { gameplaySfx, musicUrl, SFX } from "../gd/audio-map.ts";
import { COINS_PER_LEVEL, LEVELS } from "../gd/levels.ts";
import { BACK_LIMB_TINT } from "../gd/anim.ts";
import { actionForKey } from "../gd/keybinds.ts";
import { animFrame, createAnimPlayer, kickAnim, limbAnimRate, stepAnim, type LimbMode } from "../gd/player-anim.ts";
import {
  CAMERA_LEAD, CAM_MIN_Y, GD_Y_OFFSET, VIEW_H, cameraBottomTarget, cameraLeftFor, followRate, dualCameraBottom, resolveView, setLevelHeightCap, maxGameplayY,
} from "../gd/camera.ts";
import { toWorld } from "../game/frame.ts";
import {
  CAMERA_SETTLE_DURATION, CAMERA_SETTLE_EASING, CAMERA_SETTLE_RATE, COMPLETE_SHAKE_STRENGTH,
  BANNER_DY, clampCameraLeft, endPortalY,
} from "../gd/levelEnd.ts";
import { EndSequence } from "../gd/endSequence.ts";
import { GhostTrail, ghostIcon, type GhostPose } from "../gd/ghostTrail.ts";
import { easedValue } from "../gd/easing.ts";
import { groupAnchor, moveWithCamera, proximityVolume, type SongRequest, type Trigger } from "../gd/triggers.ts";
import { scaledBandEdge, stepViewStaticPair } from "../gd/camera.ts";
import type { CustomLevel } from "../gd/gmd.ts";
import {
  createEndViewTextures, drawEndFlash, drawEndGhosts, drawEndPortal, drawEndScreen, drawEndWorld,
  drawWave,
} from "./levelEndView.ts";
import { ASSET, BASE } from "../assetBase.ts";

/** solid objects' debug colour (`updateDebugDraw`, win 0x210800: 0x1406242b0) */
const SOLID = [0, 0.25, 1] as const;
/** the debug boxes turn with a spinning cube or ball (radians CCW; the state is CW degrees) */
/**
 * The half-size of the box a hazard kills the player with, as the sim sizes
 * it (`sim.ts` \`modeHalf\` / \`half\`): the wave's is a quarter of the cube's
 * and the spider's is 27 — a wave drew as a full cube box before.
 */
function hitboxHalf(p: { mode: string; mini: boolean }): number {
  const k = p.mini ? MINI_SCALE : 1;
  return (PLAYER_SIZE / 2) * k * (p.mode === "spider" ? SPIDER_SIZE : hitboxScale(p.mode));
}

function hitboxSpin(p: { mode: string; rotation: number }): number {
  return p.mode === "cube" || p.mode === "ball" ? (-p.rotation * Math.PI) / 180 : 0;
}

/** how long the cube stays dead before the level restarts */
const RESPAWN_DELAY = 0.8;
/** Giga-Hack Instant Respawn skips the wait */
/** Giga-Hack No Camera Zoom: zoom triggers are ignored */
const ghZoom = (zoom: number | undefined) => gigaHack().noCameraZoom ? 1 : zoom ?? 1;
/** Giga-Hack first, then an Options trigger's respawn time (2899 keys 573/574), then the game's 0.8 s */
/** `playSpiderDashEffect`'s animation: frames 1-8, `CCAnimation` delay 0.04 */
const SPIDER_DASH_FRAMES = 8, SPIDER_DASH_DELAY = 0.04;
const respawnDelay = (levelTime = 0) => gigaHack().instantRespawn ? 0 : gigaHack().respawnTime ? gigaHack().respawnSeconds
  : levelTime > 0 ? levelTime : RESPAWN_DELAY;
/** practice mode's on-screen checkpoint buttons, in design units from the screen's centre (see the HUD block) */
const CHECKPOINT_BTN_Y = -120.6;
const CHECKPOINT_PLACE_X = -28.2;
const CHECKPOINT_REMOVE_X = 41.6;
const CHECKPOINT_LABEL_DY = -24.4;
/** the view a Camera Static holds this frame, written by `stepViewStatic` (reused, no per-frame allocation) */
const VIEW_OUT = { x: 0, y: 0 };
/** the ball's roll, degrees per world unit travelled (native macros, see the "ball" case) */
const BALL_ROLL_PER_UNIT = 2.5 / (311.58 / 240);


function whiteTexture(renderer: Renderer) {
  const c = document.createElement("canvas");
  c.width = c.height = 2;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 2, 2);
  return {
    tex: createTexture(renderer.ctx, c), texW: 2, texH: 2,
    frame: { x: 0, y: 0, w: 2, h: 2, rotated: false, offsetX: 0, offsetY: 0, sourceW: 2, sourceH: 2 },
  };
}

/**
 * `repeat` matters for the progress bar's fill: `sliderBar2` is 32 design units
 * wide and the bar is 206, so without cocos's own repeat wrap the last texel
 * column smears across the whole bar instead of the pattern tiling.
 */
async function loadHudTexture(renderer: Renderer, url: string, repeat = false) {
  const img = await loadImage(url);
  const tex = createTexture(renderer.ctx, img);
  if (repeat) setRepeatWrap(renderer.ctx, tex);
  return {
    tex, texW: imgW(img), texH: imgH(img),
    frame: {
      x: 0, y: 0, w: imgW(img), h: imgH(img), rotated: false,
      offsetX: 0, offsetY: 0, sourceW: imgW(img), sourceH: imgH(img),
    },
  };
}

export async function startPlayLevel(renderer: Renderer, levelNum: number, custom?: CustomLevel) {
  /** `CCTransitionFade` in and out of the level */
  const fade = new SceneFade(renderer);
  const scene = await LevelScene.load(renderer, levelNum, custom?.data);
  const params = new URLSearchParams(location.search);
  const startSpeed0 = SPEEDS[Math.min(4, Math.max(0, parseInt(params.get("speed") ?? "1", 10)))];
  const startX0 = parseFloat(params.get("x") ?? "0");
  // triggers must exist before the world, so movable groups become dynamic colliders
  /**
   * StartPos objects (id 31). A level that carries enabled ones starts from the
   * one `PlayLayer::addObject` keeps (`chosenStartPos`), as the game does;
   * `?x=` is the debugging start and overrides it. Q and E step through all of
   * them (and the real beginning) — a start-position switcher, which is a mod
   * feature and not part of the game. Disabled ones are in its list too:
   * "startpos" copies of levels ship with every one disabled, so the level
   * opens at its beginning and the switcher picks where to practise from.
   */
  const startList = startPositions(scene.level, true);
  let startPos: StartPos | undefined = params.has("x") ? undefined : chosenStartPos(scene.level);
  /** the level was opened on a StartPos: test mode, so nothing is saved */
  const testMode = !!startPos;
  /** the start as the sim is given it: Giga-Hack's Smart StartPos blanks its stored settings */
  const simStart = () => {
    if (!startPos) return undefined;
    const sp = gigaHack().smartStartPos ? smartStart(startPos) : startPos;
    return gigaHack().startPosResetCamera ? { ...sp, settings: { ...sp.settings, resetCamera: true } } : sp;
  };
  const sim: SimState = createSim(startX0, startSpeed0, scene.level, simStart());
  const world = new CollisionWorld(
    scene.level, (id) => scene.frameSize(id),
    movableGroups(sim.triggers?.list ?? []));
  scene.setTriggerRuntime(sim.triggers?.rt);
  // `?x=` skips every portal behind it, so fast-forward them or the player
  // arrives as a cube in (say) a wave corridor and dies for no visible reason
  if (!startPos) applyPortalsBefore(sim, world, startX0);
  else if (gigaHack().smartStartPos) applySmartStart(sim, world, startPos);
  // debug: `?noclip=1` and `?y=<units>` (with `?x=`) put the player anywhere without dying
  debugFlags.noclip = params.get("noclip") === "1";
  if (params.has("y")) { sim.player.y = parseFloat(params.get("y")!); sim.player.onGround = false; }
  const white = whiteTexture(renderer);
  const endTex = createEndViewTextures(renderer, white);
  // bigFont is the one the game uses for the attempt/percent HUD
  const font = await LoadedFont.load(
    renderer, `${ASSET}bigFont-hd.fnt`, `${ASSET}bigFont-hd.png`).catch(() => null);
  // The HUD's bar is two **loose** textures (`slidergroove2` / `sliderBar2`),
  // which is what `PlayLayer::setupHasCompleted` loads — not an atlas frame.
  const hudTex = {
    groove: await loadHudTexture(renderer, `${ASSET}slidergroove2-hd.png`),
    fill: await loadHudTexture(renderer, `${ASSET}sliderBar2-hd.png`, true),
  };
  // the pause button lives in GJ_GameSheet03 with the rest of the menu art;
  // GJ_GameSheet02 is here for the results screen's blank coin and its chains
  const hudSheet = await UiSprites.load(renderer,
    ["GJ_GameSheet03-hd", "GJ_GameSheet02-hd"]).catch(() => null);
  // `EndLevelLayer`'s drop-down panel hangs two `chain_01_001` sprites, and
  // those live in `GJ_GameSheet` — which `LevelScene` has already loaded for
  // the level's own object art, so this reuses it rather than fetching 1.6 MB
  // a second time.
  const gameSheet = scene.sheet("game");
  /** `GravityEffectSprite`'s line art (a standalone 1 x 76 texture) */
  const gravLine = await loadHudTexture(renderer, `${ASSET}gravityLine_001.png`).catch(() => null);
  /**
   * `PlayLayer::playGravityEffect(flip)` (m1 0xa6b00): on a gravity flip a
   * `GravityEffectSprite` sweeps the screen in 0.4 s (`CCMoveTo`, linear),
   * from 95 below the view to 95 above in yellow when the player turns upside
   * down, from above to below, flipped, in cyan when it turns back; turned 90°
   * in sideways play. `GravityEffectSprite::init` (m1 0xac4b8) builds it from
   * 22 lines of `gravityLine_001` in an additive batch, one per 1/22 of the
   * view width (x = -w/2 + 30 + (i + rand)·(w - 60)/22, y ±10), 2-6 × 480/w
   * wide, 2-3 tall, opacity 50-180. The "audio-visualizer beams" of the
   * native captures (ToE 2 25%, a ball flipping gravity) are these.
   */
  interface GravLine { x: number; y: number; sx: number; sy: number; a: number }
  const gravFx: { t: number; flip: boolean; lines: GravLine[] }[] = [];
  let lastFlipped: boolean | null = null;
  // UI objects (trigger 3613), placed for the current screen size
  const hasUiTrigger = scene.level.objects.some((o) => o.id === 3613);
  let uiFor = { w: 0, h: 0 };
  const newGravLines = (w: number): GravLine[] => {
    const lines: GravLine[] = [];
    const step = (w - 60) / 22;
    for (let i = 0; i < 22; i++) {
      lines.push({
        x: -w / 2 + 30 + i * step + Math.random() * step,
        y: (Math.random() * 2 - 1) * 10,
        sx: (480 / w) * (Math.random() * 4 + 2),
        sy: Math.random() + 2,
        a: (50 + Math.floor(Math.random() * 130)) / 255,
      });
    }
    return lines;
  };
  if (hudSheet && gameSheet) hudSheet.add({ name: "GJ_GameSheet-hd", ...gameSheet });
  // a missing results frame must fail here, not vanish at the moment of victory
  hudSheet?.requireAll([...END_LEVEL_FRAMES, "chain_01_001.png"]);
  // `EndLevelLayer` writes its statistics in goldFont, as every ButtonSprite does
  const goldFont = await LoadedFont.load(
    renderer, `${ASSET}goldFont-hd.fnt`, `${ASSET}goldFont-hd.png`).catch(() => null);
  // the pause menu's panel and its bar are loose textures, as in the original
  const pauseTex = {
    panel: await loadHudTexture(renderer, `${ASSET}square04_001-hd.png`),
    bar: await loadHudTexture(renderer, `${ASSET}GJ_progressBar_001-hd.png`),
    // `GameOptionsLayer`'s own panel, which the pause gear opens over the level
    options: await loadHudTexture(renderer, `${ASSET}GJ_square02-hd.png`),
  };
  // the pause menu's own `Slider` pair — the same loose art `OptionsLayer` uses
  const sliderTex = {
    groove: await loadHudTexture(renderer, `${ASSET}${SLIDER_GROOVE.replace(".png", "-hd.png")}`),
    bar: await loadHudTexture(renderer, `${ASSET}${SLIDER_BAR.replace(".png", "-hd.png")}`, true),
    thumb: await loadHudTexture(renderer, `${ASSET}${SLIDER_THUMB.replace(".png", "-hd.png")}`),
    thumbSel: await loadHudTexture(renderer,
      `${ASSET}${SLIDER_THUMB_SEL.replace(".png", "-hd.png")}`),
  };
  // every level this port plays is classic, so the row never has the
  // platformer-only full restart (see `pauseRow`)
  const PAUSE_ROW = pauseRow(false);
  // every pause frame must resolve; a missing one is a bug, not a blank
  if (hudSheet) {
    const missing = PAUSE_FRAMES.filter((f) => !hudSheet.has(f));
    if (missing.length) throw new Error(`pause menu frames missing: ${missing.join(", ")}`);
  }
  const pauseFrame: UiFrame | null = hudSheet?.has("GJ_pauseBtn_clean_001.png")
    ? hudSheet.require("GJ_pauseBtn_clean_001.png")
    : null;

  // Reuse level atlases where present; some early levels otherwise never load
  // the glow/04 sheets that hold the player's dash art.
  const dashSprites = new UiSprites();
  for (const [key, name] of [["glow", "GJ_GameSheetGlow-hd"], ["game04", "GJ_GameSheet04-hd"]] as const) {
    const sheet = scene.sheet(key) ?? await loadAtlas(renderer, `${ASSET}${name}.plist`, `${ASSET}${name}.png`);
    dashSprites.add({ name, ...sheet });
  }
  const icons = scene.sheet("icons");
  // the practice checkpoint gem — the game's own art, layered base + glow
  const gems = scene.sheet("game02");
  const gemBase = gems?.atlas.get("checkpoint_01_001.png") ?? null;
  const gemGlow = gems?.atlas.get("checkpoint_01_glow_001.png") ?? null;
  // The death explosion is a 12-frame sprite *animation*, not a particle config —
  // `PlayerExplosion_NN-hd.plist` are frame atlases. 01 is the classic one.
  const boom = await loadAtlas(renderer,
    `${ASSET}PlayerExplosion_01-hd.plist`, `${ASSET}PlayerExplosion_01-hd.png`)
    .catch(() => null);
  const boomFrames = boom
    ? Array.from({ length: 12 }, (_, i) =>
        boom.atlas.get(`playerExplosion_01_${String(i + 1).padStart(3, "0")}.png`) ?? null)
      .filter((f): f is SpriteFrame => f !== null)
    : [];
  // --- the shipped particle plists and their loose textures (gd/effects.ts) ---
  const fxLib = await loadEffectLibrary().catch((e) => {
    console.error("effect plists failed to load:", e);
    return null;
  });
  const fxTex = {
    square: await loadHudTexture(renderer, `${ASSET}square.png`),
    circle: await loadHudTexture(renderer, `${ASSET}circle.png`),
    streak: await loadHudTexture(renderer, `${ASSET}streak_01_001.png`, true),
  };
  // --- the icon kit (M7) ---
  // Which icon each gamemode wears, and the two player colours, now come from
  // the save rather than being hardcoded to icon 1 / green.
  const kit = save.icons();
  const P1 = playerColor(kit.col1);
  const P2 = playerColor(kit.col2);
  /** the flying modes' glitter (`gd/effects.ts` `glitterEmitter`), player colour 1 */
  const glitter = fxLib ? glitterEmitter(fxLib) : null;
  if (glitter) glitter.cfg.startColor = [P1.r, P1.g, P1.b, 1];
  /**
   * The player glow's colour and visibility, `PlayerObject::updateGlowColor`
   * (see `playerGlow`): the strong form of colour 2 (colour 1 when colour 2 is
   * black), shown when the kit's glow is on or colour 1 is black.
   */
  const kitColor = (i: number) => PLAYER_COLORS[Math.max(0, Math.min(PLAYER_COLORS.length - 1, i | 0))];
  // colour triggers with "Player Color 1/2" fade to these
  if (sim.triggers) {
    const [c1, c2] = [kitColor(kit.col1), kitColor(kit.col2)];
    sim.triggers.rt.playerColors = [{ r: c1[0], g: c1[1], b: c1[2] }, { r: c2[0], g: c2[1], b: c2[2] }];
  }
  const GLOW = playerGlow(kit.glow, kitColor(kit.col1),
    particleColors(kitColor(kit.col1), kitColor(kit.col2)).b,
    kit.glowCol === undefined ? undefined : kitColor(kit.glowCol));

  const iconIndex = (mode: Gamemode) => clampIcon(mode, kit[mode] ?? 1);
  /**
   * The player's art: the legacy `GJ_GameSheetIcons` atlas the level already
   * loaded, plus the kit's own per-icon sheets — 2.2 ships each icon in its own
   * small atlas, and the legacy one holds only the older half (iconSheets.ts).
   * Each frame carries its sheet, so layers from different atlases draw right.
   */
  const iconSprites = new UiSprites();
  if (icons) iconSprites.add({ name: "GJ_GameSheetIcons-hd", ...icons });
  await new IconSheets(renderer, iconSprites)
    .loadAll(ICON_TABS.map((m) => [m, iconIndex(m)] as const))
    .catch((e) => console.error("icon sheets failed to load:", e));
  const look = (name: string | undefined): UiFrame | null =>
    name && iconSprites.has(name) ? iconSprites.require(name) : null;
  /**
   * Resolve one gamemode's sprite layers. Optional layers (the UFO's dome, the
   * spider/swing `extra`) come back null when that icon does not have them —
   * which varies per icon, not just per gamemode. Every per-icon sheet has a
   * `glow` frame; it is null only if the icon's sheet failed to load.
   */
  const iconFrame = (mode: Gamemode, limb = 1) => {
    const n = iconFrames(mode, iconIndex(mode), limb);
    return {
      main: look(n.main) ?? look(iconFrames("cube", 1).main),
      detail: look(n.detail),
      extra: look(n.extra),
      dome: look(n.dome),
      glow: look(n.glow),
    };
  };

  /** replay mode: time does not advance the sim, __play.stepTick() does */
  const manual = params.get("manual") === "1";
  /**
   * replay only: the frame rate a smooth static's start speed is measured at (see
   * `viewVel`). 240 makes it the true speed, which reproduces the native Dash log
   * everywhere but E3 (x 11385), where that run was at about 130 fps (`?fps=130`
   * closes it: 12 -> 9) - and 7500-9000 / 19500-21000 get worse with it, so the
   * capture's frame rate was not constant.
   */
  const virtualFps = Math.max(10, Number(params.get("fps")) || 240);
  /** `?debug=1` draws every collider on top of the art, to catch misplacement */
  const debug = params.get("debug") === "1";
  const startSpeed = startSpeed0;
  let startX = startPos ? startPos.x : startX0;

  const player = sim.player;
  const run = sim.run;
  /**
   * `?x=` and `?manual=1` are debugging entry points and deliberately do not
   * touch the save.
   */
  // (a custom level never touches the main levels' save)
  const scoredBase = startX0 === 0 && !testMode && !params.has("manual") && !custom;
  /** Giga-Hack: a cheat was on at some point in this attempt */
  let cheated = cheating(gigaHack());
  /** Giga-Hack Safe Mode: nothing is saved (always, or for a cheated attempt) */
  const safeMode = () => gigaHack().safeMode || (gigaHack().autoSafeMode && cheated);
  /** a downloaded level played from its start counts too, in its own progress store */
  const onlineScored = () => !!custom?.onlineId && startX0 === 0 && !testMode && !startPos && !params.has("manual");
  /** the best percentages on record for the level being played */
  const bestStats = (): { normal: number; practice: number } =>
    custom?.onlineId ? onlineProgress(custom.onlineId) : save.levelStats(levelNum);
  /** mana orbs: what the level is worth, and the key its payments are kept under */
  const orbBase = custom ? (custom.onlineId ? onlineLevelOrbs(custom.stars ?? 0) : 0) : mainLevelOrbs(levelNum, starsFor(levelNum));
  const orbKey = custom?.onlineId ? `o${custom.onlineId}` : `m${levelNum}`;
  /**
   * The attempt number on screen and on the results is **this session's**:
   * `PlayLayer + 0x2f1c`, zeroed by `PlayLayer::init` and `fullReset`, bumped
   * by `updateAttempts` (m1 `0xaba48`) on every reset. The cumulative count is
   * the level's own stat (the save's `attempts`, which Level Stats shows). An
   * earlier version showed the cumulative number here, which the binary
   * contradicts.
   */
  let attempts = 1;
  if ((scoredBase && !safeMode())) save.recordAttempt(levelNum);
  /**
   * `PlayLayer + 0x3728`: jumps this session, printed by the results screen.
   * Zeroed only by `init` and `fullReset` — a death does not reset it.
   * `sim.jumps` is the per-attempt count the sim keeps; `jumpsSeen` is how
   * much of it has been banked.
   */
  let sessionJumps = 0;
  let jumpsSeen = 0;
  let deadFor = 0;
  // Presentation only. Two clocks because the dual partner animates on its own
  // legs — it is a second player in every respect.
  /** the portal speed multiplier `m_playerSpeed` for each of `SPEEDS` */
  const SPEED_MULT = [0.7, 0.9, 1.1, 1.3, 1.6];
  const limbAnim = { p1: createAnimPlayer(), p2: createAnimPlayer() };
  /**
   * The ending, once `sim.ended` has triggered it — the pull into the portal,
   * the effects and the drop of the results layer, all presentation.
   */
  let endSeq: EndSequence | null = null;
  /** the camera's bottom edge when the ending began, for its vertical settle */
  let endCamY0 = 0;
  /**
   * The end portal's height — `updateEndPos` latches it when the portal comes
   * into view and again at the trigger. Null until then.
   */
  let portalY: number | null = null;
  /** set once `EndLevelLayer` has dropped; the run is over */
  let completed = false;
  /**
   * The run's elapsed seconds — `PlayLayer + 0x3a8`, which the results screen
   * prints. Counted in fixed sim steps rather than wall time so a `?manual=1`
   * replay produces the same number every time.
   */
  let runSteps = 0;
  /** `getEndText()` rolls once per completion, not once per frame */
  let endText = randomEndText();
  /** the results layer's slide-in progress, 0..1 */
  let endT = 0;
  let best = 0;
  /**
   * view *bottom* edge, matching the original's `m_obCamPos.y`. A run starts with the
   * camera on its floor (GD 0, `CAM_MIN_Y`) — the real Dash run reads `camY 0.0` from
   * frame 1 — not at 0 (GD 90), which eased down for the first second (+32.7 at frame 40).
   */
  /**
   * the camera's bottom edge at the start. On a StartPos it is seeded with the
   * player in the middle of the view (not read from the binary — the follow
   * rule takes over on the first frame).
   */
  // with no StartPos the player can still start in the air (a level's spawn group, kA36):
  // the camera starts on it the same way. APPROXIMATION, as for a StartPos.
  const startCamY = () => Math.max(CAM_MIN_Y, (startPos ? startPos.y : player.y) - VIEW_H / 2);
  let camY = startCamY();
  /** where this attempt's player started, to tell a teleport on the opening steps */
  let spawnY = player.y;
  /** sideways play: the camera centre along the player's ground axis (see `travel`) */
  let offC: number | null = null;
  /** tooling: the last rendered view centre, world units */
  let lastView = { x: 0, y: 0 };
  /** the view centre last frame, for Lock to Camera; null after a restart or restore */
  let lockView: { x: number; y: number; rt: unknown } | null = null;
  /** the view's centre as drawn: `lastView` plus the camera offset (1916); what the harnesses read */
  let drawnView = { x: 0, y: 0 };
  /** the follow camera's centre y this frame (what a static's exit eases to), for the harnesses */
  let followCentre = 0;
  /** the view's velocity (units/s) over the last drawn frame: a smooth-velocity static starts from it */
  let viewVel = { x: 0, y: 0 };
  let viewSteps = 0;
  let camSteps = 0;
  /**
   * One 240 Hz step of the camera's vertical follow. Native Stereo Madness,
   * frame by frame (x 1650-1950, 3850-4500; docs/fidelity/traces): every step
   * the camera moves exactly 0.025 of the way (dt x 6) to where the deadzone
   * wants it, in both directions (312 of 313 frames). Stepping it here rather
   * than once per drawn frame keeps it identical at 60, 120 or 240 fps.
   */
  /** the free camera's padding and the zoom, once a portal has set the padding */
  const freeCam = () => player.freeMode && player.camPadding !== undefined
    ? { padding: player.camPadding, zoom: ghZoom(sim.triggers?.rt.zoom) } : null;
  /**
   * A live Camera Static owns the view's y. The game keeps one camera state: a
   * static overwrites it, the follow resumes from wherever the view is, and an
   * exit eases to the deadzone target measured from the view — so under a
   * static the follow camera sits on the view instead of chasing the player on
   * its own (Dash x 3072-3815: the held view, then the 0.5 s exit).
   */
  const yStaticLive = () => {
    const r = sim.triggers?.rt;
    const own = (v: { axis: number } | null | undefined) => !!v && (v.axis === 0 || v.axis === 2);
    return !!r && (own(r.viewStatic) || own(r.viewStaticOther));
  };
  const stepCameraY = () => {
    const { viewH: vh } = resolveView(renderer.canvas.width, renderer.canvas.height);
    if (yStaticLive()) { camY = lastView.y - vh / 2; return; }
    const partner = sim.dual?.player;
    const target = partner
      ? dualCameraBottom(player.dualCamCentre ?? (player.cameraYCenter + partner.cameraYCenter) / 2, vh)
      : cameraBottomTarget(player.mode, player.y,
        player.gravityFlipped, player.cameraYCenter, camY, vh, player.freeMode, freeCam());
    camY += (target - camY) * STEP * followRate(!!player.freeMode, player.camEasing);
  };
  /**
   * A StartPos begins with the camera already where the follow would bring it:
   * in a flying mode that is the band around the StartPos, not a view centred
   * on the player that then drifts there.
   */
  const settleStartCam = (force = false) => {
    if ((!startPos && !force) || sim.dual || yStaticLive()) return;
    const { viewH: vh } = resolveView(renderer.canvas.width, renderer.canvas.height);
    // the target can depend on where the camera already is, so let it come to rest
    for (let i = 0; i < 8; i++) {
      const target = cameraBottomTarget(player.mode, player.y,
        player.gravityFlipped, player.cameraYCenter, camY, vh, player.freeMode, freeCam());
      if (Math.abs(target - camY) < 0.01) break;
      camY = target;
    }
  };
  settleStartCam();
  /** World-space label: placed once at the start of each attempt. */
  let attemptLabel: { x: number; y: number } | undefined;
  /** the label is being placed for a checkpoint respawn, not a restart from the start */
  let practiceRespawn = false;
  let retryLabel = false;
  /** visual-only angles: lerped ship tilt, accumulated ball roll (deg CW) */
  /**
   * Per-player icon animation — the ship/UFO/swing tilt and the ball's roll.
   * One state each for player 1 and the dual partner: sharing one (as the
   * port did) eased the tilt toward each player in turn and rolled both balls
   * together at twice the rate (USER-08).
   */
  const iconAnim = [{ tilt: 0, roll: 0 }, { tilt: 0, roll: 0 }];
  /**
   * The ghost trail triggers 32/33 switch on (`gd/ghostTrail.ts`): the copies,
   * and each player's icon pose as `drawPlayerIcon` last put it down.
   */
  const ghostTrail = new GhostTrail();
  const ghostPose: (GhostPose | null)[] = [null, null];
  /** coins already chimed this attempt, so the sfx fires once each */
  const coinsSeen = new Set<number>();
  /** coins taken this attempt; written to the save only on a normal-mode completion */
  const pending = new PendingCoins();
  let deathPlayed = false;
  /** the "New Best" popup (`PlayLayer::showNewBest`): seconds since it appeared */
  let newBest: { t: number; percent: number; orbs: number } | null = null;
  /** practice mode is toggled from the pause menu, or started with `?practice=1` */
  let practice = params.get("practice") === "1";
  track("level_start", { level: levelLabel(levelNum, custom), practice });
  /** green-diamond checkpoints; only live while `practice` is on */
  const checkpoints = new CheckpointStack();
  // `Auto-Checkpoints` is game variable "0027", which the original reads from
  // the save rather than defaulting per level — so the pause gear's toggle
  // survives a reload here too.
  checkpoints.auto = save.settings().autoCheckpoints && !save.settings().disableCheckpoints;

  // --- particles, streaks, screen shake (gd/effects.ts) ---
  const kitCol1 = kitColor(kit.col1);
  const kitCol2 = kitColor(kit.col2);
  const makePlayerFx = () => {
    if (!fxLib) return null;
    const fx = new PlayerEffects(fxLib);
    fx.setColors(kitCol1, kitCol2);
    return fx;
  };
  const pfx1 = makePlayerFx();
  /** the dual partner's effects, built when a partner first appears */
  let pfx2: PlayerEffects | null = null;
  /** auto-removing emitters: deaths, pickups, speed streaks, the ending's bursts */
  const oneShots = new EffectPool();
  /** the portals', orbs' and pads' own emitters, by interactive index, while in view */
  const objFx = new Map<number, CCEmitter>();
  /** the emitters whose object is on show this frame (`placeObjectEmitter`) */
  const objFxShown = new Set<number>();
  /** circle waves outside the ending: the death's two, each orb's activation */
  const waves: { spec: CircleWaveSpec; x: number; y: number; t: number;
    color: readonly [number, number, number]; alpha: number; kind?: "coin" | "orb" }[] = [];
  const coinPickups: CoinPickup[] = [];
  /**
   * The spider's teleport streak, `PlayerObject::playSpiderDashEffect` (win
   * 0x395170): `spiderDash_001..008` at 0.04 s a frame, additive, in the dash
   * fire's colour (the 0xa8a/0xa8d pair `m_switchDashFireColor` picks), turned
   * along the jump (−90°, or 90° upside down; 0°/180° sideways), halfway
   * between the two ends, stretched to |Δ| + 30 over `spiderDash_002`'s width.
   */
  const spiderDashes: { x: number; y: number; rot: number; sx: number; t: number }[] = [];
  /**
   * Collectibles on their way out. APPROXIMATION: the game plays the item's
   * pickup from `GameObject::playDestroyObjectAnim` (win 0x1aa4a0), which is
   * not decoded beyond its 0.3 s length (@622aa0); here the item lifts, grows
   * a little and fades over that time.
   */
  const itemPickups = new Map<number, number>();
  const ITEM_PICKUP_TIME = 0.3;
  scene.pickupFx = new Map();
  const dashArt: [DashArtState, DashArtState] = [createDashArt(), createDashArt()];
  const dashPlayers: [DashArtPlayer | null, DashArtPlayer | null] = [{ ...player }, null];
  const effectEvents = { coin: 0, collect: 0, orb: [0, 0], dash: [0, 0] };
  /** what the scene saw last frame, to find pad activations and flips */
  const seenPads = new Set<number>();

  let seenFlip = false;
  let seenSpeed: number = sim.run.speed;
  const shake = new Shake();
  /**
   * `EndPortalObject::init` +112..400: `endEffectPortal.plist`, a radius-mode
   * emitter with `setStartRadius(winH / 2)`, offset (−15, 0), tinted the
   * player's particle colour.
   */
  let endPortalFx: CCEmitter | null = null;
  const strongCol1 = particleColors(kitCol1, kitCol2).a;
  /** the death explosion sprite (`playDeathEffect` death effect 1), or null */
  let explode: { t: number; first: number; delay: number; scale: number; rot: number } | null = null;
  const resetFx = () => {
    endPortalFx = null;
    ghostTrail.clear();
    pfx1?.reset();
    pfx2?.reset();
    oneShots.clear();
    objFx.clear();
    objFxShown.clear();
    glitter?.clear();
    scene.resetParticles();
    waves.length = 0;
    coinPickups.length = 0;
    spiderDashes.length = 0;
    itemPickups.clear(); scene.pickupFx?.clear();
    sim.effects.length = 0;
    if (sim.dual) sim.dual.effects.length = 0;
    for (const slot of [0, 1] as const) {
      dashArt[slot] = createDashArt(sim.steps * STEP);
      dashPlayers[slot] = slot === 0 ? { ...player } : sim.dual ? { ...sim.dual.player } : null;
      effectEvents.orb[slot] = effectEvents.dash[slot] = 0;
    }
    effectEvents.coin = effectEvents.collect = 0;
    limbAnim.p1.name = limbAnim.p2.name = "idle";
    limbAnim.p1.t = limbAnim.p2.t = 0;
    limbAnim.p1.tween = limbAnim.p2.tween = undefined;
    seenPads.clear();
    seenFlip = false;
    seenSpeed = sim.run.speed;
    explode = null;
  };

  /**
   * Collider index -> which of the level's three secret coins it is. The save
   * has to name a coin stably across runs, and the collider index is an
   * artefact of build order, so coins are numbered left to right instead.
   */
  const coinOrdinal = new Map<number, number>();
  /** ordinal -> the coin's index in `level.objects`, which is what the scene draws by */
  const coinObject = new Map<number, number>();
  world.interactives
    .filter((it) => it.kind === "coin")
    .sort((a, b) => a.x - b.x)
    .forEach((it, i) => {
      // two different index spaces on purpose — see `Interactive.obj`
      coinOrdinal.set(it.index, i);
      coinObject.set(i, it.obj);
    });

  /**
   * Coins already in the save draw as white outlines. Recomputed on restart
   * rather than at load, so a coin picked up this session turns into its
   * outline on the next attempt — which is what the original does.
   */
  const refreshCoinArt = () => {
    const marked = new Set<number>();
    for (const ord of save.levelStats(levelNum).coins) {
      const obj = coinObject.get(ord);
      if (obj !== undefined) marked.add(obj);
    }
    scene.collectedCoins = marked;
  };
  refreshCoinArt();

  // --- audio ---
  // The engine needs a user gesture before it will make a sound, so the music
  // starts on the first input rather than on load.
  const audio = new AudioEngine(save.settings());
  let music = custom
    ? (custom.songLevel ? musicUrl(custom.songLevel) : custom.songUrl ?? null)
    : musicUrl(levelNum);
  // a saved online level's own song: the kept copy if there is one (so it plays
  // with the level server unreachable), and kept from now on if there is not
  // Jukebox (`gd/jukebox.ts`): the player's own file plays in the song's place
  let ownMusic = music;
  const jukeSong = jukeboxSongId(custom?.customSongId ?? undefined, custom ? custom.songLevel ?? undefined : levelNum);
  let nongs = await activeNongs().catch(() => new Map<number, NongPlay>());
  let nongOffset = 0;
  const applyNong = () => {
    const n = jukeSong !== null ? nongs.get(jukeSong) : undefined;
    music = n ? n.url : ownMusic;
    nongOffset = n ? n.offset : 0;
  };
  if (custom?.customSongId && custom.songUrl) {
    const url = await Promise.race([
      savedSongUrl(custom.customSongId, custom.songUrl, custom.onlineId),
      new Promise<undefined>((r) => setTimeout(r, 1500)),
    ]);
    if (url) ownMusic = url;
    else void savedSongUrl(custom.customSongId, custom.songUrl, custom.onlineId).then((u) => { if (u && !musicStarted) { ownMusic = u; applyNong(); } });
  }
  applyNong();
  const songOffset = headerFloat(scene.level, "kA13", 0);
  // the camera's height cap (see `maxGameplayY`): flat, or with Dynamic
  // Level Height (kA37) from the level's highest object (in GD space, +90)
  setLevelHeightCap(maxGameplayY(/(?:^|,)kA37,1(?:,|$)/.test(scene.level.rawHeader),
    scene.level.objects.reduce((m, o) => Math.max(m, o.y), -Infinity) + GD_Y_OFFSET));
  let musicStarted = false;
  /** Song triggers' prepared requests (key 399) by channel, for a load-prep trigger (400) */
  const prepared = new Map<number, { url: string[]; q: SongRequest }>();
  /** the sounds with a proximity volume, by the game's (channel, type) key */
  const proxEffects = new Map<string, Trigger>();
  /** when each SFX key last played, for the min interval (434) */
  const lastSfx = new Map<number, number>();
  const proxListeners = () => ({
    p1: { x: sim.player.x, y: sim.player.y },
    p2: sim.dual ? { x: sim.dual.player.x, y: sim.dual.player.y } : null,
    cam: lastView,
  });
  const startMusic = () => {
    if (!music) return;
    musicStarted = true;
    // Sample after decoding: this clock also rewinds with practice checkpoints.
    void audio.playMusic(music, () => songOffset + nongOffset + (sim.triggers?.rt.time ?? 0));
  };
  const restartMusic = () => { prepared.clear(); proxEffects.clear(); audio.clearProximity(); if (musicStarted) startMusic(); };
  // Jukebox's button, on the pause menu; a change restarts the music where the level is
  /** a sound's file: the player's own if Jukebox has one chosen for it */
  const sfxFiles = (id: number) => { const n = nongs.get(sfxKey(id)); return n ? [n.url] : sfxSources(id, ASSET, RELAY); };
  // every other song the level's triggers can start is fetched now, so it is at hand when asked for
  {
    const used = levelAudio(scene.level.objects);
    audio.prefetch(used.songs.filter((id) => !nongs.has(id)).map((id) => songSources(id, ASSET, RELAY)));
    for (const id of used.sfx.slice(0, 48)) if (!nongs.has(sfxKey(id))) audio.prepare(sfxSources(id, ASSET, RELAY));
  }
  const jukeEntries = (): JukeEntry[] => {
    const used = levelAudio(scene.level.objects);
    return [
      ...(jukeSong === null ? [] : [{ song: jukeSong, artist: (custom?.customSongId && custom.songNames?.[custom.customSongId]?.artist) || "",
        name: custom?.customSongId ? custom.songNames?.[custom.customSongId]?.name || `Song ${custom.customSongId}` : LEVELS[(custom ? custom.songLevel ?? 1 : levelNum) - 1]?.name ?? "Main song" }]),
      ...used.songs.filter((id) => id !== jukeSong).map((id) => ({ song: id, name: custom?.songNames?.[id]?.name || `Song ${id}`, artist: custom?.songNames?.[id]?.artist ?? "" })),
      ...used.sfx.map((id) => ({ song: sfxKey(id), name: `Sound ${id}`, artist: "" })),
    ];
  };
  const jukeBtn = !jukeEntries().length ? null : jukeboxButton(() => openJukebox(jukeEntries(),
    () => { void activeNongs().then((m) => { nongs = m; applyNong(); if (musicStarted) { audio.stopMusic(); startMusic(); } }); },
    custom?.onlineId));
  if (jukeBtn) { jukeBtn.style.left = "calc(100% - 36px)"; jukeBtn.style.top = "calc(100% - 36px)"; jukeBtn.style.width = jukeBtn.style.height = "46px"; }
  // The music pulse the orbs and pulsing balls beat with (`gd/audioPulse.ts`):
  // an official song's audio string drives `AudioEffectsLayer`; a song without
  // one (Dash) pulses from the music's own peak level (`updateMetering`).
  const songId = custom ? (custom.songLevel ? custom.songLevel - 1 : -1) : levelNum - 1;
  const audioString = AUDIO_STRINGS[songId];
  const audioFx = audioString ? new AudioEffects(audioString) : null;
  const meterPulse = newPulse();

  let dualWarned = false;
  const warnDual = () => {
    if (dualWarned) return;
    dualWarned = true;
    console.warn("dual portal: dual mode is not implemented yet (M4) — continuing single player");
  };

  /**
   * `m_levelLength`: every percentage's denominator, 340 past the last object
   * (`gd/levelEnd.ts`). The sim owns it because it also places the trigger.
   */
  const L = sim.levelLength;
  /** best percent reached this attempt, written to the save when the attempt ends */
  const percentNow = () => Math.min(100, (best / L) * 100);
  /** `Show Info Label`: the session's best run (start %, end %), clicks, and a smoothed FPS */
  const info = { runFrom: 0, runTo: 0, clicks: [] as number[], maxCps: 0, totalClicks: 0, fps: 60 };
  const startPercentNow = () => Math.min(100, (startX / L) * 100);
  /** `Auto-Retry` off: the press that restarts after a death */
  let retryRequested = false;
  /**
   * The x the percentage reads: the player's own, or — for a level with a
   * timestamp (Dash) — the elapsed level time's share of it, put on the same
   * scale (`progressPercent`), so the bar, label, best and save all follow it.
   * The steps are the sim's (`m_currentProgress`), which checkpoints restore
   * along with the rest of the game state.
   */
  const timestamp = custom ? 0 : (LEVEL_TIMESTAMP.get(levelNum) ?? 0);
  const progX = (x: number) => timestamp > 0
    ? (progressPercent(x, L, sim.steps, timestamp) / 100) * L
    : x;
  /** bank this attempt's new jumps into the session count and the level's stat */
  const bankJumps = () => {
    if (sim.jumps <= jumpsSeen) return;
    const d = sim.jumps - jumpsSeen;
    jumpsSeen = sim.jumps;
    sessionJumps += d;
    if ((scoredBase && !safeMode())) save.recordJump(levelNum, d);
  };
  /**
   * Bank this attempt's progress. Practice and normal are separate stats and
   * neither ever moves backwards, so this is safe to call on every death.
   */
  const bankProgress = () => {
    if ((scoredBase && !safeMode())) save.recordProgress(levelNum, percentNow(), practice);
    else if (custom?.onlineId && !safeMode() && startX0 === 0 && !testMode && !startPos && !params.has("manual")) recordOnlineProgress(custom.onlineId, percentNow(), practice);
    // the session's best run, as the info label shows it: the longest start-to-death stretch
    const from = checkpoints.last && practice ? Math.min(100, (checkpoints.last.x / L) * 100) : startPercentNow();
    const to = percentNow();
    if (to - from > info.runTo - info.runFrom) { info.runFrom = from; info.runTo = to; }
    info.totalClicks = 0;
  };

  const reset = () => {
    bankProgress();
    bankJumps();
    resetSim(sim, startX, startSpeed, simStart());
    lockView = null;
    cheated = cheating(gigaHack());
    frameBack.length = 0;
    hitboxTrail.length = 0;
    inputQueue.clear();
    debugFlags.noclipSteps = 0; debugFlags.noclipDeaths = 0; debugFlags.lastHitStep = -2;
    if (macroMode === "record") macro.rewind(0);
    else { macro.seek(0); if (macroMode === "play") holding = false; }
    jumpsSeen = 0;
    endSeq = null;
    portalY = null;
    if (!startPos) applyPortalsBefore(sim, world, startX);
    else if (gigaHack().smartStartPos) applySmartStart(sim, world, startPos);
    checkpoints.clear();
    runLog.reset();
    refreshCoinArt();
    resetFx();
    shake.reset();
    deadFor = 0;
    completed = false;
    runSteps = 0;
    endT = 0;
    attempts++;
    if ((scoredBase && !safeMode())) save.recordAttempt(levelNum);
    best = 0;
    coinsSeen.clear();
    pending.clear();
    restartMusic();
    camY = startCamY();
    spawnY = player.y;
    settleStartCam();
    attemptLabel = undefined;
    practiceRespawn = false;
    retryLabel = true;
    for (const a of iconAnim) { a.tilt = 0; a.roll = 0; }
  };

  /**
   * Death in practice mode rewinds to the last green diamond instead of
   * restarting the level. Falls back to a full reset when none has been placed
   * yet — which is what the original does at the start of a level too.
   */
  /** step to the next (+1) or previous (-1) start position and restart there */
  const switchStartPos = (dir: number) => {
    const n = startList.length + 1;                       // slot 0 is the level's own start
    const at = startPos ? startList.findIndex((p) => p.index === startPos!.index) + 1 : 0;
    const to = (at + dir + n) % n;
    startPos = to === 0 ? undefined : startList[to - 1];
    startX = startPos ? startPos.x : startX0;
    startPosNote = { text: `Start position ${to}/${startList.length}`, t: 0 };
    reset();
  };
  /** the switcher's on-screen note, shown for a moment after a switch */
  let startPosNote: { text: string; t: number } | undefined;

  const respawnAtCheckpoint = () => {
    bankProgress();
    bankJumps();
    const cp = checkpoints.restore(sim);
    if (!cp) { reset(); return; }
    // every reset is an attempt, a checkpoint respawn included: `resetLevel`
    // loads the checkpoint (win 0x3b94b1) and then calls `updateAttempts`
    // unconditionally (0x3b97f1 -> 0x3b9bad)
    attempts++;
    // a recording is cut back to the checkpoint, as the run is
    if (macroMode === "record") macro.rewind(sim.steps, holding);
    else macro.seek(sim.steps);
    attemptLabel = undefined;
    retryLabel = true;
    practiceRespawn = true;
    deadFor = 0;
    // the trail belongs to the attempt that just ended
    hitboxTrail.length = 0;
    frameBack.length = 0;
    completed = false;
    endSeq = null;
    portalY = null;
    resetFx();
    shake.reset();
    camY = cp.camY;
    for (const a of iconAnim) { a.tilt = 0; a.roll = 0; }
    // the checkpoint's snapshot may pre-date coins picked up after it, so the
    // chime set has to follow the same rewind or they re-collect in silence
    coinsSeen.clear();
    for (const idx of sim.collected) coinsSeen.add(idx);
    if (!gigaHack().coinsInPractice) pending.clear();
    restartMusic();
  };

  // --- debug readout (DOM, so the text stays crisp at any zoom) ---
  const hud = debug ? document.createElement("div") : null;
  if (hud) {
    hud.style.cssText = "position:fixed;top:8px;left:8px;z-index:10;font:12px/1.45 "
      + "ui-monospace,SFMono-Regular,Menlo,monospace;color:#fff;background:rgba(0,0,0,.62);"
      + "padding:7px 10px;border-radius:6px;white-space:pre;pointer-events:none;"
      + "text-shadow:0 1px 2px #000";
    document.body.appendChild(hud);
  }

  // --- input ---
  /** Escape opens the pause menu; it also freezes the run for inspection */
  let paused = false;
  /** which pause-menu entry is highlighted */
  let menuIndex = 0;
  /**
   * the highlight (a 1.1 bounce) is only drawn once the keyboard has moved it:
   * the game's pause menu is mouse-driven and shows nothing enlarged at rest
   */
  let menuKeys = false;
  /**
   * The auto-checkpoint toggle only exists while practice mode is on, which is
   * where the original puts it too — so the menu is built per open, not fixed.
   */
  /**
   * While paused the entries are the sourced `PauseLayer` row; once complete
   * they are `EndLevelLayer`'s, in the order `customSetup` adds them.
   *
   * There is deliberately **no "Next level"**: the original's results screen
   * offers replay, menu, and — in practice — restart-from-checkpoint, and the
   * level carousel is where the next level is chosen. REFERENCE.md §17.3.
   */
  const menuEntries = (): string[] => completed
    ? [...(practice ? ["restartCheckpoint"] : []), "replay", "quit"]
    : PAUSE_ROW.map((r) => r.id);
  // Screen-centred design coordinates shared by drawing and pointer picking.
  let uiButtons: {
    id: string; x: number; y: number; w: number; h: number; action: () => void;
  }[] = [];

  /**
   * `PauseLayer::onSettings` opens `GameOptionsLayer` over the pause menu — the
   * popup that owns the progress-bar and percentage options the HUD reads. It
   * has its own `CCMenu`, so it gets its own host and the level's pointer and
   * keyboard handling stands down while it is up (`FLAlertLayer` swallows both).
   */
  let gameOptions: TogglePopup | null = null;
  let gameOptionsHost: MenuHost | null = null;
  const closeGameOptions = () => {
    gameOptionsHost?.dispose();
    gameOptionsHost = null;
    gameOptions?.dispose();
    gameOptions = null;
  };
  const openGameOptions = () => {
    if (gameOptions || !hudSheet || !font) return;
    gameOptions = new TogglePopup({
      renderer, sprites: hudSheet, font,
      panel: pauseTex.options, white,
      // `GameOptionsLayer` has no title label and one page — see `TogglePopupDeps.pages`
      pages: [{ options: GAME_OPTIONS }],
      infoIcons: true,
      yOffset: GAME_OPTIONS_Y_OFFSET,
      onChange: (key, value) => {
        if (key === "autoCheckpoints" || key === "disableCheckpoints") {
          const st = save.settings();
          checkpoints.auto = st.autoCheckpoints && !st.disableCheckpoints;
        }
      },
      onClose: closeGameOptions,
    });
    // a single page draws no arrows, so the view width is not needed yet
    gameOptions.layout();
    gameOptionsHost = new MenuHost(renderer.canvas, gameOptions.menus,
      () => resolveView(renderer.canvas.width, renderer.canvas.height).scale);
  };
  // `PauseLayer`'s music / SFX sliders. Live only while the pause menu itself
  // has the screen — not under the gear's popup, not on the results screen.
  const volume = new VolumeSliders({
    canvas: renderer.canvas, textures: sliderTex, scale: SLIDER_SCALE,
    viewScale: () => resolveView(renderer.canvas.width, renderer.canvas.height).scale,
    enabled: () => paused && !completed && !gameOptions,
    music: save.settings().musicVolume, sfx: save.settings().sfxVolume,
    onChange: (id, v) => {
      // `musicSliderChanged` / `sfxSliderChanged` write straight to the engine
      if (id === "music") { save.setSettings({ musicVolume: v }); audio.setMusicVolume(v); }
      else { save.setSettings({ sfxVolume: v }); audio.setSfxVolume(v); }
    },
  });
  /**
   * All sim-produced presentation is consumed at its step/press boundary. Manual
   * replay uses exactly the same path: no last-step queues and no render-clock
   * aging of live gameplay effects. Existing particles outlive death/end.
   */
  const advancePresentation = (dt: number, events: readonly SimEffect[] = []) => {
    for (const [obj, age] of itemPickups) {
      const t = age + dt;
      if (t >= ITEM_PICKUP_TIME) { itemPickups.delete(obj); scene.pickupFx?.delete(obj); continue; }
      itemPickups.set(obj, t);
      const k = t / ITEM_PICKUP_TIME;
      scene.pickupFx?.set(obj, { dy: 20 * k, scale: 1 + 0.3 * k, alpha: 1 - k });
    }
    for (let i = spiderDashes.length - 1; i >= 0; i--) {
      spiderDashes[i].t += dt;
      if (spiderDashes[i].t >= SPIDER_DASH_FRAMES * SPIDER_DASH_DELAY) spiderDashes.splice(i, 1);
    }
    for (const e of events) {
      if (e.kind !== "spiderDash" || e.x2 === undefined || e.y2 === undefined) continue;
      const base = dashSprites.has("spiderDash_002.png") ? dashSprites.require("spiderDash_002.png").frame : null;
      if (!base) continue;
      const vertical = Math.abs(e.y2 - e.y) >= Math.abs(e.x2 - e.x);
      const len = vertical ? Math.abs(e.y2 - e.y) : Math.abs(e.x2 - e.x);
      // cocos rotation is clockwise: −90 points the art up, 90 down
      const up = vertical ? e.y2 > e.y : e.x2 > e.x;
      const rotCW = vertical ? (up ? -90 : 90) : (up ? 0 : 180);
      spiderDashes.push({ x: vertical ? e.x : (e.x + e.x2) / 2, y: vertical ? (e.y + e.y2) / 2 : e.y,
        rot: -rotCW * Math.PI / 180, sx: (len + 30) / (base.sourceW * HD), t: 0 });
    }
    for (let i = coinPickups.length - 1; i >= 0; i--) {
      const next = stepCoinPickup(coinPickups[i], dt);
      if (next) coinPickups[i] = next;
      else coinPickups.splice(i, 1);
    }
    for (let i = waves.length - 1; i >= 0; i--) {
      waves[i].t += dt;
      if (waves[i].t >= waves[i].spec.duration) waves.splice(i, 1);
    }
    // Age existing bursts BEFORE adding this boundary's events.
    oneShots.update(dt);
    if (sim.dual && !pfx2) pfx2 = makePlayerFx();
    for (const slot of [0, 1] as const) {
      const who = slot === 0 ? player : sim.dual?.player;
      const fx = slot === 0 ? pfx1 : pfx2;
      const live = !!who && !sim.dead && !sim.ended;
      const view = who ?? dashPlayers[slot];
      const activation = events.find(e => e.kind === "orb" && e.player === slot && (e.id === 1704 || e.id === 1751));
      if (view) {
        // Orbs fire before movement. Observe the start explicitly so even a
        // dash stopped by an S block/death in that SAME step gets its burst.
        if (activation && !dashArt[slot].loop) dashArt[slot] = stepDashArt(dashArt[slot], 0,
          { ...view, dash: activation.id === 1704 ? 1 : 2 }, nativeDashSpeed(run.speed), { entryPosition: activation });
        dashArt[slot] = stepDashArt(dashArt[slot], dt, live ? view : { ...view, dash: 0 },
          nativeDashSpeed(run.speed), { entryPosition: activation });
        dashPlayers[slot] = { ...view };
      }
      if (fx) {
        if (live) {
          const p = who!;
          fx.update(dt, p, holding, p.mode === "robot" && p.jumping && holding
            && !p.onGround && p.holdTime < ROBOT_HOLD_MAX, run.speed,
            // the emitters ride in the icon's frame: the rotation it was last drawn at
            ghostPose[slot]?.rot ?? 0);
        } else { fx.stopAll(); fx.tick(dt); }
      }
      const anim = slot === 0 ? limbAnim.p1 : limbAnim.p2;
      if (live && (who.mode === "robot" || who.mode === "spider")) {
        if (dashArt[slot].loop?.playerAnimation === "fall_loop") {
          if (anim.name !== "fall_loop") { anim.name = "fall_loop"; anim.t = 0; }
          anim.tween = undefined;
          anim.t += dt;
        } else {
          stepAnim(anim, who.mode, who.onGround, who.yVel * gravitySign(who) > 0, dt,
            limbAnimRate(who.mode, SPEED_MULT[(SPEEDS as readonly number[]).indexOf(run.speed)] ?? 0.9, who.mini));
        }
      }
    }
    for (const e of events) {
      if (e.kind === "coin" || e.kind === "collect") {
        if (coinsSeen.has(e.index)) continue;
        coinsSeen.add(e.index);
        effectEvents[e.kind]++;
        const coinSfx = gameplaySfx("coin");
        if (coinSfx) void audio.playSfx(coinSfx);
        if (fxLib && !e.ownParticle) oneShots.add(oneShot(fxLib, "coinPickupEffect", e.x, e.y));
        if (e.kind === "collect") { itemPickups.set(e.obj, 0); scene.pickupFx?.set(e.obj, { dy: 0, scale: 1, alpha: 1 }); }
        if (e.kind === "coin") {
          const object = scene.level.objects[e.obj];
          coinPickups.push(createCoinPickup({ x: e.x, y: e.y,
            outline: scene.collectedCoins?.has(e.obj) ?? false,
            randomX: Math.random() * 2 - 1, randomY: Math.random(),
            scale: object ? propFloat(object.props, P.SCALE, 1) : 1 }));
          // GD 2.209 pickup routine 0x1f2414..0x1f2510: two .3s circles.
          for (const [from, to] of [[25, 5], [5, 60]]) waves.push({
            kind: "coin", spec: { from, to, duration: 0.3, fadeIn: false, outline: false, lineWidth: 4 },
            x: e.x, y: e.y, t: 0, color: [255, 255, 255], alpha: 1,
          });
          const ord = coinOrdinal.get(e.index);
          if ((scoredBase && !safeMode()) && ord !== undefined) pending.take(ord);
        }
        continue;
      }
      // Never feed pickup events through orb color/type/streak consumers.
      if (e.kind === "pad" || e.kind === "orb") {
        const kicked = e.player === 0 ? sim.player : sim.dual?.player;
        if (kicked && (kicked.mode === "robot" || kicked.mode === "spider")) {
          kickAnim(e.player === 0 ? limbAnim.p1 : limbAnim.p2, kicked.mode, e.kind);
        }
      }
      if (e.kind === "orbTouch") {
        // `RingObject::spawnCircle` (win 0x4a1db0): `CCCircleWave(5, 55, 0.25,
        // no fade-in, ease out)` as an outline (`m_circleMode` 1) at the wave's
        // own defaults, white and 2 wide (`init`, 0x42920), on the ring
        waves.push({ kind: "orb", spec: { from: 5, to: 55, duration: 0.25, fadeIn: false, outline: true, lineWidth: 2 },
          x: e.x, y: e.y, t: 0, color: [255, 255, 255], alpha: 1 });
        continue;
      }
      if (e.kind !== "orb") continue;
      effectEvents.orb[e.player]++;
      const dash = e.id === 1704 || e.id === 1751;
      if (dash) effectEvents.dash[e.player]++;
      else (e.player === 0 ? pfx1 : pfx2)?.activateStreak();
      const type = OBJECT_DEFS.get(e.id)?.type ?? 11;
      const color = orbWaveColor(type)
        ?? (sim.triggers ? channelRgb(sim.triggers.rt, 1007) : [255, 255, 255]);
      waves.push({ kind: "orb", spec: { from: orbWaveFrom(type), to: ORB_WAVE_TO,
        duration: ORB_WAVE_DURATION, fadeIn: true, outline: false, lineWidth: 4 },
        x: e.x, y: e.y, t: 0, color, alpha: 1 });
    }
    ghostTrail.update(dt, !!sim.triggers?.rt.ghost && !gigaHack().noGhostTrail && !sim.dead && !sim.ended && !endSeq,
      [ghostPose[0], sim.dual && !sim.dual.dead ? ghostPose[1] : null]);
  };
  const drainEffects = (dt: number) => advancePresentation(dt, sim.effects.splice(0));
  /** this attempt's inputs, for the leaderboard's replay check (`gd/account.ts`) */
  const runLog = new RunRecorder();
  /**
   * Send the attempt that just ended to the leaderboard. Only a clean,
   * normal-mode run from the start of the level goes: any Giga-Hack cheat in
   * the attempt (`cheated`), safe mode included, keeps it off the board.
   */
  const sendRun = (percent: number) => {
    if (practice || cheated || safeMode() || !(scoredBase || onlineScored())) return;
    void submitRun(custom?.onlineId ? "online" : "main", custom?.onlineId ?? levelNum, percent, runLog.events.slice(), sim.steps);
  };
  /** a press reached the sim since the hitbox trail's last entry */
  let trailClick = false;
  const pressSim = () => {
    trailClick = true;
    runLog.press(sim.steps);
    if (macroMode === "record") macro.recordPress(sim.steps);
    simPress(sim, world);
    drainEffects(0);
  };
  /** Giga-Hack Replay: the recording for this level, and what is being done with it */
  const macro = new Macro();
  let macroMode: "off" | "record" | "play" = "off";
  /** Show Hitboxes Trail: where the player's box was, one entry per physics step */
  const hitboxTrail: { x: number; y: number; half: number; inner: number; rot: number; click: boolean }[] = [];
  /** entries that have left the front of `hitboxTrail`, so every other step keeps its place as the trail slides */
  let hitboxTrailShifted = 0;
  /** Show Layout: the objects that collide or act */
  const layoutObjs = new Set<number>([...world.colliders.map((c) => c.index), ...world.interactives.map((it) => it.obj)]);
  const coinItems = world.interactives.filter((it) => it.kind === "coin");
  /** Show Triggers: the level's trigger objects */
  const triggerObjs = scene.level.objects.filter((o) => isTrigger(o.id));
  let uncompleteAt = 0;
  /** the game's own camera shake (triggers, the level-complete effect) */
  const camShake = new CameraShake();
  let shakeClock = 0;
  let confirming = { pick: "", at: 0 };
  /** Frame Stepper: the frames stepped through, so `,` can go back */
  const frameBack: { snap: SimState; camY: number }[] = [];
  /** the Auto Clicker's own held state */
  let autoHeld = false;
  const stepGame = (camera = true) => {
    if (macroMode === "play") {
      for (const ev of macro.take(sim.steps)) {
        if (ev.press) pressSim();
        if (ev.hold !== undefined) holding = ev.hold;
      }
    } else {
      const gh = gigaHack();
      if (gh.autoClicker) {
        // Giga-Hack Auto Clicker: `acHold` frames down, `acRelease` up, a frame being four steps
        const down = sim.steps % ((gh.acHold + gh.acRelease) * 4) < gh.acHold * 4;
        if (down && !autoHeld) pressSim();
        if (down !== autoHeld) holding = autoHeld = down;
      } else if (autoHeld) { autoHeld = false; holding = false; }
      if (macroMode === "record") macro.recordHold(sim.steps, holding);
    }
    runLog.hold(sim.steps, holding);
    // Item Edit / Compare type 5 reads the attempt count (`getItemValue`)
    if (sim.triggers) sim.triggers.rt.attempts = attempts;
    simStep(sim, world, STEP, holding, warnDual);
    if (!sim.dead && !sim.ended) {
      const gh = gigaHack();
      if (gh.autoKill && percentNow() >= gh.autoKillAt) sim.dead = true;
      if (debugFlags.noclip && sim.steps > 0) {
        if (gh.noclipAccLimit && 100 * (1 - debugFlags.noclipSteps / sim.steps) < gh.noclipAcc) sim.dead = true;
        if (gh.noclipDeathLimit && debugFlags.noclipDeaths > gh.noclipMaxDeaths) sim.dead = true;
      }
    }
    // practice checkpoints are counted and dropped per physics step (see checkpoints.ts)
    if (practice && !sim.ended) checkpoints.step(sim, camY);
    drainEffects(STEP);
    // the first step can re-anchor the band (the sim settles the mode's frame), so settle once more
    if (camera && startPos && sim.steps === 1) settleStartCam();
    // A level that teleports the player on its opening step (B: a portal at
    // x -15 lifts it 970) starts with the view on the player, not on the
    // ground, chasing it up for a second. APPROXIMATION: what the game does
    // with the camera on a spawn teleport is not decoded; this treats it as a
    // StartPos, whose camera the port also starts settled.
    // Any teleport counts, however short (Day N Nite's is 415): nothing else
    // moves a player 30 units in its first four steps.
    else if (camera && sim.steps <= 4 && Math.abs(sim.player.y - spawnY) > 30) { spawnY = sim.player.y; settleStartCam(true); }
    // a teleport with Instant Camera: the view lands on the player at once
    else if (camera && sim.camSnap) settleStartCam(true);
    else if (camera) stepCameraY();
    sim.camSnap = false;
    if (!sim.ended) runSteps++;
  };

  let holding = false;
  /**
   * A press no step has seen yet. The frame loop runs its 240 Hz steps only
   * when the next frame is drawn, so a quick tap — down and up inside one
   * frame — used to arrive as "not holding" and was thrown away (USER-01:
   * "hard to micro click"). A release that comes before any step has seen the
   * press is held back until one has.
   */
  let pressUnseen = false;
  let releaseAfterStep = false;
  const press = () => {
    if (sim.dead && deadFor >= respawnDelay(sim.triggers?.rt.options.respawnTime)) retryRequested = true;
    if (!sim.dead && !paused && !completed) {
      const nowMs = performance.now();
      info.clicks.push(nowMs);
      info.totalClicks++;
    }
    // `EndPortalObject::triggerObject` disables the UI menu and
    // `lockPlayer` stops the player, so input does nothing from the trigger on
    if (paused || completed || sim.ended) return;
    audio.ensure();
    if (!musicStarted) startMusic();
    if (macroMode === "play") return;
    // a click during the death only asks for the retry: it is not a press of
    // the next attempt (it used to set `holding` with its release deferred to
    // a step that never ran while dead, so the new attempt began held down and
    // jumped into the same death, and never saw a fresh press for an orb)
    if (sim.dead) return;
    if (cbfActive()) { inputQueue.push(inputTime(), true); return; }
    applyPress();
    releaseAfterStep = false;
    pressUnseen = true;
  };
  /** the button going down, as the simulation takes it */
  const applyPress = () => {
    if (gigaHack().jumpHack) {
      // Jump Hack: the press is taken as if the icon stood on the ground
      sim.player.onGround = true;
      if (sim.dual) sim.dual.player.onGround = true;
    }
    holding = true;
    pressSim();
  };
  /**
   * Giga-Hack Click Between Frames, in its "Click on Steps" form: an input is
   * stamped with the time it was made and lands on the 240 Hz physics step that
   * covers that moment, instead of on the first step of the next drawn frame.
   * At 60 fps a frame is four steps, so presses that would all have been
   * rounded to the same step keep their real spacing. The physics is untouched
   * (no step is split), so replays and checkpoints behave as before.
   */
  const inputQueue = new StepInputQueue();
  const cbfActive = () => gigaHack().clickBetweenFrames && !manual && !gigaHack().frameStepper && !sim.dead && !paused;
  const inputTime = () => (globalThis.event as Event | undefined)?.timeStamp ?? performance.now();
  /** the wall-clock time the next physics step ends at */
  let stepClock = 0;
  /** hand the step about to run the inputs made before its end */
  const drainInputs = (stepWall: number) => {
    stepClock += stepWall;
    for (const down of inputQueue.take(stepClock)) {
      if (down) applyPress(); else holding = false;
    }
  };
  const release = () => {
    if (macroMode === "play") return;
    if (sim.dead) { holding = false; pressUnseen = false; releaseAfterStep = false; return; }
    if (cbfActive() || inputQueue.length) { inputQueue.push(inputTime(), false); return; }
    if (pressUnseen && !paused) { releaseAfterStep = true; return; }
    holding = false;
  };
  // Controls are rebuilt each frame, so retain the ID and input layer, not a
  // stale button/action. A canceled UI gesture must never turn into a jump.
  let pointer: {
    id: number; button: string | null; canceled: boolean;
    paused: boolean; completed: boolean; practice: boolean;
  } | null = null;
  const cancelPointer = () => {
    const active = pointer;
    pointer = null;
    if (!active) return;
    if (renderer.canvas.hasPointerCapture(active.id)) renderer.canvas.releasePointerCapture(active.id);
    if (jumpHolds.size === 0) release();
  };
  const pointerButton = (e: PointerEvent) => {
    if (!pointer || pointer.canceled || gameOptions || pointer.paused !== paused
      || pointer.completed !== completed || pointer.practice !== practice) return undefined;
    const { scale } = resolveView(renderer.canvas.width, renderer.canvas.height);
    const p = toDesignSpace(renderer.canvas, e.clientX, e.clientY, scale);
    return uiButtons.find(b => b.id === pointer!.button
      && Math.abs(p.x - b.x) <= b.w / 2 && Math.abs(p.y - b.y) <= b.h / 2);
  };
  /** the action a key is bound to (keybinds.ts); the binds are read live */
  const keyAction = (e: KeyboardEvent) => actionForKey(save.keybinds(), e.code);
  /**
   * Everything currently holding the jump down: bound keys ("k:Space") and
   * extra fingers ("p:<pointerId>"). The input is only released when the last
   * of them lets go, so rolling from one key or finger to another keeps the
   * hold, and each new one is a fresh press — as separate touches are in GD.
   */
  const jumpHolds = new Set<string>();
  const dropHold = (id: string) => {
    if (jumpHolds.delete(id) && jumpHolds.size === 0 && !pointer) release();
  };
  /**
   * Pausing must freeze the music too, not just the sim — otherwise the track
   * runs on under the menu and is out of sync with the level when you resume.
   * Everything that changes `paused` goes through here so no path can forget.
   */
  const setPaused = (v: boolean) => {
    // `PlayLayer::canPauseGame` refuses once the end animation has started
    // (`+0x3360`), until the results layer takes over
    if (v && sim.ended && !completed) return;
    paused = v;
    showBugReport(v);
    showUpdates(v);
    cancelPointer();
    if (v) { jumpHolds.clear(); release(); }
    void audio.setSuspended(v);
  };

  const chooseMenu = () => {
    const pick = menuEntries()[menuIndex];
    release();
    // --- the sourced pause row ---
    if (pick === "resume") { setPaused(false); return; }
    {
      // Giga-Hack Confirm Exit / Reset / Practice: the first click only asks
      const gh = gigaHack();
      const ask = pick === "quit" ? gh.confirmExit
        : pick === "practice" ? gh.confirmPractice
        : pick === "restart" || pick === "restartFull" ? gh.confirmRestart : false;
      if (ask && !(confirming.pick === pick && performance.now() - confirming.at < 2500)) {
        confirming = { pick, at: performance.now() };
        gigaHackToast("Click again to confirm");
        return;
      }
      confirming = { pick: "", at: 0 };
    }
    if (pick === "restart") { setPaused(false); reset(); return; }
    if (pick === "restartFull") {
      // `onRestartFull` restarts from the very beginning, dropping every
      // practice checkpoint rather than resuming from the last one
      bankProgress();
      checkpoints.list.length = 0;
      setPaused(false);
      // `PlayLayer::fullReset` zeroes the session's attempts and jumps before
      // it resets (`+80`/`+84`), so the restart reads "Attempt 1" again
      bankJumps();
      attempts = 0;
      sessionJumps = 0;
      reset();
      return;
    }
    if (pick === "practice") {
      // `onPracticeMode` records that the player has found the button, which
      // retires the pause menu's practice hint for good (`onNormalMode` does not)
      if (!practice) save.setSettings({ clickedPractice: true });
      // Bank what this run reached *under the mode it was played in* before
      // flipping, then zero it so `reset`'s own bank cannot re-file the same
      // progress against the other stat.
      bankProgress();
      best = 0;
      practice = !practice;
      setPaused(false);
      reset();
      return;
    }
    if (pick === "quit") {
      bankProgress();
      fade.go(() => { audio.stopMusic(); location.href = custom ? (custom.onlineId ? "?online=1" : BASE) : `?levels=1&sel=${levelNum}`; });
      return;
    }
    // --- the sourced results row ---
    if (pick === "replay") { setPaused(false); reset(); return; }
    if (pick === "restartCheckpoint") {
      // `onRestartCheckpoint` resumes from the last green diamond rather than
      // restarting the level, which is why it is practice-only
      setPaused(false);
      respawnAtCheckpoint();
      return;
    }
    setPaused(false);
  };

  addEventListener("keydown", (e) => {
    // Jukebox's popup has the keyboard while it is up
    if (jukeboxOpen()) { if (e.code === "Escape") closeJukebox(); return; }
    if (gameOptions) {
      if (e.code === "Escape") { e.preventDefault(); closeGameOptions(); }
      return;
    }
    const action = keyAction(e);
    if (e.code === "Escape" || action === "pause") {
      e.preventDefault();
      if (e.repeat) return;
      if (sim.ended && !completed) return;
      // Escape on the pause menu leaves the level: `PauseLayer::keyBackClicked`
      // (win 0x37ede0) goes to `tryQuit` (0x37e9c0), the menu button's path.
      // The pause keybind still toggles.
      if (completed || (paused && e.code === "Escape")) {
        menuIndex = menuEntries().indexOf("quit");
        chooseMenu();
        return;
      }
      setPaused(!paused);
      // the cursor starts on Resume, which is the middle of the sourced row
      menuIndex = PAUSE_ROW.findIndex((r) => r.id === "resume");
      menuKeys = false;
      return;
    }
    if (paused || completed) {
      // menu navigation while frozen
      const n = menuEntries().length;
      // The pause row is horizontal, so left/right move along it; up/down and
      // the completion menu's vertical list keep working too.
      if (e.code === "ArrowUp" || e.code === "KeyW" || e.code === "ArrowLeft" || e.code === "KeyA") {
        e.preventDefault();
        menuKeys = true;
        menuIndex = (menuIndex + n - 1) % n;
      } else if (e.code === "ArrowDown" || e.code === "KeyS"
        || e.code === "ArrowRight" || e.code === "KeyD") {
        e.preventDefault();
        menuKeys = true;
        menuIndex = (menuIndex + 1) % n;
      } else if (e.code === "Enter" || e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) chooseMenu();
      }
      return;
    }
    // Giga-Hack Frame Stepper: `.` advances one 60 Hz frame (four physics steps)
    if (e.code === "Period" && gigaHack().frameStepper && !sim.dead && !sim.ended) {
      e.preventDefault();
      frameBack.push({ snap: cloneSim(sim), camY });
      if (frameBack.length > 600) frameBack.shift();
      for (let i = 0; i < 4 && !sim.dead; i++) stepGame();
      return;
    }
    // ... and `,` takes one back
    if (e.code === "Comma" && gigaHack().frameStepper && frameBack.length) {
      e.preventDefault();
      const f = frameBack.pop()!;
      restoreSim(sim, f.snap);
      lockView = null;
      camY = f.camY;
      deadFor = 0;
      return;
    }
    // Q / E: previous / next start position, the real beginning included
    if ((e.code === "KeyQ" || e.code === "KeyE") && startList.length && !params.has("x") && gigaHack().startPosSwitcher) {
      e.preventDefault();
      if (!e.repeat) switchStartPos(e.code === "KeyE" ? 1 : -1);
      return;
    }
    // Z places a checkpoint and X removes the last one — the original's Steam
    // keys, and the defaults here. Both are practice-only. A dead player cannot
    // place one (`markCheckpoint`, win 0x3b7580) but can still delete
    // (`removeCheckpoint`, 0x3b7f00, has no such test).
    if (action === "placeCheckpoint" || action === "removeCheckpoint") {
      if (!practice) return;
      e.preventDefault();
      if (e.repeat) return;
      if (action === "placeCheckpoint") {
        if (!save.settings().disableCheckpoints) checkpoints.place(sim, camY, true);
      } else checkpoints.remove();
      return;
    }
    if (action === "restart") {
      e.preventDefault();
      if (!e.repeat && !sim.ended) { jumpHolds.clear(); release(); reset(); }
      return;
    }
    if (action !== "jump") return;
    e.preventDefault();
    if (!e.repeat) { jumpHolds.add(`k:${e.code}`); press(); } else holding = true;
  });
  // by code, not by action: a key rebound while held must still let go
  addEventListener("keyup", (e) => dropHold(`k:${e.code}`));
  renderer.canvas.style.touchAction = "none";
  addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    // Popup menus and slider thumbs claim their own gestures before this handler.
    if (gameOptions || e.target !== renderer.canvas) return;
    if (pointer) {
      // a second finger while the first is still down: another press. Buttons
      // stay with the first finger, so a stray thumb cannot hit Pause.
      if (e.pointerType !== "touch" || paused || completed || sim.ended) return;
      e.preventDefault();
      jumpHolds.add(`p:${e.pointerId}`);
      press();
      return;
    }
    e.preventDefault();
    const canvas = renderer.canvas;
    const { scale } = resolveView(canvas.width, canvas.height);
    const { x, y } = toDesignSpace(canvas, e.clientX, e.clientY, scale);
    const button = uiButtons.find(b => Math.abs(x - b.x) <= b.w / 2 && Math.abs(y - b.y) <= b.h / 2);
    pointer = { id: e.pointerId, button: button?.id ?? null, canceled: false, paused, completed, practice };
    canvas.setPointerCapture(e.pointerId);
    if (button) release();
    else if (!paused && !completed && !sim.ended) press();
  });
  addEventListener("pointermove", (e) => {
    if (pointer?.id !== e.pointerId || !pointer.button) return;
    if (!renderer.canvas.hasPointerCapture(e.pointerId) || !pointerButton(e)) pointer.canceled = true;
  });
  addEventListener("pointerup", (e) => {
    dropHold(`p:${e.pointerId}`);
    if (pointer?.id !== e.pointerId || e.button !== 0) return;
    // Explicit release can precede delivery of `lostpointercapture`.
    const button = renderer.canvas.hasPointerCapture(e.pointerId) ? pointerButton(e) : undefined;
    cancelPointer();
    if (button) {
      uiButtons = [];
      button.action();
    }
  });
  addEventListener("pointercancel", (e) => {
    dropHold(`p:${e.pointerId}`);
    if (pointer?.id === e.pointerId) cancelPointer();
  });
  renderer.canvas.addEventListener("lostpointercapture", (e) => {
    if (pointer?.id === e.pointerId) cancelPointer();
  });
  addEventListener("blur", () => setPaused(true));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) setPaused(true);
  });

  const emitCol: [number, number, number, number] = [1, 1, 1, 1];
  /** one emitter's particles, with its plist's texture and blend */
  const drawEmitter = (e: CCEmitter) => {
    if (gigaHack().noParticles) return;
    const t = e.cfg.texture === "circle.png" ? fxTex.circle : fxTex.square;
    const add = e.cfg.additive;
    e.forEach((q) => {
      if (add) additiveQuad(q, 1, emitCol);
      else { emitCol[0] = q.r; emitCol[1] = q.g; emitCol[2] = q.b; emitCol[3] = q.a; }
      renderer.draw(t.tex, t.texW, t.texH, t.frame, q.x, q.y, q.size, q.size, q.rot,
        emitCol[0], emitCol[1], emitCol[2], emitCol[3], add ? "particleAdd" : "normal");
    });
  };
  /**
   * A `CCMotionStreak` ribbon: one quad per segment, the texture across the
   * width and along the length, each point's opacity its fade state.
   * APPROXIMATION: additive — `updateStreakBlend` was not decoded.
   */
  const drawStreak = (st: MotionStreak, col: readonly [number, number, number]) => {
    // (a solid wave trail is one flat colour: the streak's
    // own fading colour is not laid over it)
    const sgh = gigaHack();
    if (st.count < 2 || sgh.noTrail || (player.mode === "wave" && (sgh.noTrailBehindWave || sgh.solidWaveTrail))) return;
    let px0 = 0, py0 = 0, px1 = 0, py1 = 0, pa = 0, pv = 0;
    const t = fxTex.streak;
    st.forEachPair((q, i) => {
      if (i > 0) {
        // A10, sourced: `PlayerObject::updateStreakBlend` (m1 `0x375668`) sets
        // (GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA) — ordinary alpha — and only
        // swaps in (GL_SRC_ALPHA, GL_ONE) when the layer's streak-blend flag
        // (`[0x32c]`) is on. That flag is zero-initialised and the only thing
        // that sets it is a 2.2 options trigger (2899 key 159), which none of
        // the 22 levels carries, so the classic levels draw it with plain alpha.
        renderer.drawQuadRaw(t.tex, sim.triggers?.rt.options.streakAdditive ? "additive" : "normal",
          px0, py0, 0, pv, pa, q.x0, q.y0, 0, q.v, q.alpha,
          q.x1, q.y1, 1, q.v, q.alpha, px1, py1, 1, pv, pa,
          col[0] / 255, col[1] / 255, col[2] / 255);
      }
      px0 = q.x0; py0 = q.y0; px1 = q.x1; py1 = q.y1; pa = q.alpha; pv = q.v;
    });
  };
  /** `HardStreak`: the wave trail, a wide pass and a narrow core (see `WaveTrail`) */
  const drawWaveTrail = (w: WaveTrail) => {
    if (!w.active || gigaHack().noWaveTrail) return;
    w.clearBehind(player.x - resolveView(renderer.canvas.width, renderer.canvas.height).viewW);
    const gh = gigaHack();
    // Custom Wave Trail changes the two colours and nothing else: the wide
    // pass takes the primary, the narrow core the secondary (white in the game)
    const rgb = (h: string, d: readonly number[]) => {
      if (!gh.customWaveTrail || !/^#[0-9a-f]{6}$/i.test(h)) return d;
      const v = parseInt(h.slice(1), 16);
      return [v >> 16, (v >> 8) & 255, v & 255];
    };
    const c = rgb(gh.waveTrailColor, w.color), c2 = rgb(gh.waveTrailColor2, [255, 255, 255]);
    const k = gh.waveTrailSize;
    const [outer, inner] = waveTrailHalfWidths(scene.audioPulse ?? 0.5);
    const passes: [number, number, number, number, number][] = [
      [outer * k, 1, c[0] / 255, c[1] / 255, c[2] / 255],
      [inner * k, 0.65, c2[0] / 255, c2[1] / 255, c2[2] / 255],
    ];
    if (gh.solidWaveTrail) passes.length = 1;
    // `updateStroke` (win 0x2b8ef0) draws one quad per segment. Its offset is
    // the segment's own perpendicular (0x2b928f-0x2b92ff); each end is then
    // pushed out along the segment by width x tan(slope) on one side only
    // (0x2b943a-0x2b95d3) - the outside of the turn, where it meets the next
    // segment's in a point - while the inside keeps the plain perpendicular
    // and the two quads overlap there. The narrow white pass pulls that inside
    // end in by the same amount instead, so its quads meet without overlapping.
    // (Joining both sides through one shared mitre folded the quad over
    // whenever the newest segment was shorter than the mitre, which threw a
    // spike out of the trail at every turn.) APPROXIMATION: the small forward
    // shift the game gives the head point (0x2b9366-0x2b9416) is left out.
    const pts: number[] = [];
    w.forEachSegment((x0, y0, x1, y1) => {
      if (pts.length === 0) pts.push(x0, y0);
      pts.push(x1, y1);
    });
    const n = pts.length / 2;
    if (n < 2) return;
    // each segment's unit direction and length
    const dx: number[] = [], dy: number[] = [], len: number[] = [];
    for (let i = 0; i + 1 < n; i++) {
      const ex = pts[2 * i + 2] - pts[2 * i], ey = pts[2 * i + 3] - pts[2 * i + 1];
      const l = Math.hypot(ex, ey);
      dx.push(l > 0 ? ex / l : 1); dy.push(l > 0 ? ey / l : 0); len.push(l);
    }
    // at each inner point: which side is outside the turn (+1 left of travel,
    // -1 right, 0 straight) and tan of half the turn, capped as a mitre limit
    const side: number[] = [0], reach: number[] = [0];
    for (let i = 1; i + 1 < n; i++) {
      const cross = dx[i - 1] * dy[i] - dy[i - 1] * dx[i], dot = dx[i - 1] * dx[i] + dy[i - 1] * dy[i];
      side.push(len[i - 1] === 0 || len[i] === 0 ? 0 : -Math.sign(cross));
      reach.push(Math.min(4, Math.abs(cross) / Math.max(1e-6, 1 + dot)));
    }
    side.push(0); reach.push(0);
    passes.forEach(([half, a, r, g, b], pass) => {
      if (half <= 0) return;
      for (let i = 0; i + 1 < n; i++) {
        if (len[i] === 0) continue;
        const x0 = pts[2 * i], y0 = pts[2 * i + 1], x1 = pts[2 * i + 2], y1 = pts[2 * i + 3];
        const ux = dx[i], uy = dy[i], px = -uy * half, py = ux * half;
        // how far each end's left / right corner slides along the segment
        // (positive = outward, past the point)
        const slide = (at: number, left: boolean) => {
          const out = side[at] === (left ? 1 : -1);
          if (out) return reach[at] * half;
          return pass === 0 || side[at] === 0 ? 0 : -Math.min(reach[at] * half, len[i] / 2);
        };
        const aL = slide(i, true), aR = slide(i, false), bL = slide(i + 1, true), bR = slide(i + 1, false);
        renderer.drawQuadRaw(white.tex, "normal",
          x0 - ux * aL + px, y0 - uy * aL + py, 0, 0, a, x1 + ux * bL + px, y1 + uy * bL + py, 1, 0, a,
          x1 + ux * bR - px, y1 + uy * bR - py, 1, 1, a, x0 - ux * aR - px, y0 - uy * aR - py, 0, 1, a, r, g, b);
      }
    });
  };

  let last = performance.now();
  /** tooling: the last 120 loop times, ms (`info.loopMs`) */
  const loopMs = new Float64Array(120);
  let loopI = 0;
  /**
   * The mirror portal's screen flip (`GJBaseGameLayer::toggleFlipped` m1
   * 0x100308): `m_cameraFlip` eases to 1 (mirrored) or 0 over 0.4 s, easing 1
   * at rate 1.2, and while it runs every object is drawn at
   * `lerp(x, mirror(x), k)` about the view centre (`update` +0x123eb4,
   * `screenFlipObject` 0xa67b8) — a horizontal squash through zero, not a snap.
   */
  let flipK = 0, flipFrom = 0, flipTo = 0, flipT = 1, flipLastX = 0;
  /** the HUD's layout from the most recent frame, for the browser harnesses */
  let lastHudGeometry: ReturnType<typeof hudGeometry> | null = null;
  let acc = 0;

  /**
   * Giga-Hack Show Trajectory: two copies of the simulation are run ahead, one
   * with the button held and one with it released, and their paths drawn as
   * dots — green for holding, red for letting go, a cross where a copy dies.
   */
  const drawTrajectory = () => {
    if (!gigaHack().showTrajectory || sim.dead || sim.ended || completed) return;
    const noclip = debugFlags.noclip;
    debugFlags.noclip = false;
    for (const hold of [true, false]) {
      const c = cloneSim(sim);
      if (hold && !holding) simPress(c, world);
      const [r, g, b] = hold ? [0.3, 1, 0.45] : [1, 0.35, 0.3];
      for (let i = 1, n = gigaHack().trajectoryLen; i <= n && !c.dead && !c.ended; i++) {
        simStep(c, world, STEP, hold);
        if (i % 3 === 0 || c.dead) {
          const d = c.dead ? 9 : 3;
          renderer.draw(white.tex, 2, 2, white.frame, c.player.x, c.player.y, d, d, c.dead ? Math.PI / 4 : 0, r, g, b, 0.9);
        }
      }
    }
    debugFlags.noclip = noclip;
  };

  // --- Giga-Hack status labels: lines of text, drawn with the game's font like the Info Label ---
  const sessionStart = performance.now();
  let maxCps = 0;
  type StatusLine = { text: string; r: number; g: number; b: number; corner: number; dot: boolean; scale: number; opacity: number };
  const statusLines = (): StatusLine[] => {
    const gh = gigaHack();
    const lines: StatusLine[] = [];
    if (!gh.labels || gh.hideStatus) return lines;
    // each field's own corner (0 follows Show Status' Position), size, opacity and tint
    const opts = gh as unknown as Record<string, number | string | boolean>;
    let cur = "";
    const on = (id: string) => (cur = id, opts[id] === true);
    const add = (text: string, r = 1, g = 1, b = 1, dot = false) => {
      const pos = cur ? opts[cur + "Pos"] as number : 0;
      const hex = cur ? String(opts[cur + "Color"]) : "";
      const v = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0xffffff;
      lines.push({ text, r: r * (v >> 16) / 255, g: g * ((v >> 8) & 255) / 255, b: b * (v & 255) / 255,
        corner: pos === 0 ? gh.labelCorner : pos - 1, dot,
        scale: cur ? opts[cur + "Scale"] as number : 1, opacity: cur ? opts[cur + "Opacity"] as number : 1 });
    };
    if (on("lblMessage") && gh.message) add(gh.message);
    if (on("lblTestmode") && testMode) add("Testmode", 1, 0.6, 0.2);
    if (on("lblCheat")) { if (cheated) add("Cheating", 1, 0.25, 0.25, gh.cheatDot); else add("Legit", 0.3, 1, 0.4, gh.cheatDot); }
    if (on("lblFps")) add(`FPS: ${Math.round(info.fps)}`);
    if (on("lblCps")) {
      const now = performance.now();
      const cps = info.clicks.filter((t) => now - t <= 1000).length;
      if (cps > maxCps) maxCps = cps;
      // green (or the chosen colour) while the button is down, as Mega Hack's counter does
      const [cr, cg, cb] = holding ? (CPS_CLICK_COLORS[gh.cpsClickColor] ?? CPS_CLICK_COLORS[0]).rgb : [1, 1, 1];
      add(`${cps}/${maxCps} CPS`, cr, cg, cb);
    }
    if (on("lblBest")) add(`Best Run: ${info.runFrom.toFixed(0)}-${info.runTo.toFixed(0)}%`);
    if (on("lblNoclip") && debugFlags.noclip) {
      const acc = sim.steps > 0 ? 100 * (1 - debugFlags.noclipSteps / sim.steps) : 100;
      add(`Accuracy: ${acc.toFixed(2)}%`);
    }
    if (on("lblNoclipDeaths") && debugFlags.noclip) add(`Deaths: ${debugFlags.noclipDeaths}`);
    if (on("lblAttempts")) add(`Attempt ${attempts}`);
    if (on("lblJumps")) add(`Jumps: ${sessionJumps}`);
    if (on("lblTime")) add(`Time: ${(sim.steps * STEP).toFixed(2)}`);
    if (on("lblPercent")) add(`${percentNow().toFixed(2)}%`);
    if (on("lblClock")) add(new Date().toLocaleTimeString());
    if (on("lblFrame")) add(`Frame: ${sim.steps}`);
    if (on("lblPosition")) add(`X: ${sim.player.x.toFixed(1)} Y: ${sim.player.y.toFixed(1)}`);
    if (on("lblVelocity")) add(`Vel: ${sim.player.yVel.toFixed(1)}`);
    if (on("lblMode")) {
      const p = sim.player;
      add(`${p.mode}${p.mini ? " mini" : ""}${p.gravityFlipped ? " flipped" : ""} ${(sim.run.speed / SPEEDS[1]).toFixed(2)}x`);
    }
    if (on("lblSession")) {
      const t = Math.floor((performance.now() - sessionStart) / 1000);
      add(`Session: ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`);
    }
    cur = "";
    if (gh.speedhack && gh.speed !== 1) add(`Speed: ${gh.speed.toFixed(2)}x`);
    if (on("lblDead") && sim.dead) add("Dead", 1, 0.25, 0.25);
    if (on("lblReplay") && macroMode !== "off") add(macroMode === "record" ? "Recording" : "Playing", 1, 0.8, 0.3);
    return lines;
  };

  // --- Giga-Hack buttons ---
  const MACRO_KEY = `giga-hack-macro-${custom?.onlineId ?? levelNum}`;
  try {
    const stored = JSON.parse(localStorage.getItem(MACRO_KEY) ?? "null");
    if (Array.isArray(stored)) macro.events = stored;
  } catch { /* no recording */ }
  const storeMacro = () => {
    try { localStorage.setItem(MACRO_KEY, JSON.stringify(macro.events)); } catch { /* storage off */ }
  };
  let wantScreenshot = false;
  // Noclip Tint's wash, over the canvas
  const tint = document.createElement("div");
  tint.style.cssText = "position:fixed;inset:0;z-index:9;background:#f00;opacity:0;pointer-events:none";
  document.body.appendChild(tint);
  let tintSeen = 0;
  setGigaHackActionHandler((action) => {
    if (action === "replayRecord") {
      if (macroMode === "record") { macroMode = "off"; storeMacro(); }
      else { macroMode = "record"; macro.events = []; reset(); }
    } else if (action === "replayPlay") {
      if (macroMode === "play") { macroMode = "off"; holding = false; }
      else if (macro.events.length) {
        if (macroMode === "record") storeMacro();
        macroMode = "play";
        cheated = true;
        reset();
        cheated = true;
      }
    } else if (action === "replayClear") {
      macroMode = "off";
      macro.events = [];
      try { localStorage.removeItem(MACRO_KEY); } catch { /* storage off */ }
    } else if (action === "replayExport") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ level: custom?.onlineId ?? levelNum, tps: 240, events: macro.events })], { type: "application/json" }));
      a.download = `giga-hack-macro-${custom?.onlineId ?? levelNum}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } else if (action === "replayImport") {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,application/json";
      input.addEventListener("change", async () => {
        try {
          const data = JSON.parse(await input.files![0].text());
          const events = Array.isArray(data) ? data : data.events;
          if (!Array.isArray(events) || events.some((e) => typeof e?.step !== "number")) throw new Error("not a Giga-Hack recording");
          macroMode = "off";
          macro.events = events;
          storeMacro();
        } catch (err) { console.warn("Giga-Hack: could not import the recording", err); }
      });
      input.click();
    } else if (action === "uncomplete") {
      if (custom) gigaHackToast("Only the main levels keep stats");
      else if (performance.now() - uncompleteAt > 2500) { uncompleteAt = performance.now(); gigaHackToast("Click again to wipe this level's stats"); }
      else { uncompleteAt = 0; save.resetLevel(levelNum); best = 0; attempts = 1; gigaHackToast("Level stats wiped"); }
    } else if (action === "instantComplete") {
      // put the player on the level's end and let one step see it; a cheat, so nothing is saved
      if (!sim.dead && !sim.ended) {
        cheated = true;
        const noclip = debugFlags.noclip;
        debugFlags.noclip = true;
        sim.player.x = Math.max(sim.player.x, sim.levelLength - 250);
        stepGame();
        debugFlags.noclip = noclip;
      }
    } else if (action === "killPlayer") { if (!sim.dead && !sim.ended) sim.dead = true; }
    else if (action === "togglePractice") { bankProgress(); best = 0; practice = !practice; reset(); }
    else if (action === "screenshot") wantScreenshot = true;
    else if (action === "restart") reset();
  });

  const loop = () => {
    const now = performance.now();
    // Giga-Hack FPS limit: frames that come too soon are skipped whole
    if (gigaHack().fpsLimit && now - last < 1000 / gigaHack().fps - 1) { requestAnimationFrame(loop); return; }
    let frame = (now - last) / 1000;
    last = now;
    if (frame > MAX_FRAME) frame = MAX_FRAME;
    // --- Giga-Hack, per frame ---
    const gh = gigaHack();
    debugFlags.noclip = params.get("noclip") === "1" || gh.noclip;
    checkpoints.quick = gh.quickCheckpoints;
    checkpoints.unlimited = gh.checkpointLimit;
    if (pfx1) pfx1.forceStreak = gh.trailAlwaysOn;
    if (pfx2) pfx2.forceStreak = gh.trailAlwaysOn;
    if (jukeBtn) jukeBtn.style.display = paused && !completed && !gigaHackOpen() ? "block" : "none";
    renderer.canvas.style.cursor = gh.lockCursor && !paused && !gigaHackOpen() && !sim.ended ? "none" : "";
    debugFlags.hazardScale = gh.hitboxMultiplier ? gh.hitboxScale : 1;
    // Noclip Tint: a red wash that fades, set off by each skipped death
    if (gh.noclipTint && debugFlags.noclip && debugFlags.noclipSteps !== tintSeen) tint.style.opacity = "0.28";
    else if (tint.style.opacity !== "0") tint.style.opacity = String(Math.max(0, Number(tint.style.opacity) - frame * 1.6));
    tintSeen = debugFlags.noclipSteps;
    if (cheating(gh)) cheated = true;
    const speedMul = gameSpeed(gh);
    audio.setMusicRate(gh.speedhackAudio ? speedMul : 1);
    const wallFrame = frame;
    frame *= speedMul;
    const cosmeticWallTime = sim.dead || sim.ended ? frame : 0;
    if (wallFrame > 0) info.fps += (1 / wallFrame - info.fps) * 0.1;
    // the camera's per-frame eases (a static's follow, the sideways chase) run on
    // the time the simulation covered: the wall-clock frame in play, but in a
    // replay (`?manual=1`) the browser's frame time has nothing to do with the
    // four steps each `stepTick` / `followTrace` call advances
    const camFrame = manual ? Math.max(0, runSteps - camSteps) * STEP : frame;
    camSteps = runSteps;
    {
      const target = sim.run.mirrored && !gh.noMirror ? 1 : 0;
      // a restart (or checkpoint load) resets it with `noEffects`: no ease
      const jumpedBack = sim.player.x < flipLastX - 60;
      flipLastX = sim.player.x;
      if (jumpedBack) { flipK = flipFrom = flipTo = target; flipT = 1; }
      if (target !== flipTo) { flipFrom = flipK; flipTo = target; flipT = 0; }
      if (flipT < 1) {
        flipT = Math.min(1, flipT + (paused || completed ? 0 : frame / 0.4));
        flipK = flipFrom + (flipTo - flipFrom) * easedValue(flipT, 1, 1.2);
      } else flipK = flipTo;
    }

    if (paused || completed) {
      // frozen: keep rendering so the overlay and the banner stay visible
    } else if (manual || gh.frameStepper) {
      // Giga-Hack Frame Stepper freezes the level the same way; `.` steps it.
      // `?manual=1`: the simulation is driven by __play.stepTick() instead of
      // wall-clock time, so a recorded run replays here exactly as it did in
      // the headless search. Rendering still runs every frame.
    } else if (sim.dead) {
      deadFor += frame;
      // `Auto-Retry` off: the player restarts with a press once the death has played out
      if (deadFor >= respawnDelay(sim.triggers?.rt.options.respawnTime) && (save.settings().autoRetry || retryRequested)) {
        retryRequested = false;
        if (practice && checkpoints.length) respawnAtCheckpoint();
        else reset();
        // the new attempt starts held only while a button is still down
        holding = jumpHolds.size > 0 || (pointer !== null && pointer.button === null);
        pressUnseen = false;
        releaseAfterStep = false;
      }
    } else {
      // the steps of this frame cover the wall-clock time since the last one
      stepClock = now - wallFrame * 1000;
      // a Time Warp above 1 runs more steps in the frame, each still 1/240
      const warp = timeWarpSteps(sim);
      const stepWall = STEP * 1000 / speedMul / warp;
      acc = advanceFixedSteps(acc, frame * warp, () => {
        if (inputQueue.length) drainInputs(stepWall); else stepClock += stepWall;
        stepGame();
        if (gh.autoPickupCoins && !sim.dead) {
          // Auto Pickup Coins: a coin the player has drawn level with is taken
          for (const it of coinItems) {
            if (it.x <= player.x && !sim.collected.has(it.index)) {
              sim.collected.add(it.index);
              sim.destroyed.add(it.obj);
              sim.effects.push({ kind: "coin", player: 0, obj: it.obj, id: it.id, index: it.index, x: it.x, y: it.y });
            }
          }
        }
        if (gh.hitboxTrail) {
          const k = player.mini ? MINI_SCALE : 1;
          hitboxTrail.push({ x: player.x, y: player.y, half: hitboxHalf(player), inner: PLAYER_INNER_HALF * k, rot: hitboxSpin(player), click: trailClick });
          trailClick = false;
          while (hitboxTrail.length > gh.hitboxTrailLen) { hitboxTrail.shift(); hitboxTrailShifted++; }
        } else if (hitboxTrail.length) hitboxTrail.length = 0;
        pressUnseen = false;
        if (releaseAfterStep) { releaseAfterStep = false; holding = false; }
        return !sim.dead;
      });
      if (progX(player.x) > best) best = progX(player.x);
    }

    bankJumps();

    // Gameplay particles/actions advance inside stepGame/drainEffects. Only
    // death/end remnants and screen-space effects use wall time here.
    if (!paused) {
      // activations the original announces from inside the rules — an orb
      // fired, a pad launched, gravity flipped, the speed changed — read off
      // the sim's state rather than added to it
      // A13: orb events, including multi-activate orbs, were drained per step.
      // Death/end stop simulation time; let already-created cosmetic actions
      // finish on wall time, including in manual mode. Pause freezes both.
      if (sim.dead || sim.ended) advancePresentation(cosmeticWallTime);
      for (const idx of sim.touching) {
        if (seenPads.has(idx) || world.interactives[idx]?.kind !== "pad") continue;
        pfx1?.activateStreak();
      }
      seenPads.clear();
      for (const idx of sim.touching) seenPads.add(idx);
      if (player.gravityFlipped !== seenFlip) pfx1?.activateStreak();
      seenFlip = player.gravityFlipped;
      if (run.speed !== seenSpeed && fxLib) {
        // `GJBaseGameLayer::playSpeedParticle`: screen space, just off the right edge
        const k = (SPEEDS as readonly number[]).indexOf(run.speed);
        if (k >= 0) oneShots.add(oneShot(fxLib, speedEffectFor(k), 0, 0), true, true);
      }
      seenSpeed = run.speed;


      // `showCompleteEffect`'s `shakeCamera(1.755, 3, 0)`, held like a trigger's
      // and a shake trigger (1520) in flight: both are the game's `shakeCamera`
      const rtShake = sim.triggers?.rt.shake;
      shakeClock += frame;
      if (endSeq?.shaking() && !gh.noEndShake) camShake.update(true, COMPLETE_SHAKE_STRENGTH, 0, shakeClock);
      else camShake.update(!!rtShake && rtShake.remaining > 0, rtShake?.strength ?? 0, rtShake?.interval ?? 0, shakeClock);
      shake.update(frame);
      if (gh.noShake) { shake.reset(); camShake.update(false, 0, 0, shakeClock); }
      if (explode) explode.t += frame;
    }

    if (sim.dead && !deathPlayed) {
      deathPlayed = true;
      // `destroyPlayer`: a normal-mode death above the saved best shows the popup.
      // The save is only written at the next reset, so it still holds the old best.
      if (((scoredBase || onlineScored()) && !safeMode()) && shouldShowNewBest({
        percent: percentNow(), savedBest: bestStats().normal, practice,
      })) {
        const pct = deathPercent(percentNow());
        // `destroyPlayer` -> `awardCurrencyForLevel`: the new stretch pays its orbs
        const orbs = awardOrbs(orbKey, orbBase, pct);
        if (!gh.noNewBest) newBest = { t: 0, percent: pct, orbs };
        sendRun(pct);
      }
      if (macroMode === "play") { macroMode = "off"; holding = false; }
      // `playDeathEffect`, death effect 1: the sprite, the particles, two waves
      const dead = sim.dual?.dead ? sim.dual.player : player;
      const size = dead.mini ? MINI_SCALE : 1;
      const s8 = deathVehicleScale(size);
      explode = {
        t: 0,
        first: Math.random() > 0.5 ? 1 : 0,
        delay: DEATH_FRAME_DELAY + Math.random() * DEATH_FRAME_DELAY_VAR,
        scale: s8 * (DEATH_SCALE + (2 * Math.random() - 1) * DEATH_SCALE_VAR),
        rot: (2 * Math.random() - 1) * DEATH_ROTATION_VAR,
      };
      if (fxLib && !gh.noDeathEffect) oneShots.add(deathExplosion(fxLib, dead.x, dead.y, size));
      for (const w of gh.noDeathEffect ? [] : DEATH_WAVES) {
        waves.push({
          spec: { from: w.from * s8, to: w.to * s8, duration: w.duration, fadeIn: false,
            outline: false, lineWidth: 4 },
          x: dead.x, y: dead.y, t: 0, color: w.color, alpha: w.opacity,
        });
      }
      pfx1?.stopAll();
      pfx2?.stopAll();
      if (!gh.noDeathEffect) shake.add(DEATH_SHAKE);
      // Options trigger 575 keeps the music going, 576 skips the death sound
      const opts = sim.triggers?.rt.options;
      if (!opts?.audioOnDeath) audio.stopMusic();
      if (!opts?.noDeathSFX) void audio.playSfx(SFX.death);
    }
    if (!sim.dead) deathPlayed = false;

    renderer.resize();
    // GD switches between fixed-height and fixed-width by aspect ratio, so the
    // visible world height is not always 320 — a narrow window shows more of it
    const { scale, viewW, viewH } = resolveView(renderer.canvas.width, renderer.canvas.height);

    // --- the ending (presentation; `sim.ended` is the rule) ---
    if (sim.ended && !endSeq) {
      // `checkForEnd` re-reads the portal's height before triggering it
      // An End trigger (3600) flies the player to its target instead
      // (`sim.endAt`, `EndSequence`'s `trigger`)
      // (the camera is left where it is: `playPlatformerEndAnimationToPos` does not move it)
      portalY = sim.endByTrigger ? camY + viewH / 2 : endPortalY(camY + viewH / 2, player.mode === "ship");
      endSeq = new EndSequence({
        practice,
        start: { x: player.x, y: player.y },
        startP2: sim.dual ? { x: sim.dual.player.x, y: sim.dual.player.y } : undefined,
        portal: sim.endAt ? { x: sim.endAt.x, y: sim.endAt.y }
          : sim.endByTrigger ? { x: player.x, y: player.y } : { x: L, y: portalY },
        trigger: sim.endAt && { noEffects: sim.endAt.noEffects, noSFX: sim.endAt.noSFX, instant: sim.endAt.instant },
        viewW, viewH,
      });
      endCamY0 = camY;
      release();
      // the level is complete the moment the ending triggers: the game banks
      // 100 however far short of the portal the player was locked
      best = L;
    }
    if (endSeq && !paused) {
      for (const ev of endSeq.update(frame)) {
        if (ev === "complete") {
          // `levelComplete`: the save, and — outside practice — the sfx from
          // `showCompleteEffect`. The music is not stopped: the original only
          // sets its loop count to 0 (`FMOD::Channel::setLoopCount(0)`), and
          // fades it out only for a level whose settings ask (kA16, unset in
          // all 22), so the song plays on under the results.
          bankProgress();
          track("level_complete", { level: levelLabel(levelNum, custom), practice });
          // a normal-mode completion pays the rest of the level's orbs
          if (!practice && (scoredBase || onlineScored()) && !safeMode()) awardOrbs(orbKey, orbBase, 100);
          sendRun(100);
          // `recordCoin` refuses practice pickups itself; the guard keeps the
          // pending buffer from being written at all outside normal mode
          if ((!practice || (gigaHack().coinsInPractice && scoredBase)) && !safeMode()) {
            for (const ord of pending.ordinals()) save.recordCoin(levelNum, ord, false);
          }
          pending.clear();
          if (!practice && endSeq.sfx) void audio.playSfx(SFX.complete);
        } else if (ev === "text" && fxLib) {
          // `showCompleteText` +432..792: two levelComplete01 bursts at the
          // banner, the first tinted the player's colour
          const b1 = oneShot(fxLib, "levelComplete01", 0, 35, strongCol1);
          oneShots.add(b1, true);
          oneShots.add(oneShot(fxLib, "levelComplete01", 0, 35), true);
        } else if (ev === "endLayer") {
          completed = true;
          endText = randomEndText();
          endT = 0;
          menuIndex = 0;
          menuKeys = false;
        }
      }
    }
    /** where player 1 is drawn: the pull's pose once the ending has begun */
    const pose1 = endSeq?.pose(1);
    const drawX = pose1 ? pose1.x : player.x;
    // the player rides `winW / 2 - 75` in from the left edge (`cameraLeftFor`),
    // clamped so the left edge never passes `levelLength - winW`: the end
    // portal comes to rest on the right edge and the camera stops
    // Rotate Gameplay (Dash): travel may run along y or leftward.
    // `updateCamera` (m1 0x124b80..0x124bdc) takes the lead from the gameplay
    // offsets — `[0x2a4]` (x) and `[0x2ac]` (y), both 75 by default
    // (`restoreDefaultGameplayOffsetX/Y`, m1 0x120ffc/0x121018) — and puts it
    // on the travel axis: y when sideways, x otherwise, negated when going
    // left (`[0x972]`). So the 75-unit lead along the direction of travel is
    // the game's, divided by the camera zoom (`[0x1a8]` = `m_gameState
    // .m_cameraZoom`, written by the zoom update at m1 0x120a90) unless the
    // offset's flag (`[0x2a8]`/`[0x2b0]`) is set: a zoomed-out view leads by
    // 75 / zoom world units. APPROXIMATION (FIDELITY A-list): the off-axis
    // follow in turned play is still the port's own.
    const leadZoom = ghZoom(sim.triggers?.rt?.zoom);
    // a Gameplay Offset trigger (2901) replaces the 75 on either axis and can
    // switch the division by zoom off
    const gOff = sim.triggers?.rt?.gameplayOffset;
    const leadBase = gOff ? (player.sideways ? gOff.y : gOff.x) : CAMERA_LEAD;
    const lead = gOff && (player.sideways ? gOff.fy : gOff.fx) ? leadBase : leadBase / (leadZoom > 0 ? leadZoom : 1);
    const turned = player.sideways || player.reversed;
    const travel = turned ? toWorld(player, 1, 0) : null;
    // Sideways play (native Dash steps 5100–5800, gd-ui-capture `vseek` with
    // the camera, 2026-10-03, docs/fidelity/captures-2026-10-03/dash-side.txt):
    // along the travel the view leads by 75 / zoom, as everywhere; across it
    // the camera holds still while the player stays within 40 / zoom of the
    // centre on its ground side and 70 / zoom on the other — the cube
    // deadzone turned with the gravity axis (steps 5450–5650: centre fixed at
    // x 6845 while the player bounces between 6779 and its ground at 6891).
    const sideways = !!travel && player.sideways;
    const down = sideways ? toWorld(player, 0, -1) : null;
    if (!down) offC = null;
    else if (offC === null) offC = drawX * down.x + player.y * down.y;
    const camLeft = travel
      ? (down ? down.x * offC! + travel.x * (drawX * travel.x + player.y * travel.y + lead)
        : drawX + travel.x * lead) - viewW / 2
      : clampCameraLeft(cameraLeftFor(drawX, viewW) + (lead - CAMERA_LEAD), L, viewW);
    const camX = camLeft + viewW / 2;
    // In a **dual the camera frames both players**, not player 1. Following one
    // of them puts the partner off-screen (or hard against an edge) and is the
    // single thing that makes a dual section feel wrong to play: you cannot see
    // what the other half of your input is doing. So the camera tracks the
    // midpoint — of the two positions in cube mode, and of the two
    // `cameraYCenter` anchors outside it. Those anchors are equal in practice:
    // a dual keeps the dual portal's centre through gamemode portals (see
    // `stepOne` in sim.ts), so the midpoint is that centre.
    const camPartner = sim.dual?.player;
    const camTrackY = camPartner ? (player.y + camPartner.y) / 2 : player.y;
    const camAnchor = camPartner
      ? player.dualCamCentre ?? (player.cameraYCenter + camPartner.cameraYCenter) / 2
      : player.cameraYCenter;
    // camY here is the view's bottom edge, as in the original; the renderer
    // wants the centre, so VIEW_H/2 is added when the camera is handed over.
    // A dual is centred on the pair rather than run through either single-player
    // rule — see `dualCameraBottom`.
    const targetBottom = camPartner
      ? dualCameraBottom(camAnchor, viewH)
      : cameraBottomTarget(
        player.mode, camTrackY, player.gravityFlipped, camAnchor, camY, viewH, player.freeMode, freeCam());
    if (!attemptLabel) {
      // PlayLayer init (m1 0x9d1d4) places the label at the starting camera
      // centre +85 Y; updateAttempts (0xabb14) adds +50 X on retries.
      // It is a child of the world layer (0x9cbe0), not a fixed HUD element.
      attemptLabel = {
        // (centred on the camera as it is now: a practice respawn puts the
        // label by its checkpoint — win 0x3b9ca1-0x3b9cfc, view centre + (50, 85))
        x: (practiceRespawn ? camLeft : cameraLeftFor(startX, viewW)) + viewW / 2 + (retryLabel ? 50 : 0),
        y: targetBottom + viewH / 2 + 85,
      };
    }
    if (endSeq && portalY !== null) {
      // `updateStaticCameraPos(portal, staticY, 1.2 s, EaseInOut 1.8)`
      const k = Math.min(1, endSeq.t / CAMERA_SETTLE_DURATION);
      const target = portalY - viewH / 2;
      camY = endCamY0 + (target - endCamY0)
        * easedValue(k, CAMERA_SETTLE_EASING, CAMERA_SETTLE_RATE);
    } else if (travel) {
      const k = Math.min(1, camFrame * 6);
      if (down && offC !== null) {
        const z = leadZoom > 0 ? leadZoom : 1;
        const u = drawX * down.x + player.y * down.y;
        // (`down` is the local −y, which points away from the ground here)
        const t = u > offC + 70 / z ? u - 70 / z : u < offC - 40 / z ? u + 40 / z : offC;
        offC += (t - offC) * k;
        // the travel axis is not eased — like x in ordinary play
        camY = down.y * offC + travel.y * (drawX * travel.x + player.y * travel.y + lead) - viewH / 2;
      } else {
        // reversed (leftward) play: APPROXIMATION A43, the off-axis follow there
        // is still the port's own
        const want = player.y + travel.y * lead - viewH / 2;
        camY += (want - camY) * k;
      }
    } else if (paused || completed || sim.dead || manual) {
      // no steps ran this frame (or the tooling steps it): hold still
    }
    const camCentreY = camY + viewH / 2;
    followCentre = camCentreY;
    // `EndPortalObject::setVisible(true)` → `updateEndPos`: the portal takes its
    // height the first time it comes into view
    if (portalY === null && L - camLeft <= viewW + 60) {
      portalY = endPortalY(camCentreY, player.mode === "ship");
    }

    // Zoom camera (1913): the world is drawn at scale × zoom about the same
    // centre, so it covers view / zoom world units; the camera logic above and
    // the HUD below stay in unzoomed units, as the game's do.
    const rtc = sim.triggers?.rt;
    const zoom = ghZoom(rtc?.zoom);
    // Camera offset (1916) moves the view in world units; camera rotate (2015)
    // turns the screen about its centre, so a turned view must draw the
    // bounding box of the rotated rectangle
    const offX = rtc?.camOffset.x ?? 0, offY = rtc?.camOffset.y ?? 0;
    const angle = rtc?.camAngle ?? 0;
    const ca = Math.abs(Math.cos((angle * Math.PI) / 180)), sa = Math.abs(Math.sin((angle * Math.PI) / 180));
    const zvW0 = viewW / zoom, zvH0 = viewH / zoom;
    // Mid-flip the squashed screen spans more world, but only the background
    // and ground fill it: the objects that flip are the active ones, the
    // unsquashed view's (`screenFlipObject` m1 0xa67b8 runs from
    // `updateVisibility` on the active sections only). Drawing the objects of
    // the wider span too packed a whole stretch of Time Machine (29%) into
    // the screen as thin slivers; a 2.2 playthrough (YouTube g3_XUbK-PP0)
    // shows nothing of the kind.
    const squash = 1 / Math.max(0.2, Math.abs(1 - 2 * flipK));
    const zvWObj = zvW0 * ca + zvH0 * sa;
    const zvW = zvWObj * squash, zvH = zvW0 * sa + zvH0 * ca;
    // Camera Static (1914) moves the whole view (see `TriggerRuntime.viewStatic`)
    let sX = camX, sY = camCentreY;
    // Two statics can be live at once, one per axis (`viewStaticOther`); each
    // axis takes its owner's value (`stepViewStaticPair`, gd/camera.ts)
    const vs = rtc?.viewStatic ?? null, vo = rtc?.viewStaticOther ?? null;
    if ((vs || vo) && sim.triggers) {
      const tgS = vs ? groupAnchor(sim.triggers.level, rtc, vs.group) : null;
      const tgO = vo ? groupAnchor(sim.triggers.level, rtc, vo.group) : null;
      if (tgS || tgO) {
        // an exit releases only its own axes, inside `stepViewStatic`
        const live = stepViewStaticPair(vo, tgO, vs, tgS, camX, yStaticLive() && !travel ? targetBottom + viewH / 2 : camCentreY, lastView.x, lastView.y,
          camFrame, paused, zoom, viewW, VIEW_OUT, viewVel.x, viewVel.y, !!travel);
        if (!live.second) rtc!.viewStatic = null;
        if (!live.first) rtc!.viewStaticOther = null;
        sX = VIEW_OUT.x; sY = VIEW_OUT.y;
      }
    }
    // Camera Edge (2062): the left/right edge groups bound the view
    // (`updateCamera` m1 0x124838: left ≥ the edge object's x, right ≤ it).
    // Dash's right edge at x 21571 (group 433): the native camera's right side
    // holds at 21557–21561 from f18200 while the player runs on (dash-full.txt).
    // The top/bottom edges are not modelled — Dash's is a group the 2.2
    // area/keyframe system moves (BUGS [OPEN]).
    if (rtc && sim.triggers) {
      const [le, re] = rtc.camEdges;
      const L = le > 0 ? groupAnchor(sim.triggers.level, rtc, le) : null;
      const R = re > 0 ? groupAnchor(sim.triggers.level, rtc, re) : null;
      if (R) sX = Math.min(sX, R.x - zvW0 / 2);
      if (L) sX = Math.max(sX, L.x + zvW0 / 2);
    }
    // over the simulated time the frame covered (a replay steps 4 ticks per drawn frame)
    const dtView = (runSteps - viewSteps) * STEP;
    viewSteps = runSteps;
    if (dtView > 1e-4 && !paused) {
      // the speed of the view as drawn, with the camera offset's own ramp (1916)
      const vx = (sX + offX - drawnView.x) / dtView, vy = (sY + offY - drawnView.y) / dtView;
      // a respawn or a teleport is a jump, not a speed
      // What `updateCamera` hands a smooth static (m1 0x124838, installed build
      // 0x109e24-0x109e48): `(position now - position last call) * 240`, once per
      // *frame* - so the start speed is the true speed times 240 x the frame time,
      // 4x at 60 fps and 1.85x on the ~130 fps run the native Dash log came from
      // (E3, x 11385: fitted 1.7-2.0x). In a replay the frame time is the virtual
      // `?fps=` one (60 by default).
      const frameDt = manual ? 1 / virtualFps : dtView;
      viewVel = Math.abs(vx) < 3000 && Math.abs(vy) < 3000
        ? { x: vx * frameDt * 240, y: vy * frameDt * 240 } : { x: 0, y: 0 };
    }
    lastView = { x: sX, y: sY };
    const vX = sX + offX, vY = sY + offY;
    drawnView = { x: vX, y: vY };
    // Lock to Camera moves follow the view centre (see `moveWithCamera`); a
    // restarted or restored run has a new trigger runtime, and no movement
    if (rtc) {
      if (lockView && lockView.rt === rtc && !paused) moveWithCamera(rtc, vX - lockView.x, vY - lockView.y);
      lockView = { x: vX, y: vY, rt: rtc };
    }
    renderer.camera = { x: vX + shake.x + camShake.x, y: vY + shake.y + camShake.y, scale: scale * zoom,
      mirrorX: run.mirrored, flipScale: 1 - 2 * flipK, rotation: angle };
    // the screen shaders (2919–2923) post-process the world, not the HUD
    const sh = rtc?.shader;
    // the glitch stays live while any of its RGB, strength or line fields is
    // non-zero (`preChromaticGlitchShader` m1 0x34ff24)
    const glitchOn = !!sh && sh.cgOn && (sh.cgRGB !== 0 || sh.cgStrength !== 0 || sh.cgLine !== 0);
    // pixelation is live above one point a block or while a size is easing
    // (`prePixelateShader` win 0x4860a0)
    const pixelOn = !!sh && !!rtc && (sh.pxX > 1 || sh.pxY > 1
      || rtc.tweens.some((w) => w.kind === "shader" && (w.field === "pxX" || w.field === "pxY")));
    const shaderOn = !gigaHack().noShaders && !gigaHack().showLayout && !!sh && (sh.gray > 0 || sh.sepia > 0 || sh.invert > 0 || sh.hue !== 0 || sh.cr > 0 || sh.lensStrength > 0 || sh.chromX !== 0 || sh.chromY !== 0 || glitchOn || sh.rbSize !== 0 || sh.bulge > 0 || sh.slStrength > 0 || sh.swStrength > 0
      || sh.glStrength > 0 || pixelOn || sh.splitCols !== 0 || sh.splitRows !== 0 || sh.mbX !== 0 || sh.mbY !== 0 || sh.piX !== 0 || sh.piY !== 0);
    // The shaders take only the layers in Shader Setup's range (`rt.shaderZ`):
    // the frame goes down in the game's layer order — 1 background, 3–7
    // B5–B1, 8 the player's layer, 9–12 T1–T4, 13 the ground — and the
    // offscreen target opens at the range's first layer and is composited
    // after its last. Dash x 975: invert on layer 8 alone turns the player
    // white and leaves the level as it is (2.2 playthrough, 3–5 %).
    const [shMin, shMax] = rtc?.shaderZ ?? [1, 15];
    let postOpen = shaderOn && shMin <= 1;
    renderer.begin(postOpen);
    const layerOpen = (idx: number) => {
      if (shaderOn && !postOpen && idx === shMin) { renderer.beginPostLayer(); postOpen = true; }
    };
    const layerClose = (idx: number) => {
      if (postOpen && idx === shMax) { applyShader(); postOpen = false; }
    };
    // shader layer index → the objects' z values (B5 −5 … B1 3, the portal
    // backs' 4, T1 5 … T4 11)
    const Z_RANGE: Record<number, [number, number]> = {
      3: [-Infinity, -5], 4: [-4, -3], 5: [-2, -1], 6: [0, 1], 7: [2, 3],
      8: [4, 4], 9: [5, 5], 10: [6, 7], 11: [8, 9], 12: [10, Infinity],
    };
    const drawLayers = (from: number, to: number) => {
      for (let idx = from; idx <= to; idx++) {
        layerOpen(idx);
        scene.drawObjects(vX, zvWObj, drawX, vY, zvH, Z_RANGE[idx][0], Z_RANGE[idx][1], false, true);
        if (idx !== 8) layerClose(idx);
      }
    };

    // Song and SFX triggers fired since the last frame (`gd/triggers.ts` cases
    // 1934 / 3602): the bundled file if there is one, else the relay (`gd/audioPaths.ts`)
    const songs = sim.triggers?.rt.songs;
    if (songs?.length) {
      for (const q of songs) {
        if (q.sfx) {
          if (q.edit) audio.editSounds(q.sfx, q.edit);
          else if (musicStarted) {
            // min interval (434): a play under the same key within that many
            // seconds of the last accepted one is dropped; it is stamped
            // before the unique test (`sub_17bcc0`)
            if (q.sfx.minInterval && q.sfx.key !== undefined) {
              const now = performance.now() / 1000, last = lastSfx.get(q.sfx.key);
              if (last !== undefined && now - last < q.sfx.minInterval) continue;
              lastSfx.set(q.sfx.key, now);
            }
            if (q.prox) {
              // the start test (`activateSFXTrigger` win 0x241ced): a sound
              // whose proximity volume is ≤ 0 is not started, unless key 489
              const v = proximityVolume(sim.triggers!.rt, q.prox, proxListeners());
              if (q.prox.props.get(489) !== "1" && v <= 0) continue;
              const key = `s:${q.sfx.uniqueId || q.prox.index}`;
              proxEffects.set(key, q.prox);
              void audio.playSound(sfxFiles(q.song), { ...q, proxKey: key, proxGain: v }, q.sfx);
            } else void audio.playSound(sfxFiles(q.song), q, q.sfx);
          }
          continue;
        }
        if (q.edit) { audio.editChannel(q.channel, q.edit); continue; }
        if (q.loadPrep) {
          // the request a prep trigger stored on this channel starts now
          const held = prepared.get(q.channel);
          if (held && musicStarted) { prepared.delete(q.channel); void audio.playChannel(q.channel, held.url, held.q); }
          continue;
        }
        const nong = nongs.get(q.song);
        const url = nong ? [nong.url] : songSources(q.song, ASSET, RELAY);
        if (q.prep) { audio.prepare(url); prepared.set(q.channel, { url, q }); }
        else if (musicStarted) {
          if (q.prox) {
            const key = `m:${q.channel}`;
            proxEffects.set(key, q.prox);
            void audio.playChannel(q.channel, url, { ...q, proxKey: key, proxGain: proximityVolume(sim.triggers!.rt, q.prox, proxListeners()) });
          } else void audio.playChannel(q.channel, url, q);
        }
      }
      songs.length = 0;
    }
    // `updateProximityVolumeEffects` (win 0x242320): every frame
    if (proxEffects.size && sim.triggers) {
      const at = proxListeners();
      for (const [key, t] of proxEffects) audio.setProximity(key, proximityVolume(sim.triggers.rt, t, at));
    }
    function applyShader() {
      if (!sh || !rtc) return;
      const tint: [number, number, number] = sh.grayTint >= 0
        ? (() => { const c = channelColor(rtc, sh.grayTint); return [c.r / 255, c.g / 255, c.b / 255]; })()
        : [1, 1, 1];
      const inv = (v: number) => (sh.invClamp ? Math.min(1, sh.invert * v) : sh.invert * v);
      renderer.applyPost({
        gray: sh.gray, grayTint: tint, grayLum: sh.grayLum, sepia: sh.sepia,
        invert: [inv(sh.invR), inv(sh.invG), inv(sh.invB), sh.invert],
        hueDeg: sh.hue, changeC: [sh.cr, sh.cg, sh.cb], changeB: [sh.br, sh.bg, sh.bb],
        // design points over the texture's size (`preChromaticShader`)
        chromatic: [sh.chromX / viewW, sh.chromY / viewH],
        // the uniforms `preChromaticGlitchShader` derives (m1 0x34fffc..):
        // split 0.01·key 180 (1e-4 when 0), strength 0.02·key 176, noise
        // height 1 / key 189, lines at max(1 − 0.2·key 179, 0.001) of
        // strength 0.05·key 191 (none when key 191 is 0). The scale
        // factors at +0x474/+0x47c and the texture scale are taken as 1, and
        // the y offset as the camera's height in screens — APPROXIMATION A58.
        glitch: glitchOn ? {
          rgb: sh.cgRGB === 0 ? 1e-4 : sh.cgRGB * 0.01, yOff: vY / zvH, time: sh.cgTime,
          strength: sh.cgStrength * 0.02, height: sh.cgSeg,
          line: sh.cgLine === 0 ? 0 : Math.max(1 - 0.2 * sh.cgHeight, 0.001), lineStrength: sh.cgLine * 0.05,
        } : undefined,
        // radial blur (2914): `preRadialBlurShader` m1 0x350b9c — value
        // size/45, fade clamp(0.2·fade, 0, 0.2); the centre is taken as the
        // screen's — APPROXIMATION A60 (target/offset centring not decoded)
        // bulge (2916): the common shader setup (m1 0x34e238..0x34e4fc) —
        // value max(2·bulge, 0.001), value2 |v| / tan(|v|·value) with |v| =
        // √0.5, radius key 180; the per-frame scale (+0x474) and the global at
        // 0x1008b8660 are taken as 1 and the origin as the screen centre (A61)
        // shock line (2907): `preShockLineShader` m1 0x34f3b8 — band width
        // 0.2·thickness, its fades in those widths, the front at the clock plus
        // 0.1·screen offset, 22 / wave width waves, strength 0.01·key 176; the
        // centre with no target is the screen's middle moved by 0.5·key 177
        // (m1 0x34d8d4). Scale factors taken as 1 and the off-screen cull and
        // target/follow centring left out — APPROXIMATION A62.
        // shock wave (2905): `preShockWaveShader` m1 0x34ee64 — the ring's
        // radius is (clock + 0.1·time offset)² (linear when inverted), band
        // edges as the shock line's, strength 0.1·key 176, min/max size
        // 0.5·inner / outer; centred on the target group's object (key 188 +
        // 51) or the screen. Scale factors taken as 1 — APPROXIMATION A62.
        shockWave: sh.swStrength > 0 ? (() => {
          const th = sh.swThick > 0.001 ? sh.swThick * 0.2 : 0.0002;
          const fin = sh.swFadeIn * th, fout = sh.swFadeOut * th;
          const front = sh.swTimeOff * 0.1 + sh.swT;
          const r = front * (sh.swInvert ? 1 : front) - fin;
          const inner = r - th;
          const waves = 22 / Math.max(sh.swWave, 0.001);
          let cx = 0.5 + 0.5 * sh.swOffX, cy = 0.5 + 0.5 * sh.swOffY;
          const tg = sh.swTarget > 0 && sim.triggers ? groupAnchor(sim.triggers.level, rtc, sh.swTarget) : null;
          // a target's centre takes no screen offset (`updateEffectOffsets`)
          if (tg) { cx = (tg.x - vX) / zvW + 0.5; cy = (tg.y - vY) / zvH + 0.5; }
          return {
            time: front * waves, waves, strength: sh.swStrength * 0.1,
            maxDist: sh.swMax === 0 ? 0 : 1 / (sh.swMax * 0.5),
            edges: [r + fin + 0.001, r, inner + 0.001, inner - fout] as [number, number, number, number],
            center: [cx, cy] as [number, number], minSize: sh.swInner * 0.5, maxSize: sh.swOuter, invert: sh.swInvert,
          };
        })() : undefined,
        shockLine: sh.slStrength > 0 ? (() => {
          const th = sh.slThick > 0.001 ? sh.slThick * 0.2 : 0.0002;
          const fin = sh.slFadeIn * th, fout = sh.slFadeOut * th;
          let front = sh.slT + sh.slOffset * 0.1;
          // invert reflects the front (`preShockLineShader` win 0x4850a0)
          if (sh.slInvert) front = (sh.slDual ? 0.5 : 1) * (th + fin + fout) - front;
          const back = front - fin;
          const waves = 22 / Math.max(sh.slWave, 0.001);
          return {
            time: front * waves, waves, strength: sh.slStrength * 0.01,
            maxDist: sh.slMax === 0 ? 0 : 1 / (sh.slMax * 0.5),
            edges: [front + 0.001, back, back - th + 0.001, back - th - fout] as [number, number, number, number],
            center: 0.5 + 0.5 * sh.slCenter, axis: sh.slAxis, dual: sh.slDual, flip: sh.slFlip,
          };
        })() : undefined,
        // glitch (2909): `preGlitchShader` win 0x4855b0. 20·speed times a
        // second it rolls, from `rand(vec2(tick, k))` in single precision, a
        // slice [bot, top) to shift sideways and one colour channel to
        // offset; the y terms carry the layer's width / height (+0x4ac). The
        // scale at +0x4a4 is taken as 1, as for the other shaders.
        glitchSlice: sh.glStrength > 0 ? (() => {
          const fr = Math.fround, tick = fr(Math.floor(sh.glSpeed * rtc.time * 20));
          const rnd = (k: number) => {
            const d = fr(fr(k * fr(4.1414)) + fr(tick * fr(12.9898)));
            const v = fr(fr(Math.sin(d)) * 437.5854);
            return fr(v - Math.floor(v));
          };
          const z = sh.glRel ? Math.abs(zoom) : 1, asp = viewW / viewH, st = sh.glStrength;
          const bot = rnd(2345) * z;
          const top = st * rnd(9035) * sh.glSlice * z + bot;
          const mS = st * sh.glSliceX * 0.02 * z, r3 = rnd(9625);
          const mY = st * sh.glColY * 0.02 * z, r4 = rnd(7205);
          const mX = st * sh.glColX * 0.02 * z, r5 = rnd(9545);
          return {
            bot: bot * asp, top: (Math.floor(top) + top) * asp, xOff: r3 * 2 * mS - mS, rnd: r5,
            col: [r5 * 2 * mX - mX, (r4 * 2 * mY - mY) * asp] as [number, number],
          };
        })() : undefined,
        // pixelate (2912): the game draws the world into a target 1 /
        // (size · scale factor) the size, i.e. `size` design points a block
        // (times the zoom when relative). Snap grid is taken as pinning the
        // blocks to the world rather than the screen — APPROXIMATION
        // (`prepareTargetContainer` win 0x486250 not read through).
        pixelate: pixelOn ? (() => {
          const z = sh.pxRel ? Math.abs(zoom) : 1;
          const bx = Math.max(1, sh.pxX) * z / viewW, by = Math.max(1, sh.pxY) * z / viewH;
          const m = (a: number, b: number) => ((a % b) + b) % b;
          const ox = sh.pxSnap ? -m((vX - zvW / 2) / zvW, bx) : 0, oy = sh.pxSnap ? -m((vY - zvH / 2) / zvH, by) : 0;
          return { block: [bx, by] as [number, number], origin: [ox, oy] as [number, number], hard: sh.pxHard };
        })() : undefined,
        split: sh.splitCols !== 0 || sh.splitRows !== 0 ? { cols: sh.splitCols, rows: sh.splitRows } : undefined,
        // motion blur (2915): `preMotionBlurShader` win 0x486d30 — value
        // 0.1·x, 0.1·y·(width / height), times the zoom when relative; fade
        // clamp(c·fade, -c, c) with c 0.1 (0.2 dual), mult 1 / (9 − 36·fade)
        // (20 dual). With a follow target the game scales by the target's
        // speed; that is taken as 1 — APPROXIMATION.
        motionBlur: sh.mbX !== 0 || sh.mbY !== 0 ? (() => {
          const z = sh.mbRel ? Math.abs(zoom) : 1, c = sh.mbDual ? 0.2 : 0.1;
          const fade = Math.max(-c, Math.min(c * sh.mbFade, c));
          return {
            value: [sh.mbX * 0.1 * z, sh.mbY * 0.1 * z * (viewW / viewH)] as [number, number],
            mult: 1 / (9 - (sh.mbDual ? 20 : 36) * fade), dual: sh.mbDual, fade, onlyEmpty: sh.mbEmpty,
          };
        })() : undefined,
        // pinch (2917): the uniforms set at win 0x483704..0x4839be — value
        // −0.1·(x, y) (a zero axis beside a live one is 0.001), radius times
        // the zoom when relative, calc m / atan(−value·20·m) with m the
        // modifier (at least 0.001); the centre is the screen's moved by half
        // the screen offsets, or the target's place on screen.
        pinch: sh.piX !== 0 || sh.piY !== 0 ? (() => {
          const px = sh.piX === 0 ? 0.001 : sh.piX, py = sh.piY === 0 ? 0.001 : sh.piY;
          const vx = -px * 0.1, vy = -py * 0.1, z = sh.piRel ? Math.abs(zoom) : 1;
          const mx = Math.max(0.001, sh.piModX), my = Math.max(0.001, sh.piModY);
          let cx = 0.5 + 0.5 * sh.piOffX, cy = 0.5 + 0.5 * sh.piOffY;
          if (sh.piTargetOn) {
            const tg = sh.piTarget === -1 ? { x: player.x, y: player.y }
              : sh.piTarget > 0 && sim.triggers ? groupAnchor(sim.triggers.level, rtc, sh.piTarget) : null;
            if (tg) { cx = (tg.x - vX) / zvW + 0.5; cy = (tg.y - vY) / zvH + 0.5; }
          }
          return {
            value: [vx, vy] as [number, number], radius: z * sh.piRadius, center: [cx, cy] as [number, number],
            calc: [mx / Math.atan(-vx * 20 * mx), my / Math.atan(-vy * 20 * my)] as [number, number],
          };
        })() : undefined,
        bulge: sh.bulge > 0 ? (() => {
          const value = Math.max(2 * sh.bulge, 0.001), v = Math.SQRT1_2;
          return { value, value2: v / Math.tan(v * value), radius: sh.bulgeRadius, origin: [0.5, 0.5] as [number, number] };
        })() : undefined,
        radialBlur: sh.rbSize !== 0 ? {
          value: sh.rbSize / 45, fade: Math.min(0.2, Math.max(0, sh.rbFade * 0.2)),
          center: [0.5, 0.5], onlyEmpty: sh.rbEmpty,
        } : undefined,
        lens: sh.lensStrength > 0 ? (() => {
          // the target on screen (design units), in screen-width units; a
          // group target or none is taken as the view centre — APPROXIMATION A45
          const sx = sh.lensTarget === -1 ? (player.x - vX) * zoom + viewW / 2 : viewW / 2;
          const sy = sh.lensTarget === -1 ? (player.y - vY) * zoom + viewH / 2 : viewH / 2;
          const ox = sx + sh.lensOffX * 0.5, oy = sy + sh.lensOffY * 0.5;
          const t = sh.lensTint > 0 ? channelColor(rtc, sh.lensTint) : { r: 0, g: 0, b: 0 };
          return {
            strength: sh.lensStrength,
            start: Math.max(0, sh.lensSize - Math.max(0, sh.lensFade)), end: Math.max(0, sh.lensSize),
            origin: [ox / viewW, oy / viewW] as [number, number],
            tint: [t.r / 255, t.g / 255, t.b / 255] as [number, number, number], additive: false,
          };
        })() : undefined,
      });
    }
    scene.fxFrame++;
    scene.drawBackground(vX, vY, zvW, zvH);
    layerClose(1);
    layerOpen(2);
    if (!gigaHack().showLayout && !sim.triggers?.rt.options.hideMG) scene.drawMiddleground(vX, vY, zvW, zvH, zoom);
    layerClose(2);
    // breakable blocks the player has smashed stop being drawn as well as
    // colliding; the set is per-attempt and cleared by resetSim
    scene.destroyed = sim.destroyed;
    scene.layoutOnly = gigaHack().showLayout ? layoutObjs : null;
    // the pulse runs on level time; in practice the game holds it at 0.5
    // (`updateVisibility` m1 0xa4dd4 — APPROXIMATION A51: the +0x3059 case,
    // practice with the music synced, is not identified and not modelled)
    if (!paused && !completed) {
      const lt = songOffset + (sim.triggers?.rt.time ?? 0);
      if (audioFx) {
        if (lt < audioFx.clock - 1e-6) audioFx.seek(lt);
        else audioFx.step(lt - audioFx.clock, practice);
      } else stepPulse(meterPulse, audio.musicPeak());
    }
    scene.audioPulse = practice || gigaHack().noPulse || gigaHack().showLayout ? 0.5 : audioFx ? audioFx.value : meterPulse.p1;
    // custom particle objects (2065) run on the render frame, like the other
    // object emitters, and hold still while paused
    if (!paused) scene.stepParticles(frame, vX - zvWObj / 2, vX + zvWObj / 2);
    scene.playerY = player.y;
    drawLayers(3, 8);
    if (portalY !== null && L - camLeft <= viewW + 60) {
      drawEndPortal(renderer, gameSheet, { x: L, y: portalY }, viewH);
      if (fxLib) {
        if (!endPortalFx) {
          endPortalFx = oneShot(fxLib, "endEffectPortal", L - 15, portalY, strongCol1);
          endPortalFx.cfg.startRadius = viewH / 2;
        }
        endPortalFx.x = L - 15;
        endPortalFx.y = portalY;
        if (!paused) endPortalFx.update(frame);
        drawEmitter(endPortalFx);
      }
    }
    // the ending's fireworks each drop a `firework.plist` burst (`0xa2dcc` +372..488)
    if (endSeq && fxLib) {
      for (const fw of endSeq.fireworks) {
        if (fw.spawned || endSeq.t < fw.at) continue;
        fw.spawned = true;
        oneShots.add(oneShot(fxLib, "firework", fw.x, fw.y, strongCol1), true);
      }
    }

    // --- practice checkpoints ---
    // Drawn under the player so the icon is never hidden by a gem it is
    // standing on. The most recent one — the one a death returns to — pulses,
    // because with several on screen it is otherwise not clear which is live.
    if (practice && gems && gemBase) {
      const t = performance.now() / 1000;
      const lastCp = checkpoints.last;
      for (const cp of checkpoints.list) {
        if (Math.abs(cp.x - camX) > zvW) continue;
        const live = cp === lastCp;
        const w = gemBase.sourceW * HD, h = gemBase.sourceH * HD;
        const pulse = live ? 1 + Math.sin(t * 4) * 0.06 : 1;
        if (gemGlow && live) {
          renderer.draw(gems.tex, gems.texW, gems.texH, gemGlow,
            cp.x, cp.y, gemGlow.sourceW * HD * pulse, gemGlow.sourceH * HD * pulse,
            0, 0.4, 1, 0.5, 0.5, "additive");
        }
        renderer.draw(gems.tex, gems.texW, gems.texH, gemBase,
          cp.x, cp.y, w * pulse, h * pulse, 0,
          0.35, 1, 0.45, live ? 1 : 0.5);
      }
    }

    // --- the player icon for the current gamemode ---
    // Takes the player as an argument so the **dual partner** is drawn by the
    // same code: it is a second player in every respect, just mirrored.
    /**
     * Draw one icon sprite about `cx, cy`.
     *
     * A trimmed frame's `offsetX/offsetY` is the gap between the packed image
     * and its original canvas, and it has to be applied in the sprite's **own
     * rotated frame** — exactly as `levelScene.emit` does it. The detail and
     * glow layers are trimmed harder than the main one (`spider_01_01_2` is
     * off by 12,3 alone), so skipping this slides them off the icon.
     */
    const drawIconSprite = (
      uf: UiFrame, cx: number, cy: number, rot: number, k: number,
      sx: number, sy: number, flipX: boolean, flipY: boolean,
      r: number, g: number, b: number, a: number,
      blend: "normal" | "additive" = "normal",
    ) => {
      const f = uf.frame;
      const tox = f.offsetX * k * sx * (flipX ? -1 : 1);
      const toy = f.offsetY * k * sy * (flipY ? -1 : 1);
      const c = Math.cos(rot), sn = Math.sin(rot);
      renderer.draw(uf.sheet.tex, uf.sheet.texW, uf.sheet.texH, f,
        cx + tox * c - toy * sn, cy + tox * sn + toy * c,
        f.w * k * sx, f.h * k * sy, rot, r, g, b, a, blend, flipX, flipY);
    };

    const drawPlayerIcon = (
      player: PlayerState, spinDeg = 0,
      anim = player === sim.player ? limbAnim.p1 : limbAnim.p2,
      // which player's animation clock; the ending passes copies, so it says
      slot: 0 | 1 = player === sim.player ? 0 : 1,
    ) => {
      if (!icons || gigaHack().hidePlayer) return;
      const ia = iconAnim[slot];
      const vehicle = iconFrame(player.mode);
      const dashPose = !endSeq && player.dash ? dashArt[slot].loop : null;
      const sizeScale = (player.mini ? MINI_SCALE : 1) * (dashPose?.playerScale ?? 1);
      const g = gravitySign(player);
      const speed = run.speed;

      // visual angle in degrees CCW (renderer convention); CW-positive state
      // angles (cube rotation, ball roll) are negated
      let angle = 0;
      let flipY = false;
      switch (player.mode) {
        case "cube":
          angle = -player.rotation;
          break;
        case "robot":
          // the robot never spins — it runs and jumps through its own
          // animation (Geometrical Dominator 50%: airborne at y 365, the
          // native robot is level; USER-01). Under reversed gravity the
          // whole skeleton mirrors, as the spider's does: it runs on the
          // ceiling feet-up, it does not stay upright.
          angle = 0;
          flipY = player.gravityFlipped;
          break;
        case "ufo": {
          // `PlayerObject::updateShipRotation` (win 0x390c40) gives the UFO its
          // own tilt: the path's angle times -0.4 (0x390dd0), so it leans
          // *forward* as it rises, held to 0.1 rad on the falling side
          // (0x390e41-0x390e57; the side swaps when gravity and direction
          // disagree), and it closes 0.07 of the gap per 60 Hz frame
          // (0x390e31, 0x390fd3) where the ship closes 0.15. It used to take
          // the ship's full path angle.
          const path = (Math.atan2(player.yVel, speed) * 180) / Math.PI;
          const LIMIT = (0.1 * 180) / Math.PI;
          let target = -0.4 * path;
          if (player.gravityFlipped === !!player.reversed) target = Math.min(target, LIMIT);
          else target = Math.max(target, -LIMIT);
          if (!paused) ia.tilt += (target - ia.tilt) * (1 - Math.pow(1 - 0.07 / 4, frame * 240));
          angle = ia.tilt;
          flipY = player.gravityFlipped;
          break;
        }
        case "ship":
        case "swing": {
          // The tilt is the *actual* direction of travel and needs no gravity
          // sign: `flipY` already mirrors the art for an upside-down ship, so
          // negating the angle as well double-applied the flip and pointed the
          // nose the wrong way whenever gravity was inverted.
          const target = (Math.atan2(player.yVel, speed) * 180) / Math.PI;
          // the native angle chases the path by 0.04 of the gap every 240 Hz
          // step (Stereo Madness's ship, macro rotations: 0.64° mean error)
          if (!paused) ia.tilt += (target - ia.tilt) * (1 - Math.pow(0.96, frame * 240));
          angle = ia.tilt;
          flipY = player.gravityFlipped;
          break;
        }
        case "ball":
          // The native roll, measured from every rolling ball in the macros
          // (2026-10-03): 1.9257° per unit travelled at every speed (2.5° a
          // 240 Hz step at 1x, 3.109 at 2x, 3.755 at 3x), 1.25 times that for
          // a mini ball (Clutterfunk's 3.125), turning with gravity.
          if (!paused) ia.roll += speed * frame * BALL_ROLL_PER_UNIT * (player.mini ? 1.25 : 1) * g;
          angle = -ia.roll;
          break;
        case "wave":
          angle = (Math.atan2(player.yVel, speed) * 180) / Math.PI;
          break;
        case "spider":
          flipY = player.gravityFlipped;
          break;
      }

      if (dashPose) {
        angle = dashPose.rotation * 180 / Math.PI - dashPose.iconSpin;
        flipY = dashPose.scaleY < 0;
      }
      // the ending's `CCRotateBy` turns the whole player node, clockwise
      const rot = ((angle - spinDeg) * Math.PI) / 180;
      ghostPose[slot] = { x: player.x, y: player.y, rot, flipY, mode: player.mode, mini: player.mini };

      // --- robot and spider: seven (six) skeletal parts, not one sprite ---
      if (player.mode === "robot" || player.mode === "spider") {
        const mode: LimbMode = player.mode;
        const parts = animFrame(mode, anim);
        if (parts) {
          const k = HD * sizeScale;
          const cos = Math.cos(rot), sin = Math.sin(rot);
          const my = flipY ? -1 : 1;
          const dark = BACK_LIMB_TINT[mode];
          const placed = parts.flatMap((part) => {
            const n = iconFrame(mode, part.l);
            if (!n.main) return [];
            // the part offset rides in the player's rotated frame, and mirrors
            // with the icon when gravity is flipped
            const lx = part.x * sizeScale, ly = part.y * sizeScale * my;
            const px = player.x + lx * cos - ly * sin;
            const py = player.y + lx * sin + ly * cos;
            // key `r` is degrees CW; the renderer takes CCW radians
            const pr = rot + (-part.r * my * Math.PI) / 180;
            const put = (f: UiFrame, r: number, g: number, b: number) =>
              drawIconSprite(f, px, py, pr, k, part.sx, part.sy,
                part.fx === 1, (part.fy === 1) !== flipY, r, g, b, 1);
            return [{ part, n, put }];
          });
          // Every part's glow lives in the one `m_glowSprite` node that
          // `GJRobotSprite::showGlow` toggles, behind the body — so all of
          // them go down first, default blend.
          if (GLOW.visible) {
            for (const { n, put } of placed) if (n.glow && !gigaHack().noGlow) put(n.glow, GLOW.r, GLOW.g, GLOW.b);
          }
          for (const { part, n, put } of placed) {
            const t = part.b ? dark : 1;
            // colour 2 behind each part's body, as on the cube
            if (n.detail) put(n.detail, P2.r * t, P2.g * t, P2.b * t);
            put(n.main!, P1.r * t, P1.g * t, P1.b * t);
            if (n.extra) put(n.extra, t, t, t);
          }
          return;
        }
      }

      // `toggleGameMode` keeps the *cube* sprite visible inside the ship and the
      // UFO — scale 0.55 at y +5, with the vehicle itself at y -5 (ship) or -7
      // (UFO). The ball has no cube. Drawing only the vehicle is why the ship
      // and UFO looked empty.
      const cubeIn = player.mode === "ship" || player.mode === "ufo";
      // Upside down, the whole stack mirrors: the vehicle sits *above* and the
      // cube below. Mirroring the sprite without mirroring these offsets put the
      // cube on the wrong side of the ship.
      const stack = flipY ? -1 : 1;
      type Layer = {
        v: ReturnType<typeof iconFrame>;
        dy: number;
        s: number;
      };
      // the vehicle sits at y −5 (ship, `toggleFlyMode` m1 0x38b7a8) or −7
      // (UFO, `toggleBirdMode` m1 0x38c1b0) under the cube at +5 — the UFO at 0
      // put its little cube 7 units low in the dome (USER-06)
      const layers: Layer[] = [
        { v: vehicle, dy: (player.mode === "ship" ? -5 : player.mode === "ufo" ? -7 : 0) * stack, s: 1 },
      ];
      if (cubeIn) layers.push({ v: iconFrame("cube"), dy: 5 * stack, s: 0.55 });

      const layerPut = (l: Layer) => {
        // the offset rides in the sprite's rotated frame
        const oy = l.dy * sizeScale;
        const px = player.x - oy * Math.sin(rot);
        const py = player.y + oy * Math.cos(rot);
        const k = HD * sizeScale * l.s;
        return (f: UiFrame, r: number, g: number, b: number) =>
          drawIconSprite(f, px, py, rot, k, 1, 1, false, flipY, r, g, b, 1);
      };
      // Every icon's own `_glow_001` frame, default blend, behind the icon
      // (`PlayerObject::init` +4336 puts it at z −1 in the icon's container).
      // All glows go down before any icon layer, so the cube's glow inside the
      // ship does not paint over the ship.
      if (GLOW.visible) {
        for (const l of layers) {
          if (l.v.main && l.v.glow && !gigaHack().noGlow) layerPut(l)(l.v.glow, GLOW.r, GLOW.g, GLOW.b);
        }
      }
      for (const l of layers) {
        const { main: mf, detail: df, extra: xf, dome: domef } = l.v;
        if (!mf) continue;
        const put = layerPut(l);
        // colour 2 sits behind the body, and the UFO dome behind that (the
        // second layer is the first's child at z -1, the dome at -2:
        // `SimplePlayer::init` win 0x279490; `extra` stays on top, untinted)
        if (domef) put(domef, 1, 1, 1);
        if (df) put(df, P2.r, P2.g, P2.b);
        put(mf, P1.r, P1.g, P1.b);
        if (xf) put(xf, 1, 1, 1);
      }
    };

    // --- particles and trails, under the player ---
    const camLeftX = camX - zvWObj / 2;
    // the objects' own emitters, kept only while their object is near the view
    if (fxLib) {
      const lo = camLeftX - 90, hi = camLeftX + zvWObj + 90;
      for (const it of world.interactives) {
        if (it.kind !== "portal" && it.kind !== "orb" && it.kind !== "pad" && it.kind !== "speed") continue;
        // No Particles (key 507, `m_hasNoParticles` +0x41d): `createAndAddParticle` (win 0x198b9a) makes none
        if (propBool(it.props, 507)) continue;
        // (one a trigger can move is watched wherever it was placed, and has
        // its emitter while the scene draws it)
        const pose0 = scene.fxPose.get(it.obj);
        const inView = it.groups !== undefined
          ? pose0 !== undefined && pose0.stamp >= scene.fxFrame - 1
          : it.x >= lo && it.x <= hi;
        const have = objFx.get(it.index);
        if (it.groups !== undefined || inView) (scene.fxWatch ??= new Set()).add(it.obj);
        if (!inView) {
          if (have) { objFx.delete(it.index); objFxShown.delete(it.index); }
          if (it.groups === undefined) scene.fxWatch?.delete(it.obj);
          continue;
        }
        let e = have;
        if (!e) {
          const type = OBJECT_DEFS.get(it.id)?.type;
          const made = type === undefined ? null : objectEmitter(fxLib, type, it.id);
          if (!made) continue;
          e = made;
          objFx.set(it.index, e);
        }
        // the object as the scene last drew it (this frame's lower layers, or
        // the frame before for a layer above the player)
        const pose = scene.fxPose.get(it.obj);
        const sc = propFloat(it.props, P.SCALE, 1);
        const shown = placeObjectEmitter(e, pose && pose.stamp >= scene.fxFrame - 1 ? pose : null,
          it.props.has(128) ? propFloat(it.props, 128, 1) || sc : sc,
          it.props.has(129) ? propFloat(it.props, 129, 1) || sc : sc);
        if (shown) objFxShown.add(it.index); else objFxShown.delete(it.index);
        e.rotation = propFloat(it.props, P.ROTATION);
        if (!paused) e.update(frame);
      }
    }
    // the glitter rides the camera's centre and covers the (zoomed) view
    if (glitter) {
      const flying = GLITTER_MODES.has(player.mode) && !sim.triggers?.rt.bgEffectOff;
      if (flying && !glitter.active) glitter.resume();
      else if (!flying && glitter.active) glitter.stop();
      glitter.x = camX;
      glitter.y = camCentreY;
      glitter.cfg.posVarX = zvW0 / 1.8;
      glitter.cfg.posVarY = zvH0 / 2;
      if (!paused) glitter.update(frame);
      drawEmitter(glitter);
    }
    for (const [i, e] of objFx) if (objFxShown.has(i)) drawEmitter(e);
    for (const fx of [pfx1, pfx2]) {
      if (!fx) continue;
      drawWaveTrail(fx.wave);
      drawStreak(fx.streak, fx.colorB);
      for (const e of fx.emitters()) {
        const gh = gigaHack();
        if (gh.noRobotFire && e === fx.robotBurst) continue;
        if (gh.noDashFire && e === fx.dash) continue;
        if (gh.noSwingFire && fx.swingBurst?.includes(e)) continue;
        if (gh.noShipFire && (e === fx.flame || e === fx.thrust)) continue;
        drawEmitter(e);
      }
    }
    for (const o of oneShots.live) if (!o.screen) drawEmitter(o.e);
    for (const w of waves) {
      if ((gigaHack().noCircle && w.kind) || (gigaHack().noOrbRing && w.kind === "orb")) continue;
      const st = circleWaveAt(w.spec, w.t);
      if (st) {
        drawWave(renderer, endTex, w.x, w.y, st.radius, w.spec.lineWidth, w.spec.outline,
          { r: w.color[0] / 255, g: w.color[1] / 255, b: w.color[2] / 255 }, st.opacity * w.alpha);
      }
    }

    for (const d of spiderDashes) {
      const n = Math.min(SPIDER_DASH_FRAMES, 1 + Math.floor(d.t / SPIDER_DASH_DELAY));
      const name = `spiderDash_00${n}.png`;
      if (!dashSprites.has(name)) continue;
      drawIconSprite(dashSprites.require(name), d.x, d.y, d.rot, HD, d.sx, 1, false, false,
        strongCol1[0] / 255, strongCol1[1] / 255, strongCol1[2] / 255, 1, "additive");
    }
    for (const pickup of coinPickups) scene.drawCoinPickup(pickup);
    for (const slot of [0, 1] as const) {
      const fx = slot === 0 ? pfx1 : pfx2;
      const kit = fx?.dash.cfg.startColor ?? [strongCol1[0] / 255, strongCol1[1] / 255, strongCol1[2] / 255];
      for (const pose of gigaHack().noDashFire ? [] : dashArtSprites(dashArt[slot])) {
        const mix = pose.kitColorMix ?? 1;
        const color = pose.color ?? [1 + (kit[0] - 1) * mix, 1 + (kit[1] - 1) * mix, 1 + (kit[2] - 1) * mix];
        drawIconSprite(dashSprites.require(pose.frame), pose.x, pose.y, pose.rotation, HD,
          pose.scaleX, pose.scaleY, false, false, color[0], color[1], color[2], pose.alpha, pose.blend);
      }
    }

    // the ghost trail's copies sit just under the player (`trailSnapshot` adds
    // each at the icon's z − 1), additive in the strong form of colour 1 —
    // or plain black when colour 1 is black (`toggleGhostEffect` +96..196)
    if (icons && ghostTrail.snaps.length) {
      const black = kitCol1[0] === 0 && kitCol1[1] === 0 && kitCol1[2] === 0;
      const gr = black ? 0 : strongCol1[0] / 255, gg = black ? 0 : strongCol1[1] / 255,
        gb = black ? 0 : strongCol1[2] / 255;
      for (const { snap, alpha, scale } of ghostTrail.live()) {
        const ic = ghostIcon(snap.mode);
        const gf = ic ? iconFrame(ic.mode).main : null;
        if (!ic || !gf) continue;
        const sizeScale = snap.mini ? MINI_SCALE : 1;
        const oy = ic.dy * (snap.flipY ? -1 : 1) * sizeScale;
        drawIconSprite(gf, snap.x - oy * Math.sin(snap.rot), snap.y + oy * Math.cos(snap.rot),
          snap.rot, HD * sizeScale * ic.s * scale, 1, 1, false, snap.flipY,
          gr, gg, gb, alpha, black ? "normal" : "additive");
      }
    }

    if (!sim.dead) {

      if (endSeq) {
        // the ghost trail sits under the icons it copies
        const vehicle = iconFrame(player.mode).main;
        drawEndGhosts(endSeq, (g, alpha, k) => {
          if (!vehicle) return;
          const who = g.player === 2 && sim.dual ? sim.dual.player : player;
          const sz = HD * (who.mini ? MINI_SCALE : 1) * k;
          drawIconSprite(vehicle, g.x, g.y, (-g.spin * Math.PI) / 180, sz, 1, 1,
            false, who.gravityFlipped && who.mode !== "cube",
            P1.r, P1.g, P1.b, alpha, "additive");
        });
        // (an End trigger's ending fades the players out in 0.1 s: drawn until half gone)
        const shown = endSeq.playerAlpha() > 0.5;
        if (shown) drawPlayerIcon({ ...player, x: pose1!.x, y: pose1!.y }, pose1!.spin, limbAnim.p1, 0);
        if (sim.dual && shown) {
          const p2 = endSeq.pose(2);
          drawPlayerIcon({ ...sim.dual.player, x: p2.x, y: p2.y }, p2.spin, limbAnim.p2, 1);
        }
        drawEndWorld(renderer, endSeq, endTex, { p1: P1, p2: P2 }, viewW, viewH);
      } else if (!sim.triggers?.rt.playerHidden) { // Hide Player (1612) until Show Player (1613)
        const opts = sim.triggers?.rt.options;
        if (!opts?.hideP1) drawPlayerIcon(player);
        if (sim.dual && !opts?.hideP2) drawPlayerIcon(sim.dual.player);
      }
    } else if (boom && boomFrames.length && explode) {
      // `playDeathEffect` +280..740: frames (1 or 2)..11 at `delay` each, the
      // sprite untinted and not additive, fading out over the second half
      const e = explode;
      const i = e.first + Math.floor(e.t / e.delay);
      if (i < DEATH_LAST_FRAME && i < boomFrames.length) {
        const f = boomFrames[i];
        const k = HD * e.scale;
        const fadeFrom = 6 * e.delay;
        const a = e.t < fadeFrom ? 1 : Math.max(0, 1 - (e.t - fadeFrom) / fadeFrom);
        const dead = sim.dual?.dead ? sim.dual.player : player;
        renderer.draw(boom.tex, boom.texW, boom.texH, f,
          dead.x, dead.y, f.w * k, f.h * k, (-e.rot * Math.PI) / 180, 1, 1, 1, a);
      }
    }

    layerClose(8);
    // T1–T4 go over the player
    drawLayers(9, 12);
    layerOpen(13);

    // The grounds follow the band: in the flying modes they sit 150 either side
    // of the camera centre (a ball 120), and in a dual `updateDualGround`'s
    // edge; otherwise the ground is the level floor and there is no ceiling.
    {
      const flying = (m: string) => m === "ship" || m === "ufo" || m === "wave" || m === "swing";
      const edge = player.freeMode ? 0 : sim.dual && player.dualEdge ? player.dualEdge
        : flying(player.mode) ? scaledBandEdge(150, zoom) : player.mode === "ball" ? scaledBandEdge(120, zoom) : 0;
      const centre = sim.dual
        ? (player.cameraYCenter + sim.dual.player.cameraYCenter) / 2
        : player.cameraYCenter;
      // Options trigger 161 hides the ground (`toggleGroundVisibility`)
      if (sim.triggers?.rt.options.hideGround) { /* hidden */ }
      else if (edge > 0) scene.drawGround(vX, vY, zvW, zvH, Math.max(0, centre - edge), centre + edge);
      else scene.drawGround(vX, vY, zvW, zvH);
    }
    layerClose(13);

    // --- collider overlay (?debug=1) ---
    // Sprites and collision boxes are computed from different things (art frame
    // vs table size), so drawing them together is the fastest way to see which
    // one is wrong. The object colours are the game's own
    // (`GJBaseGameLayer::updateDebugDraw`, win 0x210800): solids (0, 0.25, 1),
    // hazards red, interactives green. The player's boxes follow the user's
    // reference capture: the outer box (what hazards test) red, the inner box
    // (what solids kill with) blue, both turning with the cube.
    const hbSettings = save.settings();
    drawTrajectory();
    if (debug || gigaHack().showHitboxes || (gigaHack().hitboxOnDeath && sim.dead) || (hbSettings.showHitboxes && practice) || (hbSettings.hitboxOnDeath && sim.dead)) {
      const box = (x: number, y: number, hw: number, hh: number,
                   r: number, gg: number, bb: number, rotation = 0) => {
        const t = 1.2;
        const cos = Math.cos(rotation), sin = Math.sin(rotation);
        const edge = (dx: number, dy: number, w: number, h: number) =>
          renderer.draw(white.tex, 2, 2, white.frame,
            x + dx * cos - dy * sin, y + dx * sin + dy * cos,
            w, h, rotation, r, gg, bb, 0.9);
        edge(0, hh, hw * 2, t);
        edge(0, -hh, hw * 2, t);
        edge(-hw, 0, t, hh * 2);
        edge(hw, 0, t, hh * 2);
      };
      const line = (x0: number, y0: number, x1: number, y1: number, r: number, gg: number, bb: number) =>
        renderer.draw(white.tex, 2, 2, white.frame, (x0 + x1) / 2, (y0 + y1) / 2,
          Math.hypot(x1 - x0, y1 - y0), 1.2, Math.atan2(y1 - y0, x1 - x0), r, gg, bb, 0.9);
      // saws collide as circles (`m_objectRadius`), so drawing their box would
      // misreport where they kill
      const circle = (x: number, y: number, rad: number,
                      r: number, gg: number, bb: number) => {
        const steps = 20;
        for (let i = 0; i < steps; i++) {
          const a0 = (i / steps) * Math.PI * 2, a1 = ((i + 1) / steps) * Math.PI * 2;
          const x0 = x + Math.cos(a0) * rad, y0 = y + Math.sin(a0) * rad;
          const x1 = x + Math.cos(a1) * rad, y1 = y + Math.sin(a1) * rad;
          renderer.draw(white.tex, 2, 2, white.frame, (x0 + x1) / 2, (y0 + y1) / 2,
            Math.hypot(x1 - x0, y1 - y0), 1.2, Math.atan2(y1 - y0, x1 - x0), r, gg, bb, 0.9);
        }
      };
      const view = { x: camX, y: camCentreY, hw: zvW / 2, hh: zvH / 2 };
      for (const c of world.near(view, sim.triggers?.rt)) {
        // a smashed breakable is gone from collision — drawing its box anyway
        // makes the overlay lie, and this overlay exists to be trusted
        if (sim.destroyed.has(c.index)) continue;
        if (c.slope) {
          // a slope is a right triangle: its two legs along the box, and the
          // hypotenuse the player rides between the other two corners
          const ax = c.x + c.slope.cx * c.hw, ay = c.y + c.slope.cy * c.hh;
          const bx = c.x - c.slope.cx * c.hw, by = ay;
          const dx = ax, dy = c.y - c.slope.cy * c.hh;
          line(ax, ay, bx, by, SOLID[0], SOLID[1], SOLID[2]);
          line(ax, ay, dx, dy, SOLID[0], SOLID[1], SOLID[2]);
          line(bx, by, dx, dy, SOLID[0], SOLID[1], SOLID[2]);
        } else if (c.kind === "hazard") {
          if (c.radius !== undefined) circle(c.x, c.y, c.radius, 1, 0, 0);
          else if (c.obb) box(c.x, c.y, c.obb.hw, c.obb.hh, 1, 0, 0,
            Math.atan2(c.obb.sin, c.obb.cos));
          else box(c.x, c.y, c.hw, c.hh, 1, 0, 0);
        }
        else box(c.x, c.y, c.hw, c.hh, SOLID[0], SOLID[1], SOLID[2]);
      }
      for (const it of world.nearInteractives(view)) box(it.x, it.y, it.hw, it.hh, 0, 1, 0);
      // Both player boxes, because the whole two-hitbox rule is invisible
      // otherwise: the white one is what a hazard kills you with, the magenta
      // one is what a solid block kills you with (a block you only touch with
      // the white box pushes you up instead).
      const ph = hitboxHalf(player);
      // Show Hitboxes Trail: the box as it stood on earlier steps, fading with age
      if (gigaHack().hitboxTrail) {
        // As the game's own hitbox trail (2.209, user capture): a thin yellow
        // outline of the player's box, and a small filled square in the middle
        // of the box on the step a click landed. APPROXIMATION: drawn from a
        // screenshot, not decoded - one outline every other step, 0.4 thick.
        const thin = (x: number, y: number, hw: number, rotation: number) => {
          const cos = Math.cos(rotation), sin = Math.sin(rotation), t = 0.4;
          const edge = (dx: number, dy: number, w: number, h: number) =>
            renderer.draw(white.tex, 2, 2, white.frame, x + dx * cos - dy * sin, y + dx * sin + dy * cos,
              w, h, rotation, 1, 1, 0, 0.85);
          edge(0, hw, hw * 2, t); edge(0, -hw, hw * 2, t); edge(-hw, 0, t, hw * 2); edge(hw, 0, t, hw * 2);
        };
        for (let i = 0; i < hitboxTrail.length; i++) {
          const h = hitboxTrail[i];
          if ((i + hitboxTrailShifted) % 2 === 0 || h.click) thin(h.x, h.y, h.half, h.rot);
          if (h.click) renderer.draw(white.tex, 2, 2, white.frame, h.x, h.y, 5, 5, 0, 1, 0.9, 0, 1);
        }
      }
      const rot = hitboxSpin(player);
      box(player.x, player.y, ph, ph, 1, 0, 0, rot);
      const ih = PLAYER_INNER_HALF * (player.mini ? MINI_SCALE : 1);
      box(player.x, player.y, ih, ih, 0, 0, 1, rot);
    }

    // Giga-Hack Show Triggers: a marker on every trigger, with its object id
    if (font && gigaHack().showTriggers) {
      for (const o of triggerObjs) {
        if (o.x < camX - zvW / 2 - 30 || o.x > camX + zvW / 2 + 30) continue;
        renderer.draw(white.tex, 2, 2, white.frame, o.x, o.y, 22, 22, 0, 0.1, 0.9, 1, 0.35);
        font.draw(renderer, String(o.id), o.x, o.y - 3, 0.16, 1, 1, 1, 0.95, 0);
      }
    }
    if (font && startPosNote) {
      startPosNote.t += 1 / 60;
      const a = Math.min(1, 2.5 - startPosNote.t);
      if (a <= 0) startPosNote = undefined;
      else font.draw(renderer, startPosNote.text, camLeft + viewW / 2, camY + viewH - 40, 0.3, 1, 1, 1, a, 0);
    }
    // `Hide Attempts` (game variable 0135) hides the counter; practice mode has
    // a second variable of its own (0134), which the port does not expose, so
    // in practice the counter shows as it does by default (`updateAttempts`,
    // win 0x3b9d0f-0x3b9db7)
    if (font && attemptLabel && !paused && !completed && !save.settings().hideAttempts && !gigaHack().hideAttempts
      && !sim.triggers?.rt.options.hideAttempts) {
      font.draw(renderer, `Attempt ${gigaHack().totalAttempts && scoredBase ? save.levelStats(levelNum).attempts : attempts}`, attemptLabel.x, attemptLabel.y,
        0.32, 1, 1, 1, 0.85, 0);
    }

    // UI objects (trigger 3613): pinned to the screen, in shader layer 14
    if (hasUiTrigger) {
      if (uiFor.w !== viewW || uiFor.h !== viewH) {
        scene.uiPos = uiPlacement(scene.level, viewW, viewH);
        uiFor = { w: viewW, h: viewH };
      }
      if (scene.uiPos?.size) {
        layerOpen(14);
        renderer.camera = { x: viewW / 2, y: viewH / 2, scale };
        scene.drawObjects(viewW / 2, viewW, viewW / 2, viewH / 2, viewH, -Infinity, Infinity, true);
      }
    }
    // a range reaching past the ground (14 UI, 15 the top) ends here, under the HUD
    if (postOpen) { applyShader(); postOpen = false; }
    // UI stays fixed on screen even while the world camera shakes.
    renderer.camera = { x: camX, y: camCentreY, scale };
    // the gravity-flip sweep (see `gravFx`): a real flip of player 1 — not the
    // reset of a new attempt, which also changes the flag
    {
      const flipped = player.gravityFlipped;
      if (lastFlipped !== null && flipped !== lastFlipped && !sim.dead && (player.flipAge ?? 1) < 0.05 && gravLine) {
        gravFx.push({ t: 0, flip: flipped, lines: newGravLines(viewW) });
      }
      lastFlipped = flipped;
      for (let k = gravFx.length - 1; k >= 0; k--) {
        const fx = gravFx[k];
        if (!paused) fx.t += frame;
        if (fx.t >= 0.4 || !gravLine) { gravFx.splice(k, 1); continue; }
        const u = fx.t / 0.4;
        const from = -viewH / 2 - 95, to = viewH / 2 + 95;
        const cy = camCentreY + (fx.flip ? from + (to - from) * u : to + (from - to) * u);
        const [cr, cg, cb] = fx.flip ? [1, 1, 0] : [0, 1, 1];
        for (const l of fx.lines) {
          const h = gravLine.frame.h * l.sy;
          renderer.draw(gravLine.tex, gravLine.texW, gravLine.texH, gravLine.frame,
            camX + l.x, cy + l.y, gravLine.frame.w * l.sx, fx.flip ? h : -h, 0, cr, cg, cb, l.a, "additive");
        }
      }
    }
    uiButtons = [];

    // --- the sourced HUD: progress bar, percentage and pause button ---
    //
    // Hidden once the level is complete: `EndLevelLayer` takes the screen, and
    // leaving a live pause button under it would let a click reach a control
    // the original has already removed.
    if (font && !completed) {
      const st = save.settings();
      const hudSettings: HudSettings = {
        showProgressBar: st.showProgressBar,
        showPercentage: st.showPercentage,
        showPauseButton: st.showPauseButton && !gigaHack().hidePauseButton,
        pauseButtonOnLeft: st.pauseButtonOnLeft,
        percentageDecimals: gigaHack().accuratePercent ? gigaHack().percentDecimals : st.percentageDecimals,
      };
      const geometry = hudGeometry(viewW, viewH,
        hudTex.groove.texW * HD, hudTex.groove.texH * HD, hudSettings);
      lastHudGeometry = geometry;
      drawHud({
        renderer, font, textures: hudTex,
        originX: camX, originY: camCentreY,
        geometry, settings: hudSettings,
        // both the bar and the label read the *live* position, as
        // `getCurrentPercent` does — not the best progress
        percent: currentPercent(progX(drawX), L),
        fillColor: P1,
        pauseFrame, pauseScale: 1,
      });
      if (hudSettings.showPauseButton && pauseFrame && !paused && !sim.ended) {
        uiButtons.push({
          id: "pause", x: geometry.pauseX, y: geometry.pauseY,
          // Native `CCMenuItemSpriteExtra::setSizeMult(4)`, not the trimmed art.
          w: pauseFrame.frame.sourceW * HD * PAUSE_SIZE_MULT,
          h: pauseFrame.frame.sourceH * HD * PAUSE_SIZE_MULT,
          action: () => {
            setPaused(true);
            menuIndex = PAUSE_ROW.findIndex(r => r.id === "resume");
            menuKeys = false;
          },
        });
      }
      // `Show Time` (0145): the attempt's clock under the bar. APPROXIMATION: the
      // label's format and place are not decoded; m:ss.cc, centred below the bar.
      if (st.showTime) {
        const t = runSteps * STEP;
        const m = Math.floor(t / 60), sec = t - m * 60;
        const text = `${m}:${sec < 10 ? "0" : ""}${sec.toFixed(2)}`;
        font.draw(renderer, text, camX, camCentreY + geometry.barY - 20, 0.2, 1, 1, 1, 0.9, 0);
      }
      // `Show Info Label` (0109): FPS, the session's best run and clicks per second,
      // three lines at the top left (docs/ui-parity/reference/native-hud-*)
      if (st.showInfoLabel) {
        const nowMs = performance.now();
        while (info.clicks.length && nowMs - info.clicks[0] > 1000) info.clicks.shift();
        const cps = info.clicks.length;
        if (cps > info.maxCps) info.maxCps = cps;
        const lines = [
          `FPS: ${Math.round(info.fps)}`,
          `Best Run: ${info.runFrom.toFixed(2)}-${info.runTo.toFixed(2)}%`,
          `${cps}/${info.maxCps}/${info.totalClicks} CPS`,
        ];
        lines.forEach((text, i) => {
          font.draw(renderer, text, camX - viewW / 2 + 3.4,
            camCentreY + viewH / 2 - 9.1 - i * 12.3, 0.15, 1, 1, 1, 0.55, -1);
        });
      }
      // Giga-Hack status: the same font, size and spacing as the Info Label, in the
      // chosen corner (under the Info Label when they share the top left)
      {
        const all = statusLines();
        const k = gigaHack().statusScale, op = gigaHack().statusOpacity;
        for (let corner = 0; corner < 4; corner++) {
          const lines = all.filter((l) => l.corner === corner);
          const right = corner === 1 || corner === 3, bottom = corner >= 2;
          const skip = corner === 0 && st.showInfoLabel ? 3 : 0;
          // stacked away from the screen's edge, each line as tall as its own scale
          let off = 0;
          for (const l of bottom ? lines.slice().reverse() : lines) {
            const lk = k * l.scale, lop = op * l.opacity;
            const y = bottom
              ? camCentreY - viewH / 2 + off + 9.1 * lk
              : camCentreY + viewH / 2 - off - 9.1 * lk - skip * 12.3;
            off += 12.3 * lk;
            const x = right ? camX + viewW / 2 - 3.4 : camX - viewW / 2 + 3.4;
            if (l.dot) {
              const d = 6 * lk, c = fxTex.circle;
              renderer.draw(c.tex, c.texW, c.texH, c.frame, x + (right ? -d / 2 : d / 2), y, d, d, 0, l.r, l.g, l.b, lop);
            } else font.draw(renderer, l.text, x, y, 0.15 * lk, l.r, l.g, l.b, lop, right ? 1 : -1);
          }
        }
      }
      // Practice mode's two on-screen buttons, place and remove a checkpoint
      // (`docs/ui-parity/reference/native-hud-practice-*`: 73 x 48 and 46.5 x 48
      // units, centred 120.6 below the screen's middle at x -28.2 and +41.6, the
      // key's letter under each). The original also prints the gamepad glyph
      // beside the letter; the web port has none. They are real buttons, so a
      // tap or click works on a phone.
      // they stay on screen, dimmed by the overlay, under the pause menu; only live while playing
      if (practice && hudSheet) {
        const place = hudSheet.require("GJ_checkpointBtn_001.png");
        const remove = hudSheet.require("GJ_removeCheckBtn_001.png");
        const row = CHECKPOINT_BTN_Y;
        const buttons: { id: string; frame: UiFrame; x: number; label: string; labelDx: number;
          action: () => void }[] = [
          { id: "placeCheckpoint", frame: place, x: CHECKPOINT_PLACE_X, label: "Z", labelDx: -8,
            action: () => { if (!save.settings().disableCheckpoints && !sim.dead) checkpoints.place(sim, camY, true); } },
          { id: "removeCheckpoint", frame: remove, x: CHECKPOINT_REMOVE_X, label: "X", labelDx: -6,
            action: () => { checkpoints.remove(); } },
        ];
        for (const b of buttons) {
          drawUiSprite(renderer, b.frame, camX + b.x, camCentreY + row);
          font.draw(renderer, b.label, camX + b.x + b.labelDx, camCentreY + row + CHECKPOINT_LABEL_DY,
            0.34, 1, 1, 1, 1, 0);
          if (!paused) {
            uiButtons.push({ id: b.id, x: b.x, y: row, w: b.frame.frame.sourceW * HD, h: b.frame.frame.sourceH * HD,
              action: b.action });
          }
        }
      }
      // The original shows **no** "Practice Mode" text during play — the mode is
      // read off the checkpoint buttons and the pause menu's `GJ_practiceTxt`.
      // The label that used to sit here was the port's own development hint.
    }

    // --- screen-space particles: speed streaks, the ending's bursts ---
    if (oneShots.live.some((o) => o.screen)) {
      renderer.flush();
      renderer.camera = { x: 0, y: 0, scale };
      for (const o of oneShots.live) {
        if (!o.screen) continue;
        // the speed streaks sit at `(screenRight + 10, winH / 2)`
        if (o.anchorRight) o.e.x = viewW / 2 + 10;
        drawEmitter(o.e);
      }
      renderer.camera = { x: camX, y: camCentreY, scale };
    }

    // --- the ending's screen-space half: fireworks, the banner ---
    if (endSeq && hudSheet) {
      renderer.flush();
      renderer.camera = { x: 0, y: 0, scale };
      const bannerFrame = hudSheet.require(practice ? PRACTICE_COMPLETE_FRAME : COMPLETE_FRAME);
      drawEndScreen(renderer, endSeq, endTex, { p1: P1, p2: P2 },
        (s) => drawUiSprite(renderer, bannerFrame, 0, BANNER_DY, { scale: s }));
      renderer.camera = { x: camX, y: camCentreY, scale };
    }

    // --- `showNewBest`: a node at screen centre + 20, popped in with an elastic scale ---
    if (newBest) {
      if (!paused) newBest.t += frame;
      const k = newBestScale(newBest.t);
      const nbFrame = hudSheet?.has(NEW_BEST_FRAME) ? hudSheet.require(NEW_BEST_FRAME) : null;
      if (k === null) newBest = null;
      else if (font && nbFrame) {
        const cy = camCentreY + NEW_BEST_Y;
        // the sprite's anchor is (0.5, 0): its bottom edge rides on the node's origin
        drawUiSprite(renderer, nbFrame, camX, cy + (contentSize(nbFrame.frame).h * k) / 2,
          { scale: k });
        // the label hangs from (0, -4) with anchor (0.5, 1)
        const ls = HD * NEW_BEST_LABEL_SCALE * k;
        font.draw(renderer, newBestLabel(newBest.percent), camX,
          cy + NEW_BEST_LABEL_Y * k - font.font.base * ls, ls, 1, 1, 1, 1, 0);
        // the orbs this best paid (`showNewBest`'s `orbs` argument).
        // APPROXIMATION: the row's place and size under the percentage
        if (newBest.orbs > 0) {
          const os = ls * 0.7, oy = cy + (NEW_BEST_LABEL_Y - 34) * k - font.font.base * os;
          const text = `+${newBest.orbs}`;
          font.draw(renderer, text, camX - 8 * k, oy, os, 1, 1, 1, 1, 0);
          if (hudSheet?.has("currencyOrbIcon_001.png")) {
            drawUiSprite(renderer, hudSheet.require("currencyOrbIcon_001.png"),
              camX - 8 * k + font.measure(text) * os / 2 + 10 * k, oy + font.font.base * os / 2 + 6 * k, { scale: k * 0.8 });
          }
        }
      }
    }

    // --- the reproduced PauseLayer ---
    if (paused && !completed && font && hudSheet && !gigaHack().hidePauseMenu) {
      const L = pauseLayout(viewW, viewH);
      // the layer's own setOpacity(75) dims the level behind the panel
      renderer.draw(white.tex, 2, 2, white.frame, camX, camCentreY, viewW, viewH, 0,
        DIM_COLOR[0], DIM_COLOR[1], DIM_COLOR[2], DIM_OPACITY);
      drawNineSlice(renderer, pauseTex.panel, camX, camCentreY, L.panelW, L.panelH,
        { r: DIM_COLOR[0], g: DIM_COLOR[1], b: DIM_COLOR[2], a: PANEL_OPACITY });

      // the level's own name across the top, as CCLabelBMFont(m_levelName)
      const nameScale = HD * NAME_SCALE;
      font.draw(renderer, custom?.name ?? LEVELS[levelNum - 1]?.name ?? `Level ${levelNum}`,
        camX, camCentreY + L.nameY - (font.font.base - font.font.lineHeight / 2) * nameScale,
        nameScale, 1, 1, 1, 1, 0);

      // both progress bars, normal above practice, as setupProgressBars builds them
      const st = bestStats();
      drawPauseBar({
        renderer, font, bar: pauseTex.bar, cx: camX, cy: camCentreY + L.barNormalY,
        percent: st.normal, color: [0, 255, 0], label: `${Math.floor(st.normal)}%`,
        title: "Normal Mode",
      });
      drawPauseBar({
        renderer, font, bar: pauseTex.bar, cx: camX, cy: camCentreY + L.barPracticeY,
        percent: st.practice, color: [0, 255, 255], label: `${Math.floor(st.practice)}%`,
        title: "Practice Mode",
      });

      // the icon row, laid out by the original's own alignment rule
      const widths = PAUSE_ROW.map((r) => {
        const f = hudSheet.require(r.id === "practice" && practice ? PRACTICE_OFF_FRAME : r.frame);
        return f.frame.sourceW * HD;
      });
      const total = widths.reduce((a, b) => a + b, 0) + (PAUSE_ROW.length - 1) * ROW_PADDING;
      let cursor = -total / 2;
      PAUSE_ROW.forEach((entry, i) => {
        const w = widths[i];
        const x = cursor + w / 2;
        cursor += w + ROW_PADDING;
        const frame = hudSheet.require(
          entry.id === "practice" && practice ? PRACTICE_OFF_FRAME : entry.frame);
        const h = frame.frame.sourceH * HD;
        const on = i === menuIndex && menuKeys;
        drawUiSprite(renderer, frame, camX + x, camCentreY + L.rowY,
          { scale: on ? 1.1 : 1 });
        uiButtons.push({
          id: entry.id, x, y: L.rowY, w, h,
          action: () => { menuIndex = i; chooseMenu(); },
        });
      });

      // the practice hint (for a player who has never pressed practice) and the gear
      if (showPracticeHint(save.settings().clickedPractice)) {
        drawUiSprite(renderer, hudSheet.require("GJ_practiceTxt_001.png"),
          camX + L.practiceBannerX, camCentreY + L.practiceBannerY);
      }
      const gear = hudSheet.require("GJ_optionsBtn_001.png");
      drawUiSprite(renderer, gear, camX + L.gearX, camCentreY + L.gearY, { scale: GEAR_SCALE });

      // the two sliders side by side, each named 20 above at 0.5
      volume.place("music", L.musicSliderX, L.sliderY);
      volume.place("sfx", L.sfxSliderX, L.sliderY);
      volume.draw(renderer, camX, camCentreY);
      drawLabel(renderer, font, "Music", camX + L.musicSliderX,
        camCentreY + L.sliderY + SLIDER_LABEL_DY, SLIDER_LABEL_SCALE);
      drawLabel(renderer, font, "SFX", camX + L.sfxSliderX,
        camCentreY + L.sliderY + SLIDER_LABEL_DY, SLIDER_LABEL_SCALE);
      uiButtons.push({
        id: "settings", x: L.gearX, y: L.gearY,
        w: gear.frame.sourceW * HD * GEAR_SCALE,
        h: gear.frame.sourceH * HD * GEAR_SCALE,
        action: openGameOptions,
      });
    }

    // --- the reproduced EndLevelLayer ---
    if (completed && font && goldFont && hudSheet) {
      // `EndLevelLayer::init` is `GJDropDownLayer::init(" ", 230, true)`, and
      // `customSetup` nudges the settled position 5 up. Drawn in plain screen
      // space, like the pause gear's popup.
      renderer.flush();
      renderer.camera = { x: 0, y: 0, scale };
      endT = Math.min(1, endT + frame / DROP_DURATION);
      const L = dropDownLayout(viewW, viewH, END_LEVEL_HEIGHT, endT);
      const slide = L.slide + END_LEVEL_Y_NUDGE;

      renderer.draw(white.tex, white.texW, white.texH, white.frame,
        0, 0, viewW, viewH, 0, 0, 0, 0, DROP_DIM_OPACITY * endT);
      drawDropDownPanel(renderer, hudSheet, font, white,
        { ...L, bottom: L.bottom + END_LEVEL_Y_NUDGE, cy: L.cy + END_LEVEL_Y_NUDGE,
          titleY: L.titleY + END_LEVEL_Y_NUDGE }, " ");

      const st = save.levelStats(levelNum);
      const stats: EndLevelStats = {
        attempts, jumps: sessionJumps, time: runSteps * STEP, practice,
        // the coin row is the level's own coin count, and the ordinals shown
        // filled are the ones the save actually holds — never a placeholder
        coinCount: COINS_PER_LEVEL,
        coinsHeld: st.coins,
      };
      const coinBlank = hudSheet.require(COIN_BLANK_FRAME);
      const endLayout = endLevelLayout(stats, coinBlank.frame.sourceW * HD);
      drawEndLevel({
        renderer, goldFont, bigFont: font,
        banner: hudSheet.require(practice ? PRACTICE_COMPLETE_FRAME : COMPLETE_FRAME),
        coinBlank, coinFilled: hudSheet.require(COIN_FILLED_FRAME),
        layout: endLayout, stats, endText, slide,
      });

      // the button row: Replay and Menu always, plus Restart-from-checkpoint
      // in practice. `menuIndex` still drives keyboard selection.
      const buttons: { id: string; frame: string; x: number }[] = [
        { id: "replay", frame: REPLAY_FRAME, x: endLayout.replayX },
        { id: "quit", frame: MENU_FRAME, x: endLayout.menuX },
      ];
      if (endLayout.restartCheckpointX !== null) {
        buttons.unshift({
          id: "restartCheckpoint", frame: RESTART_CHECKPOINT_FRAME,
          x: endLayout.restartCheckpointX,
        });
      }
      buttons.forEach((b, i) => {
        const f = hudSheet.require(b.frame);
        const y = endLayout.buttonRowY + slide;
        drawUiSprite(renderer, f, b.x, y, { scale: i === menuIndex && menuKeys ? 1.1 : 1 });
        uiButtons.push({
          id: b.id, x: b.x, y,
          w: f.frame.sourceW * HD, h: f.frame.sourceH * HD,
          action: () => { menuIndex = i; chooseMenu(); },
        });
      });
    }

    // `fadeAndRemove`'s white layer sits on the scene, over the results too
    if (endSeq) {
      renderer.flush();
      renderer.camera = { x: 0, y: 0, scale };
      drawEndFlash(renderer, endSeq, endTex, viewW, viewH);
    }

    // `GameOptionsLayer` is a popup over everything, in plain screen space
    if (gameOptions) {
      gameOptionsHost?.update(frame);
      gameOptions.layout(viewW);
      renderer.flush();
      renderer.camera = { x: 0, y: 0, scale };
      gameOptions.draw(viewW, viewH);
    }

    if (hud) {
      const pct = ((player.x / L) * 100).toFixed(1);
      hud.textContent =
        `x ${player.x.toFixed(1)}   y ${player.y.toFixed(1)}\n`
        + `yVel ${player.yVel.toFixed(0)}   ${pct}%\n`
        + `${player.mode}${player.mini ? " mini" : ""}`
        + `${player.gravityFlipped ? " flipped" : ""}${player.onGround ? " ground" : ""}\n`
        + `speed ${run.speed.toFixed(0)}   attempt ${attempts}\n`
        + (paused ? "PAUSED" : "esc to pause")
        + (practice ? `  [practice ${checkpoints.length}cp${checkpoints.auto ? " auto" : ""}]` : "")
        + (sim.events?.length
          ? "\n\nrecent:\n" + sim.events.map((e) =>
              `  ${e.what} @${e.x.toFixed(0)},${e.y.toFixed(0)} v${e.yVel.toFixed(0)}`).join("\n")
          : "");
    }

    fade.draw(frame, scale, viewW, viewH);
    renderer.flush();
    // tooling: the loop's own JS time (sim steps, scene build-up, draw calls)
    loopMs[loopI++ % loopMs.length] = performance.now() - now;
    if (wantScreenshot) {
      // taken inside the frame, while the canvas still holds what was drawn
      wantScreenshot = false;
      const a = document.createElement("a");
      a.href = renderer.canvas.toDataURL("image/png");
      a.download = `giga-hack-${Date.now()}.png`;
      a.click();
    }
    requestAnimationFrame(loop);
  };
  loop();

  (window as unknown as Record<string, unknown>).__play = {
    state: player,
    // tooling only: why the last attempt ended
    get death() { return sim.deathCause; },
    // tooling only: the robot/spider limb clocks, so a headless check can hold
    // a chosen pose instead of catching whatever frame the animation is on
    limbAnim,
    // tooling only: the live trigger runtime and its trigger list. `?x=` skips
    // every portal behind the start but not the triggers, so a visual check of
    // a mid-level colour/move state has to advance these itself.
    triggers: sim.triggers,
    // tooling only: the drawing scene, so a capture harness can hold the
    // object-animation clock still (`scripts/animcapture.mjs`)
    scene,
    get info() {
      return {
        attempts, dead: sim.dead, x: player.x, y: player.y,
        view: drawnView, followCentre,
        loopMs: (() => { const a = [...loopMs].filter((v) => v > 0).sort((x, y) => x - y);
          return a.length ? { p50: a[a.length >> 1], p95: a[Math.floor(a.length * 0.95)], max: a[a.length - 1] } : null; })(),
        percent: (best / L) * 100, maxX: scene.maxX, levelLength: L,
        // what the HUD actually prints: the live position, floored, as
        // `PlayLayer::getCurrentPercentInt` does
        hudPercent: currentPercentInt(progX(endSeq ? endSeq.pose(1).x : player.x), L),
        // the level's end has triggered (the sim's rule), and how far the
        // presentation has got through the ending
        ended: sim.ended,
        ending: endSeq
          ? { t: endSeq.t, drawX: endSeq.pose(1).x, portalY, banner: endSeq.bannerScale(),
              flash: endSeq.flashOpacity(), complete: endSeq.complete }
          : null,
        jumps: sessionJumps,
        // tooling only: the live pause/completion controls and their design-space
        // rects, so a harness can click the real button instead of a guessed spot
        controls: uiButtons.map((b) => ({ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h })),
        endLevel: completed
          ? { t: endT, endText, time: runSteps * STEP, attempts, jumps: sessionJumps, practice }
          : null,
        gameOptions: gameOptions
          ? { controls: gameOptions.controls() }
          : null,
        // tooling only: the pause sliders' thumbs and values
        volume: paused
          ? { controls: volume.controls(), music: volume.value("music"), sfx: volume.value("sfx") }
          : null,
        livePercent: currentPercent(player.x, L),
        // tooling only: where the HUD actually laid itself out this frame, so a
        // headless check can prove it does not follow world shake or mirroring
        hud: lastHudGeometry,
        mode: player.mode, mini: player.mini, coins: run.coins,
        speed: run.speed, mirrored: run.mirrored,
        paused,
        // tooling only: lets a headless check confirm the pause menu really
        // freezes the music rather than just the simulation
        audioState: audio.state,
        // tooling only: camera bottom edge + the partner's y, so a headless
        // check can prove the dual camera is static and centred instead of
        // eyeballing screenshots
        camY,
        dualY: sim.dual?.player.y ?? null,
        // tooling only: practice mode and the checkpoint stack, so a headless
        // check can prove a death rewound to a diamond instead of to x=0
        practice,
        checkpoints: checkpoints.list.map((c) => ({ x: c.x, y: c.y, manual: c.manual })),
        autoCheckpoints: checkpoints.auto,
        completed,
        saved: save.levelStats(levelNum),
        // tooling only: how much of the level the object table could not place,
        // which is the M8 audit's main signal. `skipped` is the raw total and
        // reads far worse than reality — most of it is triggers and editor-only
        // ids the real game does not draw either. `skippedArt` is the number
        // that means something: objects that should have been on screen.
        skipped: scene.skipped,
        skippedArt: scene.skippedArt,
        skippedInvisible: scene.skippedInvisible,
        unknownIds: [...scene.unknownIds],
        objects: scene.level.objects.length,
        effects: {
          events: { coin: effectEvents.coin, collect: effectEvents.collect,
            orb: [...effectEvents.orb], dash: [...effectEvents.dash] },
          destroyed: [...sim.destroyed],
          pendingCoins: [...pending.ordinals()],
          coinPickups: coinPickups.map(s => ({ age: s.age, ...coinPickupPose(s) })),
          waves: waves.map(w => ({ kind: w.kind ?? "death", x: w.x, y: w.y, t: w.t,
            from: w.spec.from, to: w.spec.to, duration: w.spec.duration, pose: circleWaveAt(w.spec, w.t) })),
          dash: dashArt.map((s, slot) => ({ totalTime: s.totalTime, age: s.age, loop: s.loop,
            entries: s.entries.length, remnants: s.remnants.length, sprites: dashArtSprites(s),
            emitterActive: (slot === 0 ? pfx1 : pfx2)?.dash.active ?? false,
            particles: (slot === 0 ? pfx1 : pfx2)?.dash.count ?? 0,
            limb: slot === 0 ? { ...limbAnim.p1 } : { ...limbAnim.p2 } })),
        },
        particles: (pfx1?.emitters().reduce((n, e) => n + e.count, 0) ?? 0)
          + (pfx2?.emitters().reduce((n, e) => n + e.count, 0) ?? 0)
          + oneShots.live.reduce((n, o) => n + o.e.count, 0)
          + [...objFx.values()].reduce((n, e) => n + e.count, 0),
        emitters: { objects: objFx.size, oneShots: oneShots.live.length,
          streak: pfx1?.streak.count ?? 0, wave: pfx1?.wave.count ?? 0 },
        // tooling only: the live camera shake and the trigger driving it, so a
        // headless check can prove trigger 1520 actually moves the camera
        // rather than only passing its unit test
        shake: shake.strength,
        shakeOffset: { x: shake.x + camShake.x, y: shake.y + camShake.y },
        triggerShake: sim.triggers?.rt.shake.remaining ?? 0,
      };
    },
    /** tooling only: drive the pause menu without synthesising key events */
    setPractice: (on: boolean) => {
      if (practice === on) return;
      bankProgress();
      best = 0;
      practice = on;
      reset();
    },
    placeCheckpoint: () => checkpoints.place(sim, camY, true),
    switchStartPos: (dir: number) => switchStartPos(dir),
    startPos: () => ({ at: startPos ? startList.findIndex((p) => p.index === startPos!.index) + 1 : 0, of: startList.length, testMode }),
    removeCheckpoint: () => checkpoints.remove(),
    kill: () => { sim.dead = true; },
    /** start a new attempt now (manual mode has no death timer to do it) */
    retry: () => { deadFor = 0; reset(); },
    jump: () => { if (!paused && !sim.dead && !sim.ended && !completed) { holding = true; pressSim(); } },
    reset,
    respawnAtCheckpoint,
    endJump: () => { holding = false; },
    /**
     * Advance exactly one 60 Hz input tick (used with `?manual=1` to replay a
     * recorded run deterministically). `held` is the input state for the tick;
     * a false->true transition counts as a fresh press, as a real tap would.
     */
    stepTick: (held: boolean) => {
      // the same gate `press` has: nothing reaches a locked player
      if (paused || completed) return !sim.dead;
      if (held && !holding && !sim.ended) pressSim();
      holding = held;
      for (let i = 0; i < 4 && !sim.dead; i++) {
        stepGame();
        pressUnseen = false;
        if (releaseAfterStep) { releaseAfterStep = false; holding = false; }
      }
      if (progX(player.x) > best) best = progX(player.x);
      return !sim.dead;
    },
    setMode: (mode: Gamemode) => setGamemode(player, mode),
    /**
     * Tooling only (`scripts/port-at.mjs`): walk a real run's recorded path,
     * one 240 Hz step per frame, placing player 1 on the recorded position
     * before each step — the same thing the gd-ui-capture mod does inside the
     * game. Triggers, pulses and speed portals then run on the real clock, so
     * a capture matches the native frame at the same x. Flat `[x, y, held]`
     * triples in port space; deaths are ignored.
     */
    followTrace: (flat: number[]) => {
      for (let i = 0; i + 2 < flat.length; i += 3) {
        const held = flat[i + 2] !== 0;
        if (paused || completed) break;
        if (held && !holding) pressSim();
        holding = held;
        const ny = flat[i + 1];
        player.yVel = (ny - player.y) / STEP;
        player.x = flat[i];
        player.y = ny;
        sim.dead = false;
        stepGame(false);
        // The game moves its camera every step, and the cube deadzone depends
        // on where the camera already is — so ease it here too, with the render
        // loop's own rule, or a capture lands with the camera wherever it
        // started (Geometrical Dominator 50% was 100 units off that way).
        const { viewH: vh } = resolveView(renderer.canvas.width, renderer.canvas.height);
        const partner = sim.dual?.player;
        const target = partner
          ? dualCameraBottom(player.dualCamCentre ?? (player.cameraYCenter + partner.cameraYCenter) / 2, vh)
          : cameraBottomTarget(player.mode, player.y, player.gravityFlipped,
            player.cameraYCenter, camY, vh, player.freeMode, freeCam());
        if (yStaticLive()) camY = lastView.y - vh / 2;
        else camY += (target - camY) * Math.min(1, STEP * followRate(!!player.freeMode, player.camEasing));
      }
      sim.dead = false;
      best = player.x;
      // camY: the view's bottom edge in game units (native `m_cameraPosition.y`)
      return { x: player.x, y: player.y, mode: player.mode, camY: camY + GD_Y_OFFSET };
    },
  };
}
