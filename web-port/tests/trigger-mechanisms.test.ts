// Task 6 — the trigger mechanisms Task 4 deferred: the collectible that feeds
// an item, the move trigger's "target pos" mode, and the collision-block pair
// key. Each test pins a rule decoded from the 2.2081 binary (FIDELITY.md §6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import {
  buildTriggers, createRuntime, updateTriggers, groupState, itemCount,
  pairA, pairB, pairKey,
} from "../src/gd/triggers.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simPress, simStep } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";

test("a collision-block pair key survives ids past 10000", () => {
  // the old `lo * 10000 + hi` packing gave (1, 20001) and (2, 10001) the same
  // key, so one of the two pairs could never fire
  assert.equal(pairKey(3, 7), pairKey(7, 3));
  assert.equal(pairA(pairKey(3, 7)), 3);
  assert.equal(pairB(pairKey(3, 7)), 7);
  assert.notEqual(pairKey(1, 20001), pairKey(2, 10001));
  for (const [a, b] of [[1, 2], [9999, 10000], [1, 999999], [123456, 654321]]) {
    const k = pairKey(a, b);
    assert.ok(Number.isSafeInteger(k));
    assert.equal(pairA(k), Math.min(a, b));
    assert.equal(pairB(k), Math.max(a, b));
  }
});

test("the collectible is an interactive, not decoration", async () => {
  const lvl = await parseLevelString("kS38,|;1,1614,2,300,3,100,80,1;");
  const world = new CollisionWorld(lvl, () => ({ w: 30, h: 30 }));
  const hits = world.interactives.filter((i) => i.kind === "collect");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, 1614);
});

test("a move trigger in target mode puts key 395's centre on key 71's", async () => {
  // getGroupCenter (m1 0x33fa4): a one-object group is that object's position
  const lvl = await parseLevelString(
    "kS38,|;1,901,2,300,3,100,51,10,71,12,395,11,100,1,101,2;"
    + "1,1,2,900,3,274,57,10.11;1,1,2,900,3,152,57,12;");
  const list = buildTriggers(lvl);
  const rt = createRuntime(lvl);
  updateTriggers(rt, list, 400, 0.1);
  const g = groupState(rt, 10);
  // key 101 = 2 keeps y only
  assert.equal(g.dx, 0);
  assert.equal(g.dy, 152 - 274);
});

test("target mode reads the live position, so an earlier move is taken off", async () => {
  const lvl = await parseLevelString(
    "kS38,|;1,901,2,200,3,100,51,10,28,0,29,-100;"
    + "1,901,2,300,3,100,51,10,71,12,395,11,100,1,101,2;"
    + "1,1,2,900,3,274,57,10.11;1,1,2,900,3,152,57,12;");
  const list = buildTriggers(lvl);
  const rt = createRuntime(lvl);
  updateTriggers(rt, list, 400, 0.1);
  // the first move took the group (and its centre marker) down 100, so the
  // target move only has to close the remaining 22
  assert.equal(Math.round(groupState(rt, 10).dy), -122);
});

test("key 101 = 1 keeps x only", async () => {
  const lvl = await parseLevelString(
    "kS38,|;1,901,2,300,3,100,51,10,71,12,395,11,100,1,101,1;"
    + "1,1,2,900,3,274,57,10.11;1,1,2,600,3,152,57,12;");
  const list = buildTriggers(lvl);
  const rt = createRuntime(lvl);
  updateTriggers(rt, list, 400, 0.1);
  const g = groupState(rt, 10);
  assert.equal(g.dx, 600 - 900);
  assert.equal(g.dy, 0);
});

