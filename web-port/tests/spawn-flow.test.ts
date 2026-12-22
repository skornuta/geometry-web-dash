// Spawn flow, from GD 2.2081 (win):
// - `GJBaseGameLayer::spawnObject` 0x21b030: a spawn-triggered trigger whose group is off
//   is skipped (0x21b05d); one without multi-trigger (key 87) that `hasBeenActivated`
//   (0x1a4b50, set by `triggerActivated` 0x4a8790) is skipped too (0x21b06a-0x21b081).
// - `GJBaseGameLayer::spawnGroup` 0x21ab80: nothing for a group toggled off (0x21abe5);
//   nothing for a (group, trigger, remap) key already spawned this step (0x21ac0a-0x21ac75).
// - `SpawnTriggerGameObject::triggerObject` 0x4b91f0: with no delay left the group is
//   spawned on the spot (0x4b92be), so a chain of instant spawns lands in one step.
// - `GJEffectManager::updateSpawnTriggers` 0x261da0: the queue runs oldest first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, groupState, itemCount, updateTriggers } from "../src/gd/triggers.ts";

const DT = 1 / 240;
/** the test level: `body` after an empty header; the player walks x 0 -> `to` one step at a time */
function play(body: string, steps: number, each?: (rt: ReturnType<typeof createRuntime>, step: number) => void, header = "kS38,|") {
  const level = parseLevelString(header + ";" + body);
  const list = buildTriggers(level);
  const rt = createRuntime(level);
  for (let i = 0; i < steps; i++) { updateTriggers(rt, list, 1000, DT, 0); each?.(rt, i); }
  return rt;
}
/** a Pickup trigger (1817) adding 1 to item `item`, spawn-triggered in `group` */
const count = (group: number, item: number, extra = "") => `1,1817,2,0,3,0,57,${group},62,1,80,${item},77,1${extra};`;

test("a spawn-triggered trigger without multi-trigger fires once however often its group is spawned", () => {
  // three spawn triggers at x 10, 20, 30 spawn group 5, all passed on one step;
  // with the level's 2.2 changes (kA40) each trigger's spawn has its own key
  const body = "1,1268,2,10,3,0,51,5;1,1268,2,20,3,0,51,5;1,1268,2,30,3,0,51,5;" + count(5, 1) + count(5, 2, ",87,1");
  const rt = play(body, 3, undefined, "kA40,1,kS38,|");
  assert.equal(itemCount(rt, 1), 1, "no key 87: once");
  assert.equal(itemCount(rt, 2), 3, "key 87: every spawn");
  // without them the key is the group alone: one spawn of group 5 a step
  assert.equal(itemCount(play(body, 3), 2), 1, "no kA40: the second and third spawn of the step are dropped");
});

test("a group that is toggled off is not spawned, and a trigger in an off group is skipped", () => {
  // toggle group 5 off at x 5, spawn it at x 10: nothing. Group 6's counter also sits in the off group 5.
  const rt = play(
    "1,1049,2,5,3,0,51,5;1,1268,2,10,3,0,51,5;1,1268,2,20,3,0,51,6;" +
    count(5, 1, ",87,1") + "1,1817,2,0,3,0,57,6.5,62,1,80,2,77,1,87,1;" + count(6, 3, ",87,1"), 3);
  assert.equal(itemCount(rt, 1), 0, "group 5 is off: spawnGroup returns");
  assert.equal(itemCount(rt, 2), 0, "a member of 6 that is also in the off group 5 is skipped");
  assert.equal(itemCount(rt, 3), 1, "the other member of 6 fires");
});

test("a chain of instant spawns all lands on the step that starts it", () => {
  // x 10 spawns 1 -> spawns 2 -> spawns 3 -> counts
  const seen: number[] = [];
  play(
    "1,1268,2,10,3,0,51,1;1,1268,2,0,3,0,57,1,62,1,51,2;1,1268,2,0,3,0,57,2,62,1,51,3;" + count(3, 1),
    3, (rt) => seen.push(itemCount(rt, 1)));
  assert.deepEqual(seen, [1, 1, 1]);
});

test("an instant spawn loop runs once a step", () => {
  // group 1 holds a multi spawn of itself and a multi counter: the loop guard lets it through once per step
  const seen: number[] = [];
  play(
    "1,1268,2,10,3,0,51,1;1,1268,2,0,3,0,57,1,62,1,87,1,51,1;" + count(1, 1, ",87,1"),
    4, (rt) => seen.push(itemCount(rt, 1)));
  assert.deepEqual(seen, [1, 1, 1, 1], "the group's own re-spawn is dropped inside the step, and nothing queues it for the next");
});

