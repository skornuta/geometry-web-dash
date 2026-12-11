// The Options trigger (2899): `processOptionsTrigger` (win 0x223d50) applies each
// setting whose value is non-zero, 1 meaning on and anything else off.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, updateTriggers } from "../src/gd/triggers.ts";

function run(props: Record<number, string>, dual = false) {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [{ id: 2899, x: 100, y: 0, props: new Map(Object.entries(props).map(([k, v]) => [Number(k), v])) }],
  } as unknown as Level;
  const rt = createRuntime(level);
  rt.dualActive = dual;
  updateTriggers(rt, buildTriggers(level), 200, 0, 0);
  return rt;
}

test("1 turns a setting on, 2 turns it off, 0 leaves it", () => {
  const rt = run({ 161: "1", 195: "1", 532: "1", 576: "1", 159: "1", 162: "0" });
  assert.equal(rt.options.hideGround, true);
  assert.equal(rt.options.hideMG, true);
  assert.equal(rt.options.hideAttempts, true);
  assert.equal(rt.options.noDeathSFX, true);
  assert.equal(rt.options.streakAdditive, true);
  assert.equal(rt.options.hideP1, false);
  assert.equal(run({ 161: "2" }).options.hideGround, false);
});

test("the respawn time is clamped to 1..10 seconds, and off restores the default", () => {
  assert.equal(run({ 573: "1", 574: "0.2" }).options.respawnTime, 1);
  assert.equal(run({ 573: "1", 574: "30" }).options.respawnTime, 10);
  assert.equal(run({ 573: "1", 574: "2.5" }).options.respawnTime, 2.5);
  assert.equal(run({ 573: "2", 574: "2.5" }).options.respawnTime, 0);
});

test("hiding player 2 only takes while there is a second player", () => {
  assert.equal(run({ 163: "1" }).options.hideP2, false);
  assert.equal(run({ 163: "1" }, true).options.hideP2, true);
});

test("the control switches still work", () => {
  const rt = run({ 165: "1", 199: "2" });
  assert.deepEqual(rt.controlsOff, [true, false]);
});
