/**
 * Giga-Hack — the port's own mod menu. Nothing in here is part of the game:
 * every entry is an extra a player switches on, in the spirit of the PC mod
 * menus. Its settings live in their own storage key, apart from the game save.
 */

export const GIGAHACK_DEFAULTS = {
  // --- level ---
  noclip: false,
  jumpHack: false,
  instantRespawn: false,
  respawnTime: false,
  respawnSeconds: 0.8,
  autoClicker: false,
  acHold: 5,
  acRelease: 5,
  autoKill: false,
  autoKillAt: 50,
  noclipAccLimit: false,
  noclipAcc: 90,
  noclipDeathLimit: false,
  noclipMaxDeaths: 10,
  frameStepper: false,
  startPosSwitcher: true,
  smartStartPos: true,
  quickCheckpoints: false,
  // --- global ---
  speedhack: false,
  speed: 1,
  speedhackAudio: true,
  safeMode: false,
  autoSafeMode: true,
  // --- display ---
  showHitboxes: false,
  hitboxOnDeath: false,
  showTrajectory: false,
  // --- labels ---
  labels: false,
  labelCorner: 0,
  lblCheat: true,
  lblFps: true,
  lblCps: true,
  lblAttempts: true,
  lblBest: false,
  lblPercent: false,
  lblNoclip: true,
  lblClock: false,
  lblSession: false,
  lblPosition: false,
  lblMode: false,
  lblJumps: false,
  lblTime: false,
  lblFrame: false,
  lblVelocity: false,
  // --- cosmetic ---
  noDeathEffect: false,
  noShake: false,
  noMirror: false,
  hideAttempts: false,
  // --- interface ---
  menuOpacity: 0.92,
};

export type GigaHackSettings = typeof GIGAHACK_DEFAULTS;
export type GigaHackId = keyof GigaHackSettings;

export type GigaHackEntry =
  | { kind: "toggle"; id: GigaHackId; label: string; hint: string; cheat?: boolean; sub?: boolean }
  | { kind: "slider"; id: GigaHackId; label: string; hint: string; min: number; max: number; step: number; sub?: boolean }
  | { kind: "select"; id: GigaHackId; label: string; hint: string; options: string[]; sub?: boolean }
  | { kind: "button"; action: string; label: string; hint: string }
  | { kind: "note"; label: string };

