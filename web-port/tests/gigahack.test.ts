// Giga-Hack: the port's own mod menu (not part of the game).
// Smart StartPos ignores the settings stored in a start position and takes them
// from the portals in front of it instead.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { applySmartStart, chosenStartPos, createSim, debugFlags, resetSim, simPress, simStep, smartStart, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";
import { cheating, gameSpeed, GIGAHACK_DEFAULTS, GIGAHACK_WINDOWS, Macro, parseGigaHack, parseGigaHackLayout, StepInputQueue } from "../src/gd/gigahack.ts";

async function start(body: string, smart: boolean) {
  const level = await parseLevelString(`kS38,|;${body}1,1,2,9000,3,-1000;`);
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const sp = chosenStartPos(level)!;
  const s = createSim(0, SPEEDS[1], level, smart ? smartStart(sp) : sp);
  if (smart) applySmartStart(s, world, sp);
  return { s, world, sp };
}

// ship portal, 3x speed, mini and a gravity flip behind the start; a ball portal ahead of it;
// the StartPos itself says "normal-size cube at 1x"
const LEVEL = "1,13,2,300,3,45;1,203,2,450,3,45;1,101,2,600,3,45;1,11,2,750,3,45;1,47,2,2400,3,45;"
  + "1,31,2,1500,3,165,kA2,0,kA4,0;";

test("without Smart StartPos the start position's own settings are used", async () => {
  const { s } = await start(LEVEL, false);
  assert.equal(s.player.mode, "cube");
  assert.equal(s.run.speed, SPEEDS[1]);
  assert.equal(s.player.mini, false);
  assert.equal(s.player.gravityFlipped, false);
});

test("Smart StartPos takes gamemode, speed, size and gravity from the portals before it", async () => {
  const { s } = await start(LEVEL, true);
  assert.equal(s.player.mode, "ship", "the ship portal behind it, not the ball portal ahead");
  assert.equal(s.run.speed, SPEEDS[3]);
  assert.equal(s.player.mini, true);
  assert.equal(s.player.gravityFlipped, true);
  assert.deepEqual([s.player.x, s.player.y, s.player.yVel], [1500, 165, 0], "still standing on the start position");
});

test("a restart on a smart start position lands in the same state", async () => {
  const { s, world, sp } = await start(LEVEL, true);
  resetSim(s, 0, SPEEDS[1], smartStart(sp));
  applySmartStart(s, world, sp);
  assert.equal(s.player.mode, "ship");
  assert.equal(s.run.speed, SPEEDS[3]);
  assert.equal(s.player.x, 1500);
});

test("the menu's settings default sensibly, survive bad storage, and every entry is a real setting", () => {
  assert.deepEqual(parseGigaHack(null), GIGAHACK_DEFAULTS);
  assert.deepEqual(parseGigaHack("{not json"), GIGAHACK_DEFAULTS);
  assert.equal(parseGigaHack('{"smartStartPos":false,"startPosSwitcher":"yes","extra":1}').smartStartPos, false);
  assert.equal(parseGigaHack('{"startPosSwitcher":"yes"}').startPosSwitcher, true, "a mistyped value is ignored");
  assert.equal(parseGigaHack('{"speed":2.5}').speed, 2.5);
  assert.equal(parseGigaHack('{"speed":true}').speed, 1);
  const ids = new Set<string>();
  for (const w of GIGAHACK_WINDOWS) for (const e of w.entries) {
    if (e.kind === "button" || e.kind === "note") continue;
    assert.ok(e.id in GIGAHACK_DEFAULTS, e.id);
    assert.ok(!ids.has(e.id), `${e.id} is listed once`);
    ids.add(e.id);
    assert.equal(typeof GIGAHACK_DEFAULTS[e.id], e.kind === "toggle" ? "boolean" : e.kind === "text" || e.kind === "color" ? "string" : "number", e.id);
  }
  assert.equal(ids.size, Object.keys(GIGAHACK_DEFAULTS).length, "every setting has a menu entry");
  assert.deepEqual(parseGigaHackLayout('{"binds":{"noclip":"KeyN","nope":"KeyX"},"pos":{"Level":{"x":5,"y":6}}}'),
    { binds: { noclip: "KeyN" }, pos: { Level: { x: 5, y: 6 } }, closed: {} });
});

test("no cheat is on by default; a speedhack at 1x is not a cheat", () => {
  assert.equal(cheating(GIGAHACK_DEFAULTS), false);
  assert.equal(cheating({ ...GIGAHACK_DEFAULTS, noclip: true }), true);
  assert.equal(cheating({ ...GIGAHACK_DEFAULTS, speedhack: true }), false);
  assert.equal(cheating({ ...GIGAHACK_DEFAULTS, speedhack: true, speed: 0.5 }), true);
  assert.equal(gameSpeed({ ...GIGAHACK_DEFAULTS, speedhack: true, speed: 0.5 }), 0.5);
  assert.equal(gameSpeed({ ...GIGAHACK_DEFAULTS, speed: 2 }), 1, "the slider alone does nothing");
});

