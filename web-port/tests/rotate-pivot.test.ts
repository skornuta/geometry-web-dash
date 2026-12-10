// Rotate trigger (1346) pivots and facing, from GD 2.2081 (win), the per-step
// rotation loop 0x22b940-0x22c04b:
// - the pivot is one object — the centre group's parent, else its only member
//   (0x22b972-0x22b9c4); several objects with no parent give no pivot;
// - without a pivot the objects do not move, each turns in place (0x22bf73-0x22c037),
//   and a locked rotation (key 70) then does nothing;
// - an object's own rotation is written only when its `[0x36c]` is set (0x22bed8,
//   0x22bfbc): solids, breakables and slopes (types 0, 21, 25) keep their facing
//   unless no-touch or the level has kA41 (0x1a0a13-0x1a0a3f, 0x23ae59-0x23ae7f).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, groupState, updateTriggers, turnsWithGroup } from "../src/gd/triggers.ts";

/** the test level: fire everything up to x 100 and run 1 s in 10 steps */
async function play(body: string, header = "kS38,|") {
  const level = await parseLevelString(`${header};${body}`);
  const list = buildTriggers(level), rt = createRuntime(level);
  for (let i = 0; i < 11; i++) updateTriggers(rt, list, 100, 0.1, 0);
  return { level, rt, s: groupState(rt, 5) };
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

test("no centre group: the group spins in place and does not orbit", async () => {
  const { s } = await play("1,1346,2,10,3,0,51,5,68,90,10,0.5;1,8,2,300,3,15,57,5;");
  near(s.spin, -Math.PI / 2);
  assert.equal(s.rot, 0, "no orbit");
});

test("no centre group and locked rotation: nothing happens", async () => {
  const { s } = await play("1,1346,2,10,3,0,51,5,68,90,10,0.5,70,1;1,8,2,300,3,15,57,5;");
  assert.equal(s.spin, 0);
  assert.equal(s.rot, 0);
});

test("a centre group of several objects with no parent is no pivot", async () => {
  const { s } = await play("1,1346,2,10,3,0,51,5,71,9,68,90;1,8,2,300,3,15,57,5;1,1,2,400,3,15,57,9;1,1,2,600,3,215,57,9;");
  near(s.spin, -Math.PI / 2);
  assert.equal(s.rot, 0);
});

test("a centre group with a parent orbits the parent, not the group's middle", async () => {
  const { s } = await play("1,1346,2,10,3,0,51,5,71,9,68,90;1,8,2,300,3,15,57,5;1,1,2,400,3,15,57,9;1,1,2,600,3,215,57,9,274,9;");
  near(s.rot, -Math.PI / 2);
  assert.deepEqual([s.cx, s.cy], [600, 215]);
  assert.equal(s.spin, 0);
});

test("a centre group of one object orbits that object", async () => {
  const { s } = await play("1,1346,2,10,3,0,51,5,71,9,68,90,10,0.5;1,8,2,300,3,15,57,5;1,1,2,400,3,45,57,9;");
  near(s.rot, -Math.PI / 2);
  assert.deepEqual([s.cx, s.cy], [400, 45]);
});

test("solids, breakables and slopes keep their facing; the rest turn", async () => {
  const level = await parseLevelString("kS38,|;1,1,2,0,3,0;");
  const allowed = await parseLevelString("kA41,1,kS38,|;1,1,2,0,3,0;");
  for (const type of [0, 21, 25]) {
    assert.equal(turnsWithGroup(level, type, false), false, `type ${type}`);
    assert.equal(turnsWithGroup(level, type, true), true, `type ${type}, no-touch`);
    assert.equal(turnsWithGroup(allowed, type, false), true, `type ${type}, kA41`);
  }
  for (const type of [2, 7, 11, 20]) assert.equal(turnsWithGroup(level, type, false), true, `type ${type}`);
});