/** the menu's layout: windows of entries, as the menu draws them */
export const GIGAHACK_WINDOWS: { title: string; entries: GigaHackEntry[] }[] = [
  {
    title: "Level",
    entries: [
      { kind: "toggle", id: "noclip", label: "Noclip", cheat: true, hint: "Nothing kills the player" },
      { kind: "toggle", id: "noclipAccLimit", label: "Accuracy Limit", sub: true, hint: "With noclip on, die once the accuracy drops below the limit" },
      { kind: "slider", id: "noclipAcc", label: "Min %", min: 0, max: 100, step: 0.5, sub: true, hint: "The lowest noclip accuracy allowed" },
      { kind: "toggle", id: "noclipDeathLimit", label: "Death Limit", sub: true, hint: "With noclip on, die once more deaths than the limit were skipped" },
      { kind: "slider", id: "noclipMaxDeaths", label: "Max deaths", min: 0, max: 100, step: 1, sub: true, hint: "The most skipped deaths allowed" },
      { kind: "toggle", id: "jumpHack", label: "Jump Hack", cheat: true, hint: "A press jumps even in mid-air" },
      { kind: "toggle", id: "instantRespawn", label: "Instant Respawn", hint: "Restart the moment you die, with no delay" },
      { kind: "toggle", id: "respawnTime", label: "Respawn Time", hint: "Set how long a death lasts before the restart" },
      { kind: "slider", id: "respawnSeconds", label: "Seconds", min: 0, max: 3, step: 0.05, sub: true, hint: "The respawn delay" },
      { kind: "toggle", id: "autoClicker", label: "Auto Clicker", cheat: true, hint: "Press and release on a fixed rhythm, in 60 Hz frames" },
      { kind: "slider", id: "acHold", label: "Hold", min: 1, max: 60, step: 1, sub: true, hint: "Frames the button is held" },
      { kind: "slider", id: "acRelease", label: "Release", min: 1, max: 60, step: 1, sub: true, hint: "Frames the button is up" },
      { kind: "toggle", id: "autoKill", label: "Auto Kill", hint: "Kill the player at a percentage" },
      { kind: "slider", id: "autoKillAt", label: "Kill at %", min: 0, max: 100, step: 1, sub: true, hint: "Where Auto Kill strikes" },
      { kind: "toggle", id: "frameStepper", label: "Frame Stepper", cheat: true, hint: "Freeze the level; the . key advances one frame (1/60 s)" },
      { kind: "toggle", id: "startPosSwitcher", label: "StartPos Switcher", hint: "Q / E switch between a level's start positions" },
      { kind: "toggle", id: "smartStartPos", label: "Smart StartPos", hint: "Start positions take gamemode, speed, size and gravity from the portals before them" },
      { kind: "toggle", id: "quickCheckpoints", label: "Quick Checkpoints", hint: "Practice auto-checkpoints every 100 steps instead of 500 (the game's own option)" },
    ],
  },
  {
    title: "Global",
    entries: [
      { kind: "toggle", id: "speedhack", label: "Speedhack", cheat: true, hint: "Run the game faster or slower" },
      { kind: "slider", id: "speed", label: "Speed", min: 0.1, max: 3, step: 0.05, sub: true, hint: "The speedhack's multiplier" },
      { kind: "toggle", id: "speedhackAudio", label: "Speedhack Audio", sub: true, hint: "The music speeds up and slows down with the game" },
      { kind: "toggle", id: "safeMode", label: "Safe Mode", hint: "Nothing is saved: no progress, attempts, jumps or coins" },
      { kind: "toggle", id: "autoSafeMode", label: "Auto Safe Mode", hint: "Safe Mode switches itself on for any attempt a cheat was used in" },
    ],
  },
  {
    title: "Display",
    entries: [
      { kind: "toggle", id: "showHitboxes", label: "Show Hitboxes", cheat: true, hint: "Draw every collider over the level" },
      { kind: "toggle", id: "hitboxOnDeath", label: "Hitboxes on Death", hint: "Draw the colliders only once you have died" },
      { kind: "toggle", id: "showTrajectory", label: "Show Trajectory", cheat: true, hint: "Draw where the icon goes if you hold (green) or let go (red)" },
    ],
  },
  {
    title: "Labels",
    entries: [
      { kind: "toggle", id: "labels", label: "Show Labels", hint: "Status text in a corner of the screen" },
      { kind: "select", id: "labelCorner", label: "Corner", options: ["Top left", "Top right", "Bottom left", "Bottom right"], sub: true, hint: "Where the labels sit" },
      { kind: "toggle", id: "lblCheat", label: "Cheat Indicator", sub: true, hint: "Green while the attempt is legit, red once a cheat was used" },
      { kind: "toggle", id: "lblFps", label: "FPS", sub: true, hint: "Frames drawn per second" },
      { kind: "toggle", id: "lblCps", label: "CPS", sub: true, hint: "Clicks in the last second, and the most so far" },
      { kind: "toggle", id: "lblAttempts", label: "Attempts", sub: true, hint: "This session's attempt number" },
      { kind: "toggle", id: "lblBest", label: "Best Run", sub: true, hint: "The longest stretch survived this session" },
      { kind: "toggle", id: "lblPercent", label: "Percentage", sub: true, hint: "Progress with two decimals" },
      { kind: "toggle", id: "lblNoclip", label: "Noclip Accuracy", sub: true, hint: "With noclip on: the share of the attempt spent not inside a hazard, and the deaths skipped" },
      { kind: "toggle", id: "lblClock", label: "Clock", sub: true, hint: "The time of day" },
      { kind: "toggle", id: "lblSession", label: "Session Time", sub: true, hint: "How long this level has been open" },
      { kind: "toggle", id: "lblPosition", label: "Position", sub: true, hint: "The icon's x and y" },
      { kind: "toggle", id: "lblMode", label: "Gamemode & Speed", sub: true, hint: "The current gamemode, size, gravity and speed" },
      { kind: "toggle", id: "lblJumps", label: "Jumps", sub: true, hint: "Jumps this session" },
      { kind: "toggle", id: "lblTime", label: "Level Time", sub: true, hint: "Seconds into the attempt" },
      { kind: "toggle", id: "lblFrame", label: "Frame Counter", sub: true, hint: "Physics steps into the attempt (240 a second)" },
      { kind: "toggle", id: "lblVelocity", label: "Velocity", sub: true, hint: "The icon's vertical velocity" },
    ],
  },
  {
    title: "Cosmetic",
    entries: [
      { kind: "toggle", id: "noDeathEffect", label: "No Death Effect", hint: "No explosion or shockwave when you die" },
      { kind: "toggle", id: "noShake", label: "No Shake", hint: "The screen never shakes" },
      { kind: "toggle", id: "noMirror", label: "No Mirror", hint: "Mirror portals do not flip the screen" },
      { kind: "toggle", id: "hideAttempts", label: "Hide Attempts", hint: "No 'Attempt N' text in the level" },
    ],
  },
  {
    title: "Replay",
    entries: [
      { kind: "button", action: "replayRecord", label: "Record", hint: "Record your inputs from the next attempt on; press again to stop" },
      { kind: "button", action: "replayPlay", label: "Play", hint: "Restart and play the recorded inputs back; press again to stop" },
      { kind: "button", action: "replayClear", label: "Clear", hint: "Throw the recording for this level away" },
      { kind: "button", action: "replayExport", label: "Export (.json)", hint: "Download the recording as a file" },
      { kind: "button", action: "replayImport", label: "Import (.json)", hint: "Load a recording exported from here" },
      { kind: "note", label: "Recordings are kept per level." },
    ],
  },
  {
    title: "Utility",
    entries: [
      { kind: "button", action: "screenshot", label: "Screenshot", hint: "Save the current frame as a PNG, without the menu" },
      { kind: "button", action: "restart", label: "Restart Level", hint: "Start a new attempt now" },
      { kind: "button", action: "togglePractice", label: "Practice Mode", hint: "Switch practice mode on or off" },
      { kind: "button", action: "killPlayer", label: "Kill Player", hint: "Die right now" },
    ],
  },
  {
    title: "Interface",
    entries: [
      { kind: "slider", id: "menuOpacity", label: "Menu Opacity", min: 0.4, max: 1, step: 0.02, hint: "How solid the menu's windows are" },
      { kind: "button", action: "resetLayout", label: "Reset Layout", hint: "Put every window back where it started" },
      { kind: "button", action: "clearBinds", label: "Clear Keybinds", hint: "Remove every key bound to a toggle" },
      { kind: "note", label: "Right-click a toggle, then press a key to bind it. Tab opens the menu." },
    ],
  },
];

