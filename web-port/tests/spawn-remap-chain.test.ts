// A spawn remap as `GJBaseGameLayer::applyRemap` (win 0x21b1c0) applies it:
// to every id field of the spawned trigger, not only its two groups, and
// carried through the spawn triggers it spawns in turn
// (`SpawnTriggerGameObject::updateRemapKeys`, win 0x4b90f0).
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, updateTriggers, groupState } from "../src/gd/triggers.ts";

const obj = (id: number, x: number, y: number, props: Record<number, string>) =>
  ({ id, x, y, props: new Map(Object.entries(props).map(([k, v]) => [Number(k), v])) });
const levelOf = (objects: unknown[]) =>
  ({ colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "", objects }) as unknown as Level;
const run = (level: Level) => {
  const rt = createRuntime(level), list = buildTriggers(level);
  updateTriggers(rt, list, 100, 0, 0);
  for (let i = 1; i <= 3; i++) updateTriggers(rt, list, 100 + i, 0, 1 / 240);
  return rt;
};

test("a spawn inside a remapped spawn hands the outer remap on, after its own", () => {
  const rt = run(levelOf([
    obj(1268, 50, 0, { 51: "10", 442: "2.7" }),                           // outer: 2 -> 7
    obj(1268, 300, 0, { 57: "10", 62: "1", 87: "1", 51: "11", 442: "1.2" }), // inner: 1 -> 2
    obj(1049, 300, 0, { 57: "11", 62: "1", 87: "1", 51: "1", 56: "0" }),   // toggle off "1"
    obj(1, 900, 0, { 57: "1.2.7" }),
  ]));
  assert.equal(groupState(rt, 7).enabled, false, "1 -> 2 by the inner remap, then 2 -> 7 by the outer");
  assert.equal(groupState(rt, 2).enabled, true);
  assert.equal(groupState(rt, 1).enabled, true);
});

test("Reset Remap (key 581) drops the remap the spawn trigger was spawned under", () => {
  const rt = run(levelOf([
    obj(1268, 50, 0, { 51: "10", 442: "1.7" }),
    obj(1268, 300, 0, { 57: "10", 62: "1", 87: "1", 51: "11", 581: "1" }),
    obj(1049, 300, 0, { 57: "11", 62: "1", 87: "1", 51: "1", 56: "0" }),
    obj(1, 900, 0, { 57: "1.7" }),
  ]));
  assert.equal(groupState(rt, 1).enabled, false);
  assert.equal(groupState(rt, 7).enabled, true);
});

test("a remapped Move to target lands on the remapped groups' objects", () => {
  const rt = run(levelOf([
    obj(1268, 50, 0, { 51: "10", 442: "2.20.3.30" }),
    obj(901, 300, 0, { 57: "10", 62: "1", 87: "1", 51: "2", 71: "3", 100: "1", 10: "0" }),
    obj(1, 1000, 0, { 57: "20" }),
    obj(1, 1500, 90, { 57: "30" }),
  ]));
  assert.equal(groupState(rt, 20).dx, 500);
  assert.equal(groupState(rt, 20).dy, 90);
});