test("a target group of several objects with no parent is no object: the move is zero", async () => {
  // `triggerMoveCommand` win 0x21ec7f-0x21ed32 through the lookup at 0x224520:
  // a group stands for its parent or its only member, never a centre of several
  const lvl = await parseLevelString(
    "kS38,|;1,901,2,300,3,100,51,10,71,12,395,11,100,1,101,1;"
    + "1,1,2,900,3,100,57,10.11;"
    + "1,1,2,0,3,100,57,12;1,1,2,0,3,100,57,12;1,1,2,300,3,100,57,12;");
  const list = buildTriggers(lvl);
  const rt = createRuntime(lvl);
  updateTriggers(rt, list, 400, 0.1);
  assert.equal(groupState(rt, 10).dx, 0);
});

test("a collectible counts one, toggles its group or scores points — each only by its own flag", async () => {
  // `EffectGameObject::triggerObject` win 0x4a5f77-0x4a6135 (object type 30);
  // flags from `customObjectSetup` 0x4a8df3-0x4a8f51: 381 pickup item, 382
  // toggle trigger, 383 points, 78 subtract, legacy 79 (1 pickup, 2 toggle).
  const lvl = await parseLevelString(
    "kS38,|;" +
    "1,1614,2,120,3,15,80,1,381,1;" +            // item 1 + 1
    "1,1614,2,180,3,15,80,1,381,1,77,4;" +       // + 1 again: key 77 is not read
    "1,1614,2,240,3,15,80,2,381,1,78,1,77,3;" +  // item 2 - 1
    "1,1614,2,300,3,15,80,3;" +                  // no flag: item 3 untouched
    "1,1614,2,360,3,15,80,4,79,1;" +             // legacy pickup mode
    "1,1614,2,420,3,15,51,7,382,1;" +            // toggle group 7 off (no key 56)
    "1,1614,2,480,3,15,51,8,382,1,56,1;" +       // toggle group 8 on, which also spawns it
    "1,1614,2,540,3,15,383,25;" +                // 25 points
    "1,1049,2,0,3,300,57,8,62,1,51,9;");         // spawned with group 8: turns group 9 off
  const world = new CollisionWorld(lvl, () => ({ w: 30, h: 30 }));
  const s = createSim(0, SPEEDS[1], lvl);
  const rt = s.triggers!.rt;
  groupState(rt, 8).enabled = false;
  for (let i = 0; i < 240 * 4 && s.player.x < 600; i++) simStep(s, world, 1 / 240, false);
  assert.equal(itemCount(rt, 1), 2, "two pickups, one each");
  assert.equal(itemCount(rt, 2), -1, "key 78 takes one away");
  assert.equal(itemCount(rt, 3), 0, "without key 381 the item is not counted");
  assert.equal(itemCount(rt, 4), 1, "legacy key 79 = 1 counts");
  assert.equal(groupState(rt, 7).enabled, false, "toggle mode, no key 56: group off");
  assert.equal(groupState(rt, 8).enabled, true, "toggle mode with key 56: group on");
  assert.equal(groupState(rt, 9).enabled, false, "and the activated group was spawned");
  assert.equal(rt.points, 25, "key 383 adds points");
  assert.equal(s.destroyed.size, 8, "all eight stop being drawn");
});

test("the sim reports every orb it fires, multi-activate ones included", async () => {
  // A13: the scene used to diff `usedOrbs`, which a key-99 orb never enters
  const lvl = await parseLevelString("kS38,|;1,36,2,150,3,15;1,36,2,400,3,15,99,1;");
  const world = new CollisionWorld(lvl, () => ({ w: 30, h: 30 }));
  const s = createSim(0, SPEEDS[1], lvl);
  const fired: number[] = [];
  for (let i = 0; i < 240 * 3 && s.player.x < 480; i++) {
    simPress(s);
    simStep(s, world, 1 / 240, true);
    for (const e of s.effects) fired.push(Math.round(e.x));
    if (s.dead) break;
  }
  assert.ok(fired.includes(150), `plain orb: ${fired}`);
  assert.ok(fired.includes(400), `key-99 orb: ${fired}`);
});