/** the toggles that make an attempt a cheated one */
export const GIGAHACK_CHEATS: GigaHackId[] = GIGAHACK_WINDOWS
  .flatMap((w) => w.entries)
  .flatMap((e) => e.kind === "toggle" && e.cheat ? [e.id] : []);

/** is a cheat switched on right now? (a speedhack at exactly 1x is not one) */
export function cheating(s: GigaHackSettings): boolean {
  return GIGAHACK_CHEATS.some((id) => id === "speedhack" ? s.speedhack && s.speed !== 1 : s[id] === true);
}

/** the game's time multiplier */
export function gameSpeed(s: GigaHackSettings): number {
  return s.speedhack ? Math.min(3, Math.max(0.1, s.speed)) : 1;
}

/** what the menu keeps besides the settings: key bindings and window positions */
export interface GigaHackLayout {
  binds: Record<string, string>;
  pos: Record<string, { x: number; y: number }>;
}

const KEY = "giga-hack";
let cache: GigaHackSettings | undefined;
let layout: GigaHackLayout | undefined;

/** read stored settings over the defaults; unknown or mistyped values are dropped */
export function parseGigaHack(text: string | null): GigaHackSettings {
  const out = { ...GIGAHACK_DEFAULTS } as Record<string, boolean | number>;
  if (!text) return out as GigaHackSettings;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    for (const k of Object.keys(out)) {
      if (typeof raw[k] === typeof out[k] && (typeof raw[k] !== "number" || Number.isFinite(raw[k]))) out[k] = raw[k] as boolean | number;
    }
  } catch { /* a damaged blob reads as the defaults */ }
  return out as GigaHackSettings;
}

