/**
 * Giga-Hack — the port's own mod menu. Nothing in here is part of the game:
 * every entry is an extra a player switches on, in the spirit of the PC mod
 * menus. Its settings live in their own storage key, apart from the game save.
 */

/** the colours the CPS counter can turn while the button is held (`cpsClickColor`) */
export const CPS_CLICK_COLORS: readonly { name: string; rgb: [number, number, number] }[] = [
  { name: "Green", rgb: [0.3, 1, 0.4] },
  { name: "Red", rgb: [1, 0.3, 0.3] },
  { name: "Blue", rgb: [0.35, 0.6, 1] },
  { name: "Yellow", rgb: [1, 0.9, 0.3] },
  { name: "Cyan", rgb: [0.3, 1, 1] },
  { name: "Pink", rgb: [1, 0.45, 0.85] },
  { name: "Off (white)", rgb: [1, 1, 1] },
];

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
  checkpointLimit: false,
  confirmExit: false,
  confirmRestart: false,
  confirmPractice: false,
  coinsInPractice: false,
  startPosResetCamera: false,
  noclipTint: false,
  clickBetweenFrames: true,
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
  trajectoryLen: 180,
  // --- labels ---
  labels: false,
  labelCorner: 0,
  cheatDot: false,
  lblMessagePos: 0,
  lblMessageScale: 1,
  lblMessageOpacity: 1,
  lblMessageColor: "#ffffff",
  lblTestmodePos: 0,
  lblTestmodeScale: 1,
  lblTestmodeOpacity: 1,
  lblTestmodeColor: "#ffffff",
  lblCheatPos: 0,
  lblCheatScale: 1,
  lblCheatOpacity: 1,
  lblCheatColor: "#ffffff",
  lblFpsPos: 0,
  lblFpsScale: 1,
  lblFpsOpacity: 1,
  lblFpsColor: "#ffffff",
  lblCpsPos: 0,
  lblCpsScale: 1,
  lblCpsOpacity: 1,
  lblCpsColor: "#ffffff",
  lblBestPos: 0,
  lblBestScale: 1,
  lblBestOpacity: 1,
  lblBestColor: "#ffffff",
  lblNoclipPos: 0,
  lblNoclipScale: 1,
  lblNoclipOpacity: 1,
  lblNoclipColor: "#ffffff",
  lblNoclipDeathsPos: 0,
  lblNoclipDeathsScale: 1,
  lblNoclipDeathsOpacity: 1,
  lblNoclipDeathsColor: "#ffffff",
  lblAttemptsPos: 0,
  lblAttemptsScale: 1,
  lblAttemptsOpacity: 1,
  lblAttemptsColor: "#ffffff",
  lblJumpsPos: 0,
  lblJumpsScale: 1,
  lblJumpsOpacity: 1,
  lblJumpsColor: "#ffffff",
  lblTimePos: 0,
  lblTimeScale: 1,
  lblTimeOpacity: 1,
  lblTimeColor: "#ffffff",
  lblPercentPos: 0,
  lblPercentScale: 1,
  lblPercentOpacity: 1,
  lblPercentColor: "#ffffff",
  lblClockPos: 0,
  lblClockScale: 1,
  lblClockOpacity: 1,
  lblClockColor: "#ffffff",
  lblFramePos: 0,
  lblFrameScale: 1,
  lblFrameOpacity: 1,
  lblFrameColor: "#ffffff",
  lblPositionPos: 0,
  lblPositionScale: 1,
  lblPositionOpacity: 1,
  lblPositionColor: "#ffffff",
  lblVelocityPos: 0,
  lblVelocityScale: 1,
  lblVelocityOpacity: 1,
  lblVelocityColor: "#ffffff",
  lblModePos: 0,
  lblModeScale: 1,
  lblModeOpacity: 1,
  lblModeColor: "#ffffff",
  lblSessionPos: 0,
  lblSessionScale: 1,
  lblSessionOpacity: 1,
  lblSessionColor: "#ffffff",
  lblDeadPos: 0,
  lblDeadScale: 1,
  lblDeadOpacity: 1,
  lblDeadColor: "#ffffff",
  lblReplayPos: 0,
  lblReplayScale: 1,
  lblReplayOpacity: 1,
  lblReplayColor: "#ffffff",
  lblCheat: true,
  lblFps: true,
  lblCps: true,
  cpsClickColor: 0,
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
  lblMessage: false,
  message: "",
  lblTestmode: true,
  lblDead: false,
  lblReplay: true,
  hideStatus: false,
  statusScale: 1,
  statusOpacity: 0.75,
  // --- cosmetic ---
  noDeathEffect: false,
  noShake: false,
  noMirror: false,
  hideAttempts: false,
  hidePlayer: false,
  noPulse: false,
  noShaders: false,
  showLayout: false,
  hitboxMultiplier: false,
  hitboxScale: 0.5,
  autoPickupCoins: false,
  solidWaveTrail: false,
  waveTrailSize: 1,
  customWaveTrail: false,
  waveTrailColor: "#ffffff",
  waveTrailColor2: "#ffffff",
  noGlow: false,
  noOrbRing: false,
  noDashFire: false,
  noRobotFire: false,
  noSwingFire: false,
  noShipFire: false,
  trailAlwaysOn: false,
  noTrailBehindWave: false,
  hidePauseMenu: false,
  showTriggers: false,
  lockCursor: false,
  lblNoclipDeaths: true,
  fpsLimit: false,
  fps: 60,
  noTrail: false,
  noWaveTrail: false,
  hitboxTrail: false,
  hitboxTrailLen: 240,
  noCircle: false,
  goldenBest: true,
  noParticles: false,
  noGhostTrail: false,
  noEndShake: false,
  noNewBest: false,
  noCameraZoom: false,
  hidePauseButton: false,
  totalAttempts: false,
  accuratePercent: false,
  percentDecimals: 2,
  // --- interface ---
  menuOpacity: 0.94,
  menuAnimation: 250,
  accent: 0,
};

