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

// The pivot is read where its object is on each step (0x22b940-0x22c04b), not
// where it was placed.
import { orbitGroups } from "../src/gd/triggers.ts";
const at = (rt: Parameters<typeof orbitGroups>[0], x: number, y: number, groups = [5]) => {
  const o = orbitGroups(rt, groups, x, y);
  return [o.x + o.dx, o.y + o.dy];
};

test("a pivot carried away by a Move trigger takes the orbit with it", async () => {
  // the pivot (group 9) is moved 100 right first (28 is in tenths of a block… units of 1), then group 5 turns 90 about it
  const { rt } = await play("1,901,2,5,3,0,51,9,28,100,29,0;1,1346,2,10,3,0,51,5,71,9,68,90;1,8,2,300,3,15,57,5;1,1,2,400,3,15,57,9;");
  const [x, y] = at(rt, 300, 15);
  near(x, 500); near(y, 215);
});

test("a group moved off a pivot that stayed behind swings its offset round", async () => {
  const { rt } = await play("1,901,2,5,3,0,51,5,28,100,29,0;1,1346,2,10,3,0,51,5,71,9,68,90;1,8,2,300,3,15,57,5;1,1,2,500,3,15,57,9;");
  const [x, y] = at(rt, 300, 15);
  near(x, 500); near(y, 115);
});

test("a pivot inside the moved group keeps its place in it", async () => {
  const { rt } = await play("1,901,2,5,3,0,51,5,28,100,29,0;1,1346,2,10,3,0,51,5,71,9,68,90;1,8,2,300,3,15,57,5;1,1,2,400,3,15,57,5.9;");
  const [x, y] = at(rt, 300, 15);
  near(x, 500); near(y, 115);
  const [px, py] = at(rt, 400, 15, [5, 9]);
  near(px, 500); near(py, 15);
});

test("a pivot moving while the group turns: each step swings about where the pivot is then", async () => {
  // both run for the same second in ten steps: the pivot goes 10 right a step, the group 9 degrees
  const { rt } = await play("1,901,2,5,3,0,51,9,28,100,29,0,10,1;1,1346,2,5,3,0,51,5,71,9,68,90,10,1;1,8,2,400,3,115,57,5;1,1,2,400,3,15,57,9;");
  let px = 400, x = 400, y = 115;
  const a = -9 * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  for (let i = 0; i < 10; i++) {
    // rotations run before moves within a step (`processMoveActionsStep`, win 0x22b70e, 0x22b723)
    const vx = x - px, vy = y - 15;
    x = px + vx * ca - vy * sa; y = 15 + vx * sa + vy * ca;
    px += 10;
  }
  const [gx, gy] = at(rt, 400, 115);
  near(gx, x); near(gy, y);
});

test("a pivot and its objects carried together by a shared group: the shared move is no pivot movement", async () => {
  // group 7 carries both 100 right; group 5 then turns 90 about group 9's object
  const { rt, s } = await play("1,901,2,5,3,0,51,7,28,100,29,0;1,1346,2,10,3,0,51,5,71,9,68,90;1,8,2,300,3,15,57,5.7;1,8,2,330,3,15,57,5.7;1,1,2,400,3,15,57,7.9;");
  assert.equal(s.dx, 0); assert.equal(s.dy, 0);
  const [x, y] = at(rt, 300, 15, [5, 7]);
  near(x, 500); near(y, 115);
});