export function parseGigaHackLayout(text: string | null): GigaHackLayout {
  const out: GigaHackLayout = { binds: {}, pos: {} };
  if (!text) return out;
  try {
    const raw = JSON.parse(text) as { binds?: unknown; pos?: unknown };
    if (raw.binds && typeof raw.binds === "object") {
      for (const [k, v] of Object.entries(raw.binds)) if (k in GIGAHACK_DEFAULTS && typeof v === "string") out.binds[k] = v;
    }
    if (raw.pos && typeof raw.pos === "object") {
      for (const [k, v] of Object.entries(raw.pos as Record<string, { x?: unknown; y?: unknown }>)) {
        if (v && typeof v.x === "number" && typeof v.y === "number") out.pos[k] = { x: v.x, y: v.y };
      }
    }
  } catch { /* defaults */ }
  return out;
}

function read(): string | null {
  try { return globalThis.localStorage?.getItem(KEY) ?? null; } catch { return null; }
}
function write() {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify({ ...cache, ...layout })); } catch { /* storage off */ }
}

export function gigaHack(): GigaHackSettings {
  return cache ??= parseGigaHack(read());
}
export function gigaHackLayout(): GigaHackLayout {
  return layout ??= parseGigaHackLayout(read());
}

export function setGigaHack(patch: Partial<GigaHackSettings>) {
  Object.assign(gigaHack(), patch);
  gigaHackLayout();
  write();
}
export function saveGigaHackLayout() {
  gigaHack();
  gigaHackLayout();
  write();
}

/**
 * A recorded run: the inputs by physics step. `press` is the button going
 * down between two steps; `hold` is the held state the step ran with.
 */
export interface MacroEvent { step: number; press?: boolean; hold?: boolean }
export class Macro {
  events: MacroEvent[] = [];
  private held = false;
  private at = 0;

  /** recording: drop everything from `step` on (a restart, or a checkpoint rewind) */
  rewind(step: number, held = false) {
    let n = this.events.length;
    while (n > 0 && this.events[n - 1].step >= step) n--;
    this.events.length = n;
    this.held = held;
    this.at = 0;
    while (this.at < this.events.length && this.events[this.at].step < step) this.at++;
  }
  /** playback: start reading again from `step`, keeping the recording */
  seek(step: number) {
    this.at = 0;
    while (this.at < this.events.length && this.events[this.at].step < step) this.at++;
  }
  recordPress(step: number) { this.events.push({ step, press: true }); }
  recordHold(step: number, hold: boolean) {
    if (hold === this.held) return;
    this.held = hold;
    this.events.push({ step, hold });
  }
  /** playback: the events that belong to `step`, in the order they were made */
  take(step: number): MacroEvent[] {
    const out: MacroEvent[] = [];
    while (this.at < this.events.length && this.events[this.at].step <= step) {
      if (this.events[this.at].step === step) out.push(this.events[this.at]);
      this.at++;
    }
    return out;
  }
  get done(): boolean { return this.at >= this.events.length; }
}
