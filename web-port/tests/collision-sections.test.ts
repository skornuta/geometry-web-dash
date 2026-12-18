// The game's collision sections — `GJBaseGameLayer::addToSection` (win
// 0x226500) and the 3-column scan in `checkCollisions` (0x2141ac-0x21444e):
// an object is tested only from its own 100-unit column and the ones beside
// it, unless it has Extended Collision (key 511).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld, objectSection, playerSection } from "../src/game/collision.ts";
import { buildTriggers } from "../src/gd/triggers.ts";

function worldOf(objs: Record<number, string | number>[]) {
  const body = objs.map((o) => Object.entries(o).map(([k, v]) => `${k},${v}`).join(",")).join(";");
  const level = parseLevelString(`kS38,|;${body};`);
  buildTriggers(level);
  return new CollisionWorld(level, () => ({ w: 30, h: 30 }));
}
const at = (x: number) => ({ x, y: 15, hw: 15, hh: 15 });

test("columns are 100 units wide and start at 0", () => {
  assert.equal(objectSection(-50), 0);
  assert.equal(objectSection(99.9), 0);
  assert.equal(objectSection(1550), 15);
  // the scale is the float 0.01, a shade under: an exact hundred lands in the column below
  assert.equal(objectSection(1500), 14);
  assert.equal(playerSection(250), 2);
  assert.equal(playerSection(-3), 0);
});

test("an ordinary block is found from its own column and the two beside it", () => {
  const w = worldOf([{ 1: 1, 2: 1050, 3: 15 }]);
  assert.ok(w.near(at(1040), undefined, true).length > 0);
  assert.ok(w.near(at(1065), undefined, true).length > 0);
});

test("a block stretched far past its column is only hit near its middle", () => {
  // 20 blocks wide: 300 units either side of x 1050 (column 10)
  const w = worldOf([{ 1: 1, 2: 1050, 3: 15, 128: 20, 129: 1 }]);
  assert.ok(w.near(at(1150), undefined, true).length > 0, "column 11");
  assert.ok(w.near(at(950), undefined, true).length > 0, "column 9");
  assert.equal(w.near(at(1250), undefined, true).length, 0, "column 12, though the block reaches x 1350");
  assert.equal(w.near(at(850), undefined, true).length, 0, "column 8");
  assert.ok(w.near(at(1250)).length > 0, "still there for other probes");
});

test("with Extended Collision it is hit along its whole length", () => {
  const w = worldOf([{ 1: 1, 2: 1050, 3: 15, 128: 20, 129: 1, 511: 1 }]);
  assert.ok(w.near(at(1250), undefined, true).length > 0);
  assert.ok(w.near(at(780), undefined, true).length > 0);
});

test("orbs follow the same rule", () => {
  const far = worldOf([{ 1: 36, 2: 1050, 3: 15, 128: 20, 129: 20 }]);
  assert.equal(far.nearInteractives(at(1250), undefined, true).length, 0);
  assert.ok(far.nearInteractives(at(1150), undefined, true).length > 0);
  const ext = worldOf([{ 1: 36, 2: 1050, 3: 15, 128: 20, 129: 20, 511: 1 }]);
  assert.ok(ext.nearInteractives(at(1250), undefined, true).length > 0);
});

test("straddling grid cells visits each distinct block and orb once", () => {
  const w = worldOf([1, 1, 36].map(id => ({ 1: id, 2: 60, 3: 15 })));
  assert.deepEqual(w.near(at(60)).map(c => c.index), [0, 1]);
  assert.equal(w.nearInteractives(at(60)).length, 1);
});
