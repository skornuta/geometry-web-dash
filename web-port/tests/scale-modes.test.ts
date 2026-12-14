// Scale trigger (2067) options, GD 2.2081 (win): Relative Rotation (key 452)
// turns the scale axes with the centre object (`processTransformActions`
// 0x22cb9a-0x22cd4b), Relative Scale (key 577) takes the factor against the
// centre's own scale (`triggerTransformCommand` 0x21f567-0x21f5cf), and Only
// Move (key 133) leaves each object's size alone (0x22d0e4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, groupState, updateTriggers, scalePoint, scaleSize } from "../src/gd/triggers.ts";

async function run(body: string) {
  const level = await parseLevelString(`kS38,|;${body}`);
  const list = buildTriggers(level), rt = createRuntime(level);
  updateTriggers(rt, list, 100, 1 / 240, 45);
  return { rt, s: groupState(rt, 5) };
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

test("without Relative Rotation the axes are the screen's, whatever the centre's rotation", async () => {
  const { s } = await run("1,2067,2,10,3,0,51,5,71,7,150,2,151,1;1,1,2,330,3,15,57,5;1,1,2,300,3,15,57,7,6,90;");
  assert.equal(s.sAng ?? 0, 0);
  assert.deepEqual(scalePoint(330, 15, s.scx, s.scy, s.sx, s.sy, s.sAng), { x: 360, y: 15 });
});

test("with Relative Rotation a centre turned 90 stretches along the screen's y instead", async () => {
  const { s } = await run("1,2067,2,10,3,0,51,5,71,7,150,2,151,1,452,1;1,1,2,330,3,45,57,5;1,1,2,300,3,15,57,7,6,90;");
  const p = scalePoint(330, 45, s.scx, s.scy, s.sx, s.sy, s.sAng);
  near(p.x, 330); near(p.y, 75);
  // an unturned object ends twice as tall; one turned with the centre, twice as long
  const flat = scaleSize(s.sx, s.sy, s.sAng, 0), along = scaleSize(s.sx, s.sy, s.sAng, -Math.PI / 2);
  near(flat[0], 1); near(flat[1], 2); near(along[0], 2); near(along[1], 1);
});

test("Relative Scale takes the factor against the centre's own scale", async () => {
  // group 7 (the centre) is first doubled; then x2 relative is (2 - 1) / 2 + 1 = 1.5
  const { s } = await run("1,2067,2,5,3,0,51,7,150,2,151,2;1,2067,2,10,3,0,51,5,71,7,150,2,151,2,577,1;1,1,2,330,3,15,57,5;1,1,2,300,3,15,57,7;");
  near(s.sx, 1.5); near(s.sy, 1.5);
});

test("Only Move is recorded for the group", async () => {
  const { s } = await run("1,2067,2,10,3,0,51,5,71,7,150,2,151,2,133,1;1,1,2,330,3,15,57,5;1,1,2,300,3,15,57,7;");
  assert.equal(s.sMove, true);
});

// `processTransformActions` reads the centre object's position each step
test("a centre carried away by a Move trigger takes the scale's fixed point with it", async () => {
  const { s } = await run("1,901,2,5,3,0,51,7,28,100,29,0;1,2067,2,10,3,0,51,5,71,7,150,2,151,2;1,1,2,330,3,45,57,5;1,1,2,300,3,15,57,7;");
  const p = scalePoint(330, 45, s.scx, s.scy, s.sx, s.sy, s.sAng);
  // about (400, 15): 400 + 2·(330 − 400), 15 + 2·(45 − 15)
  near(p.x + s.dx, 260); near(p.y + s.dy, 75);
});

test("a centre inside the moved group keeps the scale about itself", async () => {
  const { s } = await run("1,901,2,5,3,0,51,5,28,100,29,0;1,2067,2,10,3,0,51,5,71,7,150,2,151,2;1,1,2,330,3,45,57,5;1,1,2,300,3,15,57,5.7;");
  const p = scalePoint(330, 45, s.scx, s.scy, s.sx, s.sy, s.sAng);
  near(p.x + s.dx, 460); near(p.y + s.dy, 75);
});

test("a centre and its objects carried together by a shared group: the scale stays about the centre", async () => {
  const { rt, s } = await run("1,901,2,5,3,0,51,9,28,100,29,0;1,2067,2,10,3,0,51,5,71,7,150,2,151,2;1,1,2,330,3,45,57,5.9;1,1,2,360,3,45,57,5.9;1,1,2,300,3,15,57,7.9;");
  assert.equal(s.dx, 0); assert.equal(s.dy, 0);
  const p = scalePoint(330, 45, s.scx, s.scy, s.sx, s.sy, s.sAng);
  near(p.x + groupState(rt, 9).dx, 460); near(p.y, 75);
});