export type GigaHackSettings = typeof GIGAHACK_DEFAULTS;
export type GigaHackId = keyof GigaHackSettings;

export type GigaHackEntry =
  | { kind: "toggle"; id: GigaHackId; label: string; hint: string; cheat?: boolean; sub?: boolean }
  | { kind: "slider"; id: GigaHackId; label: string; hint: string; min: number; max: number; step: number; sub?: boolean }
  | { kind: "select"; id: GigaHackId; label: string; hint: string; options: string[]; sub?: boolean }
  | { kind: "text"; id: GigaHackId; label: string; hint: string; sub?: boolean }
  | { kind: "color"; id: GigaHackId; label: string; hint: string; sub?: boolean }
  | { kind: "button"; action: string; label: string; hint: string }
  | { kind: "note"; label: string };

/** the accent colours the menu can wear */
export const GIGAHACK_ACCENTS: { name: string; color: string }[] = [
  { name: "Rose", color: "#ff5c7a" },
  { name: "Mint", color: "#5eead4" },
  { name: "Sky", color: "#5aa9ff" },
  { name: "Violet", color: "#a78bfa" },
  { name: "Amber", color: "#fbbf24" },
];

/**
 * The menu's layout: windows of entries, as the menu draws them. An entry
 * marked `sub` is an option of the entry above it and stays folded under it.
 */
