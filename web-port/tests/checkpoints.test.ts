// Tests for practice-mode checkpoints (src/gd/checkpoints.ts) and the in-place
// snapshot restore they depend on (`restoreSim` in src/game/sim.ts).
//
// The rule that matters most here is that a checkpoint stores the **whole
// world**, not a position: restoring only x/y would resume into a level whose
// breakables were already smashed and whose coins were already taken, which
// plays differently from the first run through the section.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CheckpointStack } from "../src/gd/checkpoints.ts";
import { createSim, resetSim, restoreSim, cloneSim } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import type { Gamemode } from "../src/gd/gamemodes.ts";

function simAt(x: number, y: number, mode: Gamemode = "cube", onGround = true) {
  const s = createSim(x, SPEEDS[1]);
  s.player.x = x;
  s.player.y = y;
  s.player.mode = mode;
  s.player.onGround = onGround;
  return s;
}

test("a checkpoint restores the whole world, not just the position", () => {
  const s = simAt(1000, 45);
  s.destroyed.add(7);
  s.collected.add(3);
  s.usedPortals.add(11);
  s.run.coins = 1;

  const cps = new CheckpointStack();
  cps.place(s, 0);

  // play on: move, smash another block, take another coin
  s.player.x = 2000;
  s.player.y = 300;
  s.destroyed.add(8);
  s.collected.add(4);
  s.run.coins = 2;
  s.dead = true;

  const cp = cps.restore(s);
  assert.ok(cp);
  assert.equal(s.player.x, 1000);
  assert.equal(s.player.y, 45);
  assert.equal(s.dead, false);
  assert.deepEqual([...s.destroyed], [7], "the later-smashed block is back");
  assert.deepEqual([...s.collected], [3], "the later coin is uncollected again");
  assert.deepEqual([...s.usedPortals], [11]);
  assert.equal(s.run.coins, 1);
});

test("restoring keeps object identity, so the scene's references stay live", () => {
  const s = simAt(500, 15);
  const player = s.player, run = s.run;
  const cps = new CheckpointStack();
  cps.place(s, 0);
  s.player.x = 900;
  cps.restore(s);
  assert.equal(s.player, player, "player object is mutated, not replaced");
  assert.equal(s.run, run, "run object is mutated, not replaced");
  assert.equal(player.x, 500);
});

test("a checkpoint survives being used, so repeated deaths return to it", () => {
  const s = simAt(1000, 45);
  const cps = new CheckpointStack();
  cps.place(s, 0);

  for (let i = 0; i < 3; i++) {
    s.player.x = 1500 + i;
    s.dead = true;
    assert.ok(cps.restore(s), `death ${i + 1} still finds the checkpoint`);
    assert.equal(s.player.x, 1000);
  }
  assert.equal(cps.length, 1);
});

test("restore reports nothing when no checkpoint has been placed", () => {
  const s = simAt(0, 15);
  const cps = new CheckpointStack();
  assert.equal(cps.restore(s), undefined);
});

test("x removes the most recent checkpoint only", () => {
  const s = simAt(100, 15);
  const cps = new CheckpointStack();
  cps.place(s, 0, true);
  s.player.x = 800;
  cps.place(s, 0, true);
  assert.equal(cps.length, 2);
  assert.equal(cps.last?.x, 800);

  assert.equal(cps.remove(), true);
  assert.equal(cps.length, 1);
  assert.equal(cps.last?.x, 100, "the earlier checkpoint is now live again");

  assert.equal(cps.remove(), true);
  assert.equal(cps.remove(), false, "removing from an empty stack is a no-op");
});

// Auto-checkpoints, from GD 2.2081 (win): `PlayerObject::tryPlaceCheckpoint` 0x3a32d0,
// called from the layer's step at 0x238ae1-0x238b5a. The gap is 500 on a counter
// that goes up 2 a step (0x239d23, 0x3a3476): 250 steps, 50 with Quick
// Checkpoints (0x3a347b).
const steps = (cps: CheckpointStack, s: ReturnType<typeof simAt>, n: number) => { for (let i = 0; i < n; i++) cps.step(s, 0); };