test("noclip skips deaths and counts them", async () => {
  // a spike on the floor right in the cube's path
  const level = await parseLevelString("kS38,|;1,8,2,400,3,15;1,1,2,9000,3,-1000;");
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const run = () => { const s = createSim(0, SPEEDS[1], level); for (let i = 0; i < 480 && !s.dead; i++) simStep(s, world, STEP, false); return s; };
  assert.equal(run().dead, true, "the spike kills");
  debugFlags.noclip = true; debugFlags.noclipSteps = 0; debugFlags.noclipDeaths = 0; debugFlags.lastHitStep = -2;
  try {
    const s = run();
    assert.equal(s.dead, false);
    assert.ok(s.player.x > 500, "ran through it");
    assert.equal(debugFlags.noclipDeaths, 1, "one death skipped");
    assert.ok(debugFlags.noclipSteps > 1 && debugFlags.noclipSteps < 60, `inside it for ${debugFlags.noclipSteps} steps`);
  } finally { debugFlags.noclip = false; }
});

test("a recorded run plays back to the same place", async () => {
  // three spikes that need three jumps
  const level = await parseLevelString("kS38,|;1,8,2,500,3,15;1,8,2,900,3,15;1,8,2,1300,3,15;1,1,2,9000,3,-1000;");
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const macro = new Macro();
  const a = createSim(0, SPEEDS[1], level);
  let held = false;
  for (let i = 0; i < 1400 && !a.dead; i++) {
    const want = [440, 840, 1240].some((x) => a.player.x >= x && a.player.x < x + 20);
    if (want && !held) { macro.recordPress(a.steps); simPress(a, world); }
    held = want;
    macro.recordHold(a.steps, held);
    simStep(a, world, STEP, held);
  }
  assert.equal(a.dead, false, "the recorded run clears the spikes");
  assert.equal(macro.events.filter((e) => e.press).length, 3);

  const b = createSim(0, SPEEDS[1], level);
  macro.seek(0);
  let hold = false;
  for (let i = 0; i < 1400 && !b.dead; i++) {
    for (const ev of macro.take(b.steps)) { if (ev.press) simPress(b, world); if (ev.hold !== undefined) hold = ev.hold; }
    simStep(b, world, STEP, hold);
  }
  assert.equal(b.dead, false);
  assert.deepEqual([b.player.x, b.player.y], [a.player.x, a.player.y]);

  // recording again from a checkpoint cuts the tail off
  macro.rewind(macro.events[2].step);
  assert.equal(macro.events.length, 2);
});

test("Click Between Frames: an input lands on the step that covers its time", () => {
  // a 60 fps frame from t=0 to 16.67 ms is four steps ending at 4.17, 8.33, 12.5, 16.67
  const q = new StepInputQueue();
  q.push(5, true);     // inside step 2
  q.push(6, false);    // released inside step 2 as well
  q.push(13, true);    // inside step 4
  const ends = [1, 2, 3, 4].map((i) => i * (1000 / 240));
  assert.deepEqual(q.take(ends[0]), [], "nothing was pressed during step 1");
  assert.deepEqual(q.take(ends[1]), [true], "the press lands on step 2; its release waits");
  assert.deepEqual(q.take(ends[2]), [false], "the release is seen by step 3");
  assert.deepEqual(q.take(ends[3]), [true]);
  assert.equal(q.length, 0);
  // an input stamped after the frame's last step stays for the next frame
  q.push(20, true);
  assert.deepEqual(q.take(ends[3]), []);
  assert.deepEqual(q.take(20.9), [true]);
});

test("Smart StartPos anchors the flying band on the start position, not on the old portal", async () => {
  // the ship portal is on the ground (y 45); the start position is far above it (y 765)
  const high = "1,13,2,300,3,45;1,31,2,1500,3,765,kA2,0,kA4,0;";
  const { s } = await start(high, true);
  assert.equal(s.player.mode, "ship");
  // a portal at y 765 would put the band's centre on the 30-unit grid near it,
  // never down at the ground portal's 150
  assert.ok(Math.abs(s.player.cameraYCenter - 765) <= 30, `centre ${s.player.cameraYCenter}`);
  // and the same start position with the mode stored in its own settings agrees
  const own = await start("1,31,2,1500,3,765,kA2,1,kA4,0;", false);
  assert.equal(own.s.player.cameraYCenter, s.player.cameraYCenter);
});

test("Smart StartPos preserves a wave corridor when the marker sits below its centre", async () => {
  const { s, world, sp } = await start("1,660,2,300,3,195;1,31,2,1500,3,165,kA2,4;", true);
  assert.equal(s.player.cameraYCenter, 180);
  assert.equal(s.player.y, 165);
  resetSim(s, 0, SPEEDS[1], smartStart(sp));
  applySmartStart(s, world, sp);
  assert.equal(s.player.cameraYCenter, 180);
});

test("an explicit camera reset anchors the wave at its start marker", async () => {
  const { s } = await start("1,660,2,300,3,195;1,31,2,1500,3,165,kA2,4,kA35,1;", true);
  assert.equal(s.player.cameraYCenter, 150);
});
