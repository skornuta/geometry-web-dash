// Alpha trigger (1007), from GD 2.2081 (win):
// - `GJEffectManager::runOpacityActionOnGroup` 0x260a70 replaces the group's opacity
//   action on every call; with no duration it sets the value and marks it finished
//   (0x260b20-0x260b29), so an instant alpha ends a fade in flight.
// - `GJEffectManager::updateEffects` 0x25bf7d-0x25bfcc: value = from + (to - from) x t/dur,
//   no easing.
// - `EffectGameObject::customObjectSetup` 0x4a9d71-0x4a9da2: an absent key 35 is 0.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, groupState, updateTriggers } from "../src/gd/triggers.ts";

/** the test level: alpha triggers on group 5 along x; returns the group's alpha after each 0.1 s step up to `x` */
function play(body: string, xs: number[]): number[] {
  const level = parseLevelString("kS38,|;" + body);
  const list = buildTriggers(level), rt = createRuntime(level);
  return xs.map((x) => { updateTriggers(rt, list, x, 0.1, 0); return groupState(rt, 5).alpha; });
}

test("an instant alpha trigger ends the fade that was running", () => {
  // x 10: fade to 0 over 1 s. x 50: set 0.8 at once. The fade must not keep overwriting it.
  const a = play("1,1007,2,10,3,0,51,5,35,0,10,1;1,1007,2,50,3,0,51,5,35,0.8;", [20, 20, 20, 60, 60, 60, 60]);
  assert.ok(a[2] < 1 && a[2] > 0, `mid-fade before the second trigger: ${a}`);
  assert.deepEqual(a.slice(3), [0.8, 0.8, 0.8, 0.8], `held at 0.8 after it: ${a}`);
});

test("the fade is linear even when the trigger carries an easing", () => {
  // key 30 = 2 (ease in) would lag a linear fade; the opacity action takes no easing
  const a = play("1,1007,2,10,3,0,51,5,35,0,10,1,30,2,85,2;", [20, 20, 20, 20, 20, 20]);
  // the action moves from the step after it fires: 0.1 s in on the second update
  for (let i = 1; i < a.length; i++) assert.ok(Math.abs(a[i] - (1 - 0.1 * i)) < 1e-9, `step ${i}: ${a[i]}`);
});

test("an alpha trigger without key 35 fades to 0", () => {
  assert.deepEqual(play("1,1007,2,10,3,0,51,5;", [20]), [0]);
});