// a jump leaves the ground rising (`[0x7e3]`, win 0x38be17); a landing stops it
const jump = (s: ReturnType<typeof simAt>) => { s.player.onGround = false; s.player.yVel = s.player.gravityFlipped ? -600 : 600; };
const land = (s: ReturnType<typeof simAt>) => { s.player.onGround = true; s.player.yVel = 0; };

test("a ground mode gets an automatic checkpoint on a landing, then not again for 250 steps", () => {
  const cps = new CheckpointStack();
  const s = simAt(0, 15, "cube", true);
  steps(cps, s, 5);            // standing at the start is not a landing
  assert.equal(cps.length, 0);

  jump(s); steps(cps, s, 30);
  assert.equal(cps.length, 0, "nothing is placed while airborne");
  s.player.x = 600; land(s); steps(cps, s, 1);
  assert.equal(cps.length, 1, "the first landing places one, right there");
  assert.equal(cps.last?.x, 600);

  // a landing 250 steps later is inside the gap
  jump(s); steps(cps, s, 249);
  s.player.x = 900; land(s); steps(cps, s, 1);
  assert.equal(cps.length, 1, "250 steps after the last one: skipped");

  // one more step after it is not
  jump(s); steps(cps, s, 1);
  s.player.x = 1300; land(s); steps(cps, s, 1);
  assert.equal(cps.length, 2, "252 steps after the last one: placed");
});

test("Quick Checkpoints shortens the gap to 50 steps", () => {
  const cps = new CheckpointStack();
  cps.quick = true;
  const s = simAt(0, 15, "cube", true);
  steps(cps, s, 2);
  jump(s); steps(cps, s, 5); land(s); steps(cps, s, 1);
  jump(s); steps(cps, s, 49); land(s); steps(cps, s, 1);
  assert.equal(cps.length, 1, "50 steps after the last one: skipped");
  jump(s); steps(cps, s, 1); s.player.x = 500; land(s); steps(cps, s, 1);
  assert.equal(cps.length, 2);
});

test("only a landing that ends a launch places one: walking off a ledge does not", () => {
  // `hitGround` 0x39c5d2-0x39c62b raises `[0x979]` only when `[0x7e3]` is up;
  // a jump (0x38be17), a flip (0x39a3aa) and a pad (0x39f883) raise that
  const cps = new CheckpointStack();
  const s = simAt(0, 15, "cube", true);
  steps(cps, s, 2);
  s.player.onGround = false; s.player.yVel = 0; steps(cps, s, 1);
  s.player.yVel = -300; steps(cps, s, 20);
  land(s); steps(cps, s, 1);
  assert.equal(cps.length, 0, "fell off an edge and landed: nothing");

  // a pad in mid-fall
  s.player.onGround = false; s.player.yVel = -300; steps(cps, s, 3);
  s.onPad = true; s.player.yVel = 800; steps(cps, s, 1); s.onPad = false;
  steps(cps, s, 20); land(s); steps(cps, s, 1);
  assert.equal(cps.length, 1, "a pad's launch counts");

  // a gravity flip while falling, 251 steps later
  s.player.onGround = false; s.player.yVel = -100; steps(cps, s, 240);
  s.player.gravityFlipped = true; steps(cps, s, 10);
  land(s); steps(cps, s, 1);
  assert.equal(cps.length, 2, "so does a gravity flip");

  // changing into and out of a flying mode drops the launch (0x39a583)
  const c = new CheckpointStack();
  const t = simAt(0, 15, "cube", true);
  steps(c, t, 2); jump(t); steps(c, t, 5);
  t.player.mode = "ship"; steps(c, t, 5);
  t.player.mode = "cube"; t.player.yVel = -100; steps(c, t, 5);
  land(t); steps(c, t, 1);
  assert.equal(c.length, 0);
});