test("delayed spawns come due oldest first", () => {
  // two delayed spawns due on the same step: the first queued (toggle 9 on) runs before the second (toggle 9 off)
  const rt = play(
    "1,1268,2,10,3,0,51,1,63,0.01;1,1268,2,11,3,0,51,2,63,0.01;" +
    "1,1049,2,0,3,0,57,1,62,1,51,9,56,1;1,1049,2,0,3,0,57,2,62,1,51,9;", 8);
  assert.equal(groupState(rt, 9).enabled, false, "the later-queued toggle off has the last word");
});

test("a chained delay counts from when the spawn before it was due, not from the step it ran on", () => {
  // 0.005 s then 0.005 s: due 0.010 s after the step that passed the first. The
  // queue's clock starts at 0 and gains a dt on that same step's update
  // (0x261cee-0x261d13, 0x261e29), so the first is due on step 1, 0.00333 s over.
  // Counted from the step the first ran on it would land a step later.
  const seen: number[] = [];
  play(
    "1,1268,2,10,3,0,51,1,63,0.005;1,1268,2,0,3,0,57,1,62,1,51,2,63,0.005;" + count(2, 1),
    6, (rt) => seen.push(itemCount(rt, 1)));
  // the first step whose clock reaches 0.010 is the third (0.0125)
  assert.equal(seen.indexOf(1), 2, `steps: ${seen}`);
});

test("a delayed spawn loop that passes through another trigger keeps running", () => {
  // The overshoot a late spawn hands on reaches a spawn trigger only when the
  // spawn hits it directly (`spawnObject` 0x21b0e5 stores it for id 1268 alone);
  // an Instant Collision trigger spawns with none (`xorps xmm3` at 0x4a7d24).
  // group 1: instant collision -> group 2, and a counter. group 2: spawn group 1 after 0.0001 s.
  const seen: number[] = [];
  play(
    "1,1268,2,10,3,0,51,1,63,0.0001;" +
    "1,3609,2,0,3,0,57,1,62,1,87,1,80,1,95,2,51,2,71,2;" + count(1, 1, ",87,1") +
    "1,1268,2,0,3,0,57,2,62,1,87,1,51,1,63,0.0001;",
    6, (rt) => seen.push(itemCount(rt, 1)), "kA40,1,kS38,|");
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6], "once a step, every step");
});

test("a spawn that runs at once hands on what is left of the overshoot, not all of it", () => {
  // 0.005 s, then 0.002 s (already past when the first comes due), then 0.003 s:
  // due 0.010 s after the first step. `triggerObject` 0x4b92b2-0x4b92d7 passes
  // overshoot − delay on. Handing the whole overshoot on would land it a step early.
  const seen: number[] = [];
  play(
    "1,1268,2,10,3,0,51,1,63,0.005;1,1268,2,0,3,0,57,1,62,1,51,2,63,0.002;" +
    "1,1268,2,0,3,0,57,2,62,1,51,3,63,0.003;" + count(3, 1),
    6, (rt) => seen.push(itemCount(rt, 1)));
  assert.equal(seen.indexOf(1), 2, `steps: ${seen}`);
});

test("a delayed spawn from a passed trigger is due delay / dt updates on, counting the one that passed it", () => {
  // `updateSpawnTriggers` (win 0x261da0) runs at the head of the tick after the
  // one whose `checkSpawnObjects` queued the spawn with elapsed 0, and both
  // sides are float32: 12 steps of float(1/240) are already past float(0.05)
  const seen: number[] = [];
  play("1,1268,2,10,3,0,51,1,63,0.05;" + count(1, 1), 14, (rt) => seen.push(itemCount(rt, 1)));
  assert.equal(seen.indexOf(1), 11, `steps: ${seen}`);
});

test("a spawn's clock is its own, whatever the level's clock reads when it starts", () => {
  // 0.025 s is 6 steps from any start; compared as absolute doubles it was 7 from most
  for (const lead of [1, 2, 3, 5, 8]) {
    const level = parseLevelString("kS38,|;1,1268,2,10,3,0,51,1,63,0.025;" + count(1, 1));
    const list = buildTriggers(level), rt = createRuntime(level);
    for (let i = 0; i < lead; i++) updateTriggers(rt, list, 0, DT, 0);
    let n = 0;
    while (itemCount(rt, 1) === 0 && n < 20) { updateTriggers(rt, list, 1000, DT, 0); n++; }
    assert.equal(n, 6, `after ${lead} steps`);
  }
});
