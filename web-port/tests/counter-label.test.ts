// Counter label (1615) text: `updateCounters` win 0x233ec0, `updateTimerLabels`
// 0x235240, `refreshCounterLabels` 0x2355b0.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { counterText, createRuntime } from "../src/gd/triggers.ts";

const rt = createRuntime({ colors: new Map(), objects: [] } as unknown as Level);
const label = (o: Partial<{ item: number; timer: boolean; secondsOnly: boolean; special: number }>) =>
  ({ item: 1, timer: false, secondsOnly: false, special: 0, ...o });
const timer = (t: number) => rt.timers.set(1, { t, active: false, mod: 1, target: 0, stop: false, group: 0, ignoreWarp: false });

test("an item counter prints its count", () => {
  assert.equal(counterText(rt, label({})), "0");
});

test("a timer prints seconds and rounded hundredths, carrying 100", () => {
  timer(3.456); assert.equal(counterText(rt, label({ timer: true })), "3.46");
  timer(2.999); assert.equal(counterText(rt, label({ timer: true })), "3.00");
  timer(-1.5); assert.equal(counterText(rt, label({ timer: true })), "-1.50");
});

test("seconds only drops the hundredths and the sign", () => {
  timer(-7.9); assert.equal(counterText(rt, label({ timer: true, secondsOnly: true })), "7");
});