test("a flying mode stores the spot it was at 250 steps ago, and only if it survived that long", () => {
  const cps = new CheckpointStack();
  const s = simAt(0, 200, "ship", false);
  steps(cps, s, 20);           // the 20th step captures the state, but holds it back
  assert.equal(cps.length, 0, "nothing is stored yet");
  s.player.x = 2000;
  steps(cps, s, 240);
  assert.equal(cps.length, 0, "250 steps on, exactly the gap, is not yet past it");
  steps(cps, s, 20);
  assert.equal(cps.length, 1, "stored once it is older than the gap");
  assert.equal(cps.last?.x, 0, "at the position captured back then, not where the ship is now");

  // a death throws the held-back one away
  const d = new CheckpointStack();
  const t = simAt(0, 200, "ship", false);
  steps(d, t, 20);
  t.dead = true; steps(d, t, 1); t.dead = false;
  steps(d, t, 240);
  assert.equal(d.length, 0, "the capture from before the death is never stored");
});

test("a checkpoint cannot be placed while dead, but can always be deleted; 50 at most", () => {
  // `markCheckpoint` 0x3b7580 (dead -> nothing), `removeCheckpoint` 0x3b7f00 (no such
  // test), `storeCheckpoint` 0x3b74dd (a 51st drops the oldest)
  const cps = new CheckpointStack();
  const s = simAt(100, 15, "cube", true);
  cps.place(s, 0, true);
  s.dead = true;
  assert.equal(cps.place(s, 0, true), undefined);
  assert.equal(cps.length, 1);
  assert.equal(cps.remove(), true, "deleting works while dead");
  s.dead = false;
  for (let i = 0; i < 55; i++) { s.player.x = i; cps.place(s, 0, true); }
  assert.equal(cps.length, 50);
  assert.equal(cps.list[0].x, 5, "the oldest five were dropped");
});

test("turning auto off stops automatic placement but keeps manual placement", () => {
  const cps = new CheckpointStack();
  cps.auto = false;
  const s = simAt(0, 200, "ship", false);
  s.player.x = 5000;
  cps.step(s, 0);
  assert.equal(cps.length, 0);

  cps.place(s, 0, true);
  assert.equal(cps.length, 1, "z still works with auto-checkpoints off");
  assert.equal(cps.last?.manual, true);
});

test("clear drops every checkpoint and re-arms auto placement", () => {
  const cps = new CheckpointStack();
  const s = simAt(0, 15, "cube", true);
  const hop = () => { cps.step(s, 0); jump(s); cps.step(s, 0); land(s); cps.step(s, 0); };
  hop();
  assert.equal(cps.length, 1);
  cps.clear();
  assert.equal(cps.length, 0);
  hop();
  assert.equal(cps.length, 1, "the gap is measured afresh after a clear");
});

test("restoreSim is the exact inverse of cloneSim for the sets it carries", () => {
  const s = simAt(123, 45);
  s.destroyed.add(1);
  s.usedOrbs.add(2);
  s.touching.add(3);
  s.collected.add(4);
  s.usedPortals.add(5);
  s.onOrb = true;
  s.onPad = true;

  const snap = cloneSim(s);
  s.destroyed.clear();
  s.usedOrbs.clear();
  s.touching.clear();
  s.collected.clear();
  s.usedPortals.clear();
  s.onOrb = false;
  s.onPad = false;

  restoreSim(s, snap);
  assert.deepEqual([...s.destroyed], [1]);
  assert.deepEqual([...s.usedOrbs], [2]);
  assert.deepEqual([...s.touching], [3]);
  assert.deepEqual([...s.collected], [4]);
  assert.deepEqual([...s.usedPortals], [5]);
  assert.equal(s.onOrb, true);
  assert.equal(s.onPad, true);
});

