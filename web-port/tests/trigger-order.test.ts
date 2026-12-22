// The order position triggers fire in: `orderSpawnObjects` (win 0x245d70,
// comparators 0x324c80..0x324e60) and the walk in `checkSpawnObjects`
// (0x21a8f0), which stops at the first trigger the player has not passed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, updateTriggers, groupState } from "../src/gd/triggers.ts";

const obj = (id: number, x: number, y: number, props: Record<number, string>) =>
  ({ id, x, y, props: new Map(Object.entries(props).map(([k, v]) => [Number(k), v])) });
const levelOf = (objects: unknown[]) =>
  ({ colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "", objects }) as unknown as Level;
/** a toggle that switches `group` off */
const off = (x: number, y: number, group: number, more: Record<number, string> = {}) => obj(1049, x, y, { 51: String(group), ...more });
const on = (rt: ReturnType<typeof createRuntime>, g: number) => groupState(rt, g).enabled;

test("ORD (key 115) sorts before x, then trunc(ORD + x), then file order", () => {
  const list = buildTriggers(levelOf([
    off(300, 0, 1, { 115: "1" }), off(500.9, 0, 2), off(500.2, 0, 3), off(100, 0, 4, { 115: "2" }), off(40, 0, 5),
  ]));
  assert.deepEqual(list.map((t) => t.x), [40, 500.9, 500.2, 300, 100]);
});

test("a trigger sorted later waits for the ones before it to be passed", () => {
  const level = levelOf([off(100, 0, 1, { 115: "1" }), off(500, 0, 2)]);
  const rt = createRuntime(level), list = buildTriggers(level);
  updateTriggers(rt, list, 200, 0);
  assert.equal(on(rt, 1), true, "ORD 1 at x 100 is behind ORD 0 at x 500 in the list");
  updateTriggers(rt, list, 500, 0);
  assert.equal(on(rt, 2), false);
  assert.equal(on(rt, 1), false, "and fires in the same walk once that one is passed");
});

test("one whose group is off is passed over and does not hold the walk up", () => {
  const level = levelOf([off(50, 0, 9), off(100, 0, 1, { 57: "9" }), off(150, 0, 2)]);
  const rt = createRuntime(level), list = buildTriggers(level);
  updateTriggers(rt, list, 200, 0);
  assert.equal(on(rt, 1), true);
  assert.equal(on(rt, 2), false);
});

test("a channel is passed backwards only by the flag of the Rotate Gameplay that switched to it", () => {
  // move left (167 = 3) into channel 1: its triggers fire once x <= theirs,
  // sorted from the right since the trigger object faces left (rotation 180)
  const turn = obj(2900, 1000, 0, { 166: "2", 167: "3", 171: "1", 173: "1", 6: "180" });
  const level = levelOf([turn, off(700, 0, 1, { 170: "1" }), off(900, 0, 2, { 170: "1" }), off(1200, 0, 3, { 170: "1" }), off(1100, 0, 4)]);
  const rt = createRuntime(level), list = buildTriggers(level);
  updateTriggers(rt, list, 1000, 0);
  assert.equal(on(rt, 3), false, "x 1200 is already behind a player heading left");
  assert.equal(on(rt, 2), true);
  updateTriggers(rt, list, 899, 0);
  assert.equal(on(rt, 2), false);
  assert.equal(on(rt, 1), true);
  assert.equal(on(rt, 4), true, "channel 0 waits while channel 1 is the active one");
});

test("a turn with no channel change leaves the test as it was (win 0x2181c6-0x21821f)", () => {
  const level = levelOf([obj(2900, 100, 0, { 166: "2", 167: "3" }), off(90, 0, 1), off(400, 0, 2)]);
  const rt = createRuntime(level), list = buildTriggers(level);
  updateTriggers(rt, list, 100, 0);
  updateTriggers(rt, list, 80, 0);
  assert.equal(on(rt, 2), true, "x 400 is not passed by going left: channel 0's flag is still clear");
});

test("sideways, the triggers are tested on y", () => {
  const level = levelOf([off(5000, 100, 1), off(10, 300, 2)]);
  const rt = createRuntime(level), list = buildTriggers(level);
  rt.playerSideways = true;
  updateTriggers(rt, list, 0, 0, 150);
  assert.equal(on(rt, 2), true, "sorted by x, so the one at x 10 is first and y 300 is not reached");
  assert.equal(on(rt, 1), true);
  updateTriggers(rt, list, 0, 0, 300);
  assert.equal(on(rt, 2), false);
  assert.equal(on(rt, 1), false);
});