export const GIGAHACK_WINDOWS: { title: string; entries: GigaHackEntry[] }[] = [
  {
    title: "Level",
    entries: [
      { kind: "toggle", id: "noclip", label: "Noclip", cheat: true, hint: "Makes the player invincible" },
      { kind: "toggle", id: "noclipTint", label: "Tint", sub: true, hint: "Flash the screen red whenever noclip skips a death" },
      { kind: "toggle", id: "noclipAccLimit", label: "Accuracy Limit", sub: true, hint: "Die once the noclip accuracy drops below the limit" },
      { kind: "slider", id: "noclipAcc", label: "Min %", min: 0, max: 100, step: 0.5, sub: true, hint: "The lowest noclip accuracy allowed" },
      { kind: "toggle", id: "noclipDeathLimit", label: "Death Limit", sub: true, hint: "Die once more deaths than the limit were skipped" },
      { kind: "slider", id: "noclipMaxDeaths", label: "Max deaths", min: 0, max: 100, step: 1, sub: true, hint: "The most skipped deaths allowed" },
      { kind: "toggle", id: "jumpHack", label: "Jump Hack", cheat: true, hint: "A press jumps even in mid-air" },
      { kind: "toggle", id: "autoClicker", label: "Auto Clicker", cheat: true, hint: "Applies inputs at exact intervals, in 60 Hz frames" },
      { kind: "slider", id: "acHold", label: "Hold (frames)", min: 1, max: 60, step: 1, sub: true, hint: "Frames the button is held" },
      { kind: "slider", id: "acRelease", label: "Release (frames)", min: 1, max: 60, step: 1, sub: true, hint: "Frames the button is up" },
      { kind: "toggle", id: "autoKill", label: "Auto Kill", hint: "Kills the player at a percentage" },
      { kind: "slider", id: "autoKillAt", label: "Kill %", min: 0, max: 100, step: 1, sub: true, hint: "Where Auto Kill strikes" },
      { kind: "toggle", id: "coinsInPractice", label: "Collect Coins In Practice", hint: "Coins taken in a practice run are kept when it is completed" },
      { kind: "toggle", id: "confirmExit", label: "Confirm Exit", hint: "Asks for a second click before leaving the level" },
      { kind: "toggle", id: "confirmPractice", label: "Confirm Practice", hint: "Asks for a second click before switching practice mode" },
      { kind: "toggle", id: "confirmRestart", label: "Confirm Reset", hint: "Asks for a second click before restarting the level" },
      { kind: "toggle", id: "autoPickupCoins", label: "Auto Pickup Coins", cheat: true, hint: "Coins are collected as you pass them, wherever they are" },
      { kind: "toggle", id: "hitboxMultiplier", label: "Hitbox Multiplier", cheat: true, hint: "Scales the player's hazard hitbox" },
      { kind: "slider", id: "hitboxScale", label: "Scale (x)", min: 0.05, max: 2, step: 0.05, sub: true, hint: "1 is the game's own size" },
      { kind: "toggle", id: "frameStepper", label: "Frame Stepper", cheat: true, hint: "Freezes the level: . steps a frame forward, , steps one back" },
      { kind: "toggle", id: "instantRespawn", label: "Instant Respawn", hint: "Restart the moment you die" },
      { kind: "toggle", id: "respawnTime", label: "Respawn Time", hint: "Changes how long a death lasts before the restart" },
      { kind: "slider", id: "respawnSeconds", label: "Seconds", min: 0, max: 3, step: 0.05, sub: true, hint: "The respawn delay" },
      { kind: "toggle", id: "showHitboxes", label: "Show Hitboxes", cheat: true, hint: "Visualises level hitboxes" },
      { kind: "toggle", id: "hitboxTrail", label: "Show Hitboxes Trail", hint: "Leaves the player's hitbox behind along its path, while hitboxes are shown" },
      { kind: "slider", id: "hitboxTrailLen", label: "Length", min: 30, max: 960, step: 30, sub: true, hint: "How many physics steps of trail are kept" },
      { kind: "toggle", id: "hitboxOnDeath", label: "Show Hitboxes on Death", hint: "Visualises level hitboxes, only on death" },
      { kind: "toggle", id: "showLayout", label: "Show Layout", hint: "Draws only what you can touch: no decoration, middleground, pulses or shaders" },
      { kind: "toggle", id: "showTriggers", label: "Show Triggers", hint: "Marks every trigger in the level with its object id" },
      { kind: "toggle", id: "showTrajectory", label: "Show Trajectory", cheat: true, hint: "Draws the predicted paths for holding (green) and releasing (red)" },
      { kind: "slider", id: "trajectoryLen", label: "Iterations", min: 60, max: 480, step: 20, sub: true, hint: "How many physics steps ahead the paths run" },
      { kind: "toggle", id: "smartStartPos", label: "Smart StartPos", hint: "Sets gamemode, speed, size and gravity for a StartPos from the portals before it" },
      { kind: "toggle", id: "startPosSwitcher", label: "StartPos Switcher", hint: "Q / E switch between a level's start positions" },
      { kind: "toggle", id: "startPosResetCamera", label: "StartPos Reset Camera", hint: "Force-resets each StartPos's camera" },
      { kind: "toggle", id: "quickCheckpoints", label: "Quick Checkpoints", hint: "Practice auto-checkpoints every 100 steps instead of 500" },
      { kind: "toggle", id: "checkpointLimit", label: "Checkpoint Limit Bypass", hint: "Bypasses the 50 checkpoint limit" },
      { kind: "toggle", id: "clickBetweenFrames", label: "Click Between Frames", hint: "Inputs land on the exact 240 Hz physics step they were made on, whatever the frame rate" },
    ],
  },
  {
    title: "Cosmetic",
    entries: [
      { kind: "toggle", id: "accuratePercent", label: "Accurate Percentage", hint: "Decimal places for the percentage" },
      { kind: "slider", id: "percentDecimals", label: "Decimals", min: 0, max: 4, step: 1, sub: true, hint: "Number of decimals" },
      { kind: "toggle", id: "hideAttempts", label: "Hide Attempts", hint: "No 'Attempt N' text in the level" },
      { kind: "toggle", id: "hidePauseButton", label: "Hide Pause Button", hint: "Hides the pause button" },
      { kind: "toggle", id: "hidePlayer", label: "Hide Player", hint: "Hides the player" },
      { kind: "toggle", id: "noCameraZoom", label: "No Camera Zoom", hint: "Disables camera zoom triggers" },
      { kind: "toggle", id: "goldenBest", label: "Golden Best", hint: "The percentage turns gold while the run is past your best" },
      { kind: "toggle", id: "noCircle", label: "No Circle Effect", hint: "Removes the circle effect from orbs, coins and portals" },
      { kind: "toggle", id: "hidePauseMenu", label: "Hide Pause Menu", hint: "Hides the pause menu, so the paused level can be seen" },
      { kind: "toggle", id: "noDashFire", label: "No Dash Fire", hint: "Removes the fire behind the player while dashing" },
      { kind: "toggle", id: "noDeathEffect", label: "No Death Effect", hint: "No visual effects on death" },
      { kind: "toggle", id: "noEndShake", label: "No End Shake", hint: "Removes camera shake from the level complete animation" },
      { kind: "toggle", id: "noGhostTrail", label: "No Ghost Trail", hint: "Disables the ghost trail effect on players" },
      { kind: "toggle", id: "noGlow", label: "No Glow", hint: "Removes the glow around the player" },
      { kind: "toggle", id: "noMirror", label: "No Mirror", hint: "Disables the mirror portal effect" },
      { kind: "toggle", id: "noNewBest", label: "No New Best Popup", hint: "Disables the new best popup" },
      { kind: "toggle", id: "noOrbRing", label: "No Orb Ring", hint: "Removes the ring that spreads from an orb when it is hit" },
      { kind: "toggle", id: "noParticles", label: "No Particles", hint: "Disables the particle system" },
      { kind: "toggle", id: "noPulse", label: "No Pulse", hint: "Disables pulsing on objects" },
      { kind: "toggle", id: "noRobotFire", label: "No Robot Fire", hint: "Removes the robot's jump burst" },
      { kind: "toggle", id: "noShaders", label: "No Shaders", hint: "Disables in-level shaders" },
      { kind: "toggle", id: "noTrail", label: "No Trail", hint: "Disables the player's trail" },
      { kind: "toggle", id: "noWaveTrail", label: "No Wave Trail", hint: "Disables the wave's trail" },
      { kind: "toggle", id: "solidWaveTrail", label: "Solid Wave Trail", hint: "The wave's trail is one flat colour: no core and no fading streak over it" },
      { kind: "slider", id: "waveTrailSize", label: "Wave Trail Size (x)", min: 0.25, max: 3, step: 0.05, hint: "How thick the wave's trail is" },
      { kind: "toggle", id: "customWaveTrail", label: "Custom Wave Trail", hint: "Changes the wave trail's two colours and nothing else (open this option to pick them)" },
      { kind: "color", id: "waveTrailColor", label: "Primary", sub: true, hint: "The trail's main colour" },
      { kind: "color", id: "waveTrailColor2", label: "Secondary", sub: true, hint: "The trail's thin core, white in the game" },
      { kind: "toggle", id: "noShipFire", label: "No Ship Fire", hint: "Removes the flame and thrust behind the ship and ufo" },
      { kind: "toggle", id: "noSwingFire", label: "No Swing Fire", hint: "Removes the swing's bursts" },
      { kind: "toggle", id: "noTrailBehindWave", label: "No Trail Behind Wave", hint: "Hides the regular trail while in wave mode" },
      { kind: "toggle", id: "trailAlwaysOn", label: "Trail Always On", hint: "The player's trail is always shown" },
      { kind: "toggle", id: "noShake", label: "No Shake", hint: "The screen never shakes" },
      { kind: "toggle", id: "totalAttempts", label: "Show Total Attempts", hint: "Shows total attempt count in-level instead of the session count" },
    ],
  },
  {
    title: "Status",
    entries: [
      { kind: "toggle", id: "labels", label: "Show Status", hint: "Status text in a corner of the screen, in the game's own font" },
      { kind: "select", id: "labelCorner", label: "Position", options: ["Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "Where the status sits" },
      { kind: "slider", id: "statusScale", label: "Scale (x)", min: 0.5, max: 2, step: 0.05, sub: true, hint: "The size of the status text" },
      { kind: "slider", id: "statusOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "How solid the status text is" },
      { kind: "toggle", id: "hideStatus", label: "Hide Status", hint: "Hides the status without changing which fields are on" },
      { kind: "toggle", id: "lblMessage", label: "Message", hint: "A line of your own text" },
      { kind: "text", id: "message", label: "Message text", sub: true, hint: "The text the Message field shows" },
      { kind: "select", id: "lblMessagePos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblMessageScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblMessageOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblMessageColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblTestmode", label: "Testmode", hint: "Says so when the level was started from a StartPos" },
      { kind: "select", id: "lblTestmodePos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblTestmodeScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblTestmodeOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblTestmodeColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblCheat", label: "Cheat Indicator", hint: "Green while the attempt is legit, red once a cheat was used" },
      { kind: "toggle", id: "cheatDot", label: "Dot Only", sub: true, hint: "A small green or red dot instead of the words" },
      { kind: "select", id: "lblCheatPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblCheatScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblCheatOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblCheatColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblFps", label: "FPS Counter", hint: "Frames drawn per second" },
      { kind: "select", id: "lblFpsPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblFpsScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblFpsOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblFpsColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblCps", label: "CPS Counter", hint: "Clicks in the last second, and the most so far" },
      { kind: "select", id: "cpsClickColor", label: "Click colour", options: CPS_CLICK_COLORS.map((c) => c.name), sub: true, hint: "The colour the CPS counter turns while the button is held" },
      { kind: "select", id: "lblCpsPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblCpsScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblCpsOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblCpsColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblBest", label: "Best Run", hint: "The longest stretch survived this session" },
      { kind: "select", id: "lblBestPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblBestScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblBestOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblBestColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblNoclip", label: "Noclip Accuracy", hint: "With noclip on: how much of the run was clean" },
      { kind: "select", id: "lblNoclipPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblNoclipScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblNoclipOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblNoclipColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblNoclipDeaths", label: "Noclip Deaths", hint: "With noclip on: the deaths skipped" },
      { kind: "select", id: "lblNoclipDeathsPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblNoclipDeathsScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblNoclipDeathsOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblNoclipDeathsColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblAttempts", label: "Attempts", hint: "This session's attempt number" },
      { kind: "select", id: "lblAttemptsPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblAttemptsScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblAttemptsOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblAttemptsColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblJumps", label: "Jumps", hint: "Jumps this session" },
      { kind: "select", id: "lblJumpsPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblJumpsScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblJumpsOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblJumpsColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblTime", label: "Level Time", hint: "Seconds into the attempt" },
      { kind: "select", id: "lblTimePos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblTimeScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblTimeOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblTimeColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblPercent", label: "Percentage", hint: "Progress with two decimals" },
      { kind: "select", id: "lblPercentPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblPercentScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblPercentOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblPercentColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblClock", label: "Clock", hint: "The time of day" },
      { kind: "select", id: "lblClockPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblClockScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblClockOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblClockColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblFrame", label: "Frame Counter", hint: "Physics steps into the attempt (240 a second)" },
      { kind: "select", id: "lblFramePos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblFrameScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblFrameOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblFrameColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblPosition", label: "Position", hint: "The icon's x and y" },
      { kind: "select", id: "lblPositionPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblPositionScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblPositionOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblPositionColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblVelocity", label: "Velocity", hint: "The icon's vertical velocity" },
      { kind: "select", id: "lblVelocityPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblVelocityScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblVelocityOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblVelocityColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblMode", label: "Gamemode", hint: "The current gamemode, size, gravity and speed" },
      { kind: "select", id: "lblModePos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblModeScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblModeOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblModeColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblSession", label: "Session Time", hint: "How long this level has been open" },
      { kind: "select", id: "lblSessionPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblSessionScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblSessionOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblSessionColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblDead", label: "Dead", hint: "Says so while the player is dead" },
      { kind: "select", id: "lblDeadPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblDeadScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblDeadOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblDeadColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
      { kind: "toggle", id: "lblReplay", label: "Replay State", hint: "Recording or Playing, while the replay bot is" },
      { kind: "select", id: "lblReplayPos", label: "Position", options: ["Default", "Top-left", "Top-right", "Bottom-left", "Bottom-right"], sub: true, hint: "This field's own corner; Default follows Show Status" },
      { kind: "slider", id: "lblReplayScale", label: "Scale (x)", min: 0.5, max: 3, step: 0.05, sub: true, hint: "This field's own size, on top of Show Status' Scale" },
      { kind: "slider", id: "lblReplayOpacity", label: "Opacity (x)", min: 0.1, max: 1, step: 0.05, sub: true, hint: "This field's own opacity, on top of Show Status' Opacity" },
      { kind: "color", id: "lblReplayColor", label: "Colour", sub: true, hint: "Tints this field; white keeps its own colours" },
    ],
  },
  {
    title: "Cheat Safety",
    entries: [
      { kind: "toggle", id: "autoSafeMode", label: "Auto Safe Mode", hint: "Triggers Safe Mode if cheats have been used in an attempt" },
      { kind: "toggle", id: "safeMode", label: "Safe Mode", hint: "Disables progress and completion of levels" },
      { kind: "button", action: "disableCheats", label: "Disable Cheats", hint: "Switch every cheat off" },
    ],
  },
  {
    title: "Speedhack",
    entries: [
      { kind: "toggle", id: "speedhack", label: "Speedhack", cheat: true, hint: "Runs the game at a set multiplier (open this option to set it)" },
      { kind: "slider", id: "speed", label: "Speed (x)", min: 0.1, max: 3, step: 0.05, sub: true, hint: "The speedhack's multiplier" },
      { kind: "toggle", id: "speedhackAudio", label: "Speedhack Audio", hint: "Matches audio speed to the Speedhack" },
    ],
  },
  {
    title: "Display",
    entries: [
      { kind: "toggle", id: "fpsLimit", label: "FPS Limit", hint: "Caps how many frames are drawn each second; the physics stays at 240 steps" },
      { kind: "slider", id: "fps", label: "FPS", min: 15, max: 240, step: 5, sub: true, hint: "Frames per second" },
    ],
  },
  {
    title: "Replay",
    entries: [
      { kind: "button", action: "replayRecord", label: "Record", hint: "Record your inputs from the next attempt on; press again to stop" },
      { kind: "button", action: "replayPlay", label: "Play", hint: "Restart and play the recorded inputs back; press again to stop" },
      { kind: "button", action: "replayClear", label: "Clear & New", hint: "Throw the recording for this level away" },
      { kind: "button", action: "replayExport", label: "Save Macro", hint: "Download the recording as a .json file" },
      { kind: "button", action: "replayImport", label: "Open Macro", hint: "Load a recording saved from here" },
    ],
  },
  {
    title: "Utility",
    entries: [
      { kind: "button", action: "restart", label: "Restart Level", hint: "Restarts the current level" },
      { kind: "button", action: "togglePractice", label: "Practice Mode", hint: "Toggles practice mode in the current level" },
      { kind: "button", action: "killPlayer", label: "Kill Player", hint: "Die right now" },
      { kind: "button", action: "instantComplete", label: "Instant Complete", hint: "Teleports the player to the end of the level (nothing is saved)" },
      { kind: "button", action: "uncomplete", label: "Uncomplete Level", hint: "Wipes this level's progress, attempts, jumps and coins; click twice" },
      { kind: "toggle", id: "lockCursor", label: "Lock Cursor", hint: "Hides the mouse pointer while playing" },
      { kind: "button", action: "screenshot", label: "Screenshot", hint: "Takes a screenshot, without the menu" },
    ],
  },
  {
    title: "Interface",
    entries: [
      { kind: "select", id: "accent", label: "Theme", options: GIGAHACK_ACCENTS.map((a) => a.name), hint: "The menu's accent colour" },
      { kind: "slider", id: "menuAnimation", label: "Animations (ms)", min: 0, max: 600, step: 25, hint: "How long the menu takes to slide in; 0 turns it off" },
      { kind: "slider", id: "menuOpacity", label: "Opacity", min: 0.4, max: 1, step: 0.02, hint: "How solid the menu's windows are" },
      { kind: "button", action: "resetLayout", label: "Sort Interface", hint: "Put every window back in a row" },
      { kind: "button", action: "clearBinds", label: "Remove Keybinds", hint: "Remove every key bound to a hack" },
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
  /** windows folded down to their title */
  closed: Record<string, boolean>;
}

const KEY = "giga-hack";
let cache: GigaHackSettings | undefined;
let layout: GigaHackLayout | undefined;

/** read stored settings over the defaults; unknown or mistyped values are dropped */
export function parseGigaHack(text: string | null): GigaHackSettings {
  const out = { ...GIGAHACK_DEFAULTS } as Record<string, boolean | number | string>;
  if (!text) return out as GigaHackSettings;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    for (const k of Object.keys(out)) {
      if (typeof raw[k] === typeof out[k] && (typeof raw[k] !== "number" || Number.isFinite(raw[k]))) out[k] = raw[k] as boolean | number | string;
    }
  } catch { /* a damaged blob reads as the defaults */ }
  return out as GigaHackSettings;
}

export function parseGigaHackLayout(text: string | null): GigaHackLayout {
  const out: GigaHackLayout = { binds: {}, pos: {}, closed: {} };
  if (!text) return out;
  try {
    const raw = JSON.parse(text) as { binds?: unknown; pos?: unknown; closed?: unknown };
    if (raw.closed && typeof raw.closed === "object") {
      for (const [k, v] of Object.entries(raw.closed)) if (v === true) out.closed[k] = true;
    }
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

/** the stored settings and layout as they are kept, for the account's cloud copy */
export function gigaHackBlob(): unknown {
  return { ...gigaHack(), ...gigaHackLayout() };
}
/** take settings and layout from a cloud copy; anything unreadable falls back to the defaults */
export function restoreGigaHack(raw: unknown) {
  if (!raw || typeof raw !== "object") return;
  const text = JSON.stringify(raw);
  cache = parseGigaHack(text);
  layout = parseGigaHackLayout(text);
  write();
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

/**
 * Click Between Frames, "Click on Steps" form: inputs wait here with the time
 * they were made at, and each physics step takes the ones made before its end.
 * A press ends a step's share, so a release made inside the same step is seen
 * by the next one and the press is never lost.
 */
export class StepInputQueue {
  private q: { t: number; down: boolean }[] = [];
  get length(): number { return this.q.length; }
  push(t: number, down: boolean) { this.q.push({ t, down }); }
  clear() { this.q.length = 0; }
  /** the inputs for the step that ends at `stepEnd`, in order */
  take(stepEnd: number): boolean[] {
    const out: boolean[] = [];
    while (this.q.length && this.q[0].t < stepEnd) {
      const ev = this.q.shift()!;
      out.push(ev.down);
      if (ev.down) break;
    }
    return out;
  }
}

/** Golden Best's colour for the percentage: gold (255, 215, 0) */
export const GOLDEN_BEST_RGB: readonly [number, number, number] = [1, 215 / 255, 0];

/** whether the run is past the saved best: normal mode only, and never once the level is already beaten */
export function goldenBest(on: boolean, percent: number, savedBest: number, practice: boolean): boolean {
  return on && !practice && savedBest < 100 && Math.floor(percent) > Math.floor(savedBest);
}