test("a delayed flying checkpoint cannot replace a newer manual checkpoint", () => {
  const cps = new CheckpointStack();
  const s = simAt(0, 200, "ship", false);
  steps(cps, s, 20);
  s.player.x = 100;
  const manual = cps.place(s, 0, true);
  steps(cps, s, 260);
  assert.equal(cps.last, manual);
});

test("disabling auto checkpoints discards a pending capture", () => {
  const cps = new CheckpointStack();
  const s = simAt(0, 200, "wave", false);
  steps(cps, s, 20);
  cps.auto = false;
  steps(cps, s, 260);
  cps.auto = true;
  steps(cps, s, 20);
  assert.equal(cps.length, 0);
});

test("restoring twice keeps slope state independent and clears later forces", async () => {
  const { newNativeSlopeState } = await import("../src/game/nativeSlope.ts");
  const cps = new CheckpointStack();
  const s = simAt(30, 45);
  s.player.ns = newNativeSlopeState();
  s.player.ns.time = 5;
  cps.place(s, 0, true);
  cps.restore(s);
  s.player.ns.time = 100;
  s.player.pendingForce = 1000;
  cps.restore(s);
  assert.equal(s.player.ns.time, 5);
  assert.equal(s.player.pendingForce, undefined);
});

test("a fresh attempt clears old contacts, gravity changes and dual bounds", () => {
  const s = simAt(30, 45);
  const player = s.player;
  Object.assign(player, { gravityMod: 0.2, dualEdge: 150, holdSpent: true, kA32: true });
  s.stick = { index: 3, moving: true };
  s.ceiling = { index: 2, y: 50, py: 40, hw: 15 };
  resetSim(s, 0, SPEEDS[1]);
  assert.equal(s.player, player);
  assert.equal(player.kA32, true);
  assert.equal(player.gravityMod, undefined);
  assert.equal(player.dualEdge, undefined);
  assert.equal(player.holdSpent, undefined);
  assert.equal(s.stick, undefined);
  assert.equal(s.ceiling, undefined);
});

test("restoring a teleport restores its one-step movement and camera flags", () => {
  const s = simAt(200, 100);
  s.teleportedStep = s.camSnap = true;
  const snap = cloneSim(s);
  s.teleportedStep = s.camSnap = false;
  restoreSim(s, snap);
  assert.equal(s.teleportedStep, true);
  assert.equal(s.camSnap, true);
  resetSim(s, 0, SPEEDS[1]);
  assert.ok(!s.teleportedStep && !s.camSnap);
});

test("a checkpoint respawn fires game event 64", async () => {
  // `PlayLayer::resetLevel` win 0x3b979f-0x3b97ac: `gameEventTriggered(64, 0, 0)`
  const { CollisionWorld } = await import("../src/game/collision.ts");
  const { simStep, STEP } = await import("../src/game/sim.ts");
  const { groupState } = await import("../src/gd/triggers.ts");
  const obj = (id: number, x: number, props: Record<number, string>) =>
    ({ id, x, y: 15, props: new Map(Object.entries(props).map(([k, v]) => [Number(k), v])) });
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [
      obj(3604, 30, { 51: "5", 430: "64" }),
      obj(1049, 30, { 57: "5", 62: "1", 87: "1", 51: "98", 56: "0" }),
      obj(1, 9000, { 57: "98" }),
    ],
  } as never;
  const world = new CollisionWorld(level, () => null);
  const s = createSim(0, SPEEDS[1], level);
  for (let i = 0; i < 60; i++) simStep(s, world, STEP, false);
  const cps = new CheckpointStack();
  cps.place(s, 0, true);
  for (let i = 0; i < 60; i++) simStep(s, world, STEP, false);
  assert.equal(groupState(s.triggers!.rt, 98).enabled, true, "nothing has fired it yet");
  s.dead = true;
  assert.ok(cps.restore(s));
  simStep(s, world, STEP, false);
  assert.equal(groupState(s.triggers!.rt, 98).enabled, false, "the listener's group ran");
});