test("collision pair keys stay exact and distinct for large block ids", () => {
  // `(lo << 16) | hi` would alias at 65536 and go negative from lo = 32768
  const ids = [0, 1, 9999, 10000, 10001, 32767, 32768, 65535, 65536, 999_999, 2 ** 21 - 1];
  const seen = new Map<number, string>();
  for (const a of ids) for (const b of ids) {
    const k = pairKey(a, b);
    assert.ok(k >= 0 && Number.isSafeInteger(k), `key for ${a},${b}`);
    assert.equal(pairA(k), Math.min(a, b));
    assert.equal(pairB(k), Math.max(a, b));
    const pair = `${Math.min(a, b)},${Math.max(a, b)}`;
    assert.equal(seen.get(k) ?? pair, pair, `key ${k} shared by ${seen.get(k)} and ${pair}`);
    seen.set(k, pair);
  }
});

test("Time Warp (1935) scales the clock; a delayed spawn's move has a first step like any other", async () => {
  const { buildTriggers, createRuntime, updateTriggers, groupState } = await import("../src/gd/triggers.ts");
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0,
    lineColorChannel: 0, rawHeader: "",
    objects: [
      { id: 1935, x: 10, y: 0, props: new Map<number, string>([[120, "0.2"]]) },
      // spawn group 7 after 0.1 s; group 7's move lifts group 5 by 30 over 1 s
      { id: 1268, x: 20, y: 0, props: new Map<number, string>([[51, "7"], [63, "0.1"]]) },
      { id: 901, x: 0, y: 0, props: new Map<number, string>([[57, "7"], [62, "1"], [51, "5"], [29, "30"], [10, "1"]]) },
    ],
  } as unknown as Level;
  const list = buildTriggers(level);
  const rt = createRuntime(level);
  updateTriggers(rt, list, 30, 0);
  assert.equal(rt.timeWarp, 0.2, "Dash x=4535: the clock runs at 0.2");
  updateTriggers(rt, list, 30, 0.1);  // the spawn comes due...
  // every command is made with its first-step flag set and that step adds no
  // time (win 0x257845, 0x25792e-0x25793e), a spawned one included
  assert.equal(groupState(rt, 5).dy, 0, "...and its move's first step moves nothing");
  updateTriggers(rt, list, 30, 0.1);
  assert.ok(groupState(rt, 5).dy > 0, "the next one does");
});

test("a Time Warp above 1 keeps the 1/240 step and asks for more steps; below 1 shortens the step (win 0x2377db)", async () => {
  const { parseLevelString } = await import("../src/gd/level.ts");
  const { CollisionWorld } = await import("../src/game/collision.ts");
  const { createSim, simStep, STEP, timeWarpSteps } = await import("../src/game/sim.ts");
  const { SPEEDS } = await import("../src/gd/physics.ts");
  const { movableGroups } = await import("../src/gd/triggers.ts");
  const travel = async (warp: string | null) => {
    const level = await parseLevelString(`kS38,|;${warp ? `1,1935,2,0,3,15,120,${warp};` : ""}1,1,2,9000,3,-1000;`);
    const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
    const s = createSim(0, SPEEDS[1], level);
    for (let i = 0; i < 10; i++) simStep(s, world, STEP, false);
    const x0 = s.player.x;
    for (let i = 0; i < 100; i++) simStep(s, world, STEP, false);
    return { dx: s.player.x - x0, steps: timeWarpSteps(s) };
  };
  const plain = await travel(null), fast = await travel("2"), slow = await travel("0.5");
  assert.ok(Math.abs(fast.dx - plain.dx) < 1e-3, `a step covers the same ground: ${fast.dx} vs ${plain.dx}`);
  assert.equal(fast.steps, 2);
  assert.ok(Math.abs(slow.dx - plain.dx / 2) < 0.05, `half the ground: ${slow.dx}`);
  assert.equal(slow.steps, 1);
});
