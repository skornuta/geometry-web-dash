// Player Control (1932) stop jump (540): `activatePlayerControlTrigger`
// (win 0x2174e0) acts on player 1 for P1 (138) alone, player 2 for P2 (200)
// alone, and both players when both or neither are set.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, updateTriggers } from "../src/gd/triggers.ts";

function cut(props: Record<number, string>) {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [{ id: 1932, x: 100, y: 0, props: new Map(Object.entries({ 540: "1", ...props }).map(([k, v]) => [Number(k), v])) }],
  } as unknown as Level;
  const rt = createRuntime(level);
  updateTriggers(rt, buildTriggers(level), 200, 0, 0);
  return rt.jumpCut;
}

test("neither flag, or both, stops both players' jump", () => {
  assert.deepEqual(cut({}), [true, true]);
  assert.deepEqual(cut({ 138: "1", 200: "1" }), [true, true]);
});

test("P1 alone and P2 alone stop only that player", () => {
  assert.deepEqual(cut({ 138: "1" }), [true, false]);
  assert.deepEqual(cut({ 200: "1" }), [false, true]);
});

test("stop slide (543) follows the same P1/P2 choice", () => {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [{ id: 1932, x: 100, y: 0, props: new Map([[543, "1"], [200, "1"]]) }],
  } as unknown as Level;
  const rt = createRuntime(level);
  updateTriggers(rt, buildTriggers(level), 200, 0, 0);
  assert.deepEqual(rt.slideStop, [false, true]);
  assert.deepEqual(rt.jumpCut, [false, false]);
});

// `playerTouchedTrigger` (win 0x217f50): one touch per (trigger, player);
// Single P Touch (284) shares one between the players.
import { fireTouchTriggers } from "../src/gd/triggers.ts";
function touchTwice(single: boolean) {
  const props = new Map([[11, "1"], [1, "1"], [10, "0"]]);
  if (single) props.set(284, "1");
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [{ id: 899, x: 100, y: 100, props }],
  } as unknown as Level;
  const rt = createRuntime(level);
  const list = buildTriggers(level);
  const box = { x: 100, y: 100, hw: 15, hh: 15 };
  rt.activator = 1; fireTouchTriggers(rt, list, box);
  rt.activator = 2; fireTouchTriggers(rt, list, box);
  return [...rt.touched].sort();
}

test("each player of a dual touches a touch trigger once; single P touch shares it", () => {
  assert.deepEqual(touchTwice(false), [-1, 0]);
  assert.deepEqual(touchTwice(true), [0]);
});
