import { test } from "node:test";
import assert from "node:assert/strict";
import { CollisionWorld, hitsHazard, touchesRect } from "../src/game/collision.ts";
import { parseLevelString } from "../src/gd/level.ts";
import { createRuntime, groupState } from "../src/gd/triggers.ts";

const at = (x: number) => ({ x, y: 100, hw: 1, hh: 1 });

function fixture(id: number, rotation = 0) {
  const level = parseLevelString(`kS38,|;1,${id},2,60,3,100,6,${rotation},57,1,511,1;`);
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), new Set([1]));
  const rt = createRuntime(level);
  const group = groupState(rt, 1);
  group.scaleOwn = true;
  return { world, rt, group };
}

test("a scaled saw uses the smaller axis and restores its original radius", () => {
  const { world, rt, group } = fixture(88);
  const radius = world.colliders[0].radius!;
  group.sx = 3;
  group.sy = 2;
  const p = at(60 + radius * 1.5);
  assert.ok(hitsHazard(p, world.near(p, rt)[0]));
  group.sx = group.sy = 0.5;
  assert.ok(!hitsHazard(at(60 + radius * 0.8), world.near(at(60), rt)[0]));
  group.sx = group.sy = 1;
  assert.equal(world.near(at(60), rt)[0].radius, radius);
});

test("a tilted spike scales its oriented hitbox and its enclosing bounds together", () => {
  const { world, rt, group } = fixture(8, 45);
  group.sx = group.sy = 2;
  const p = { ...at(67), y: 107 };
  assert.ok(hitsHazard(p, world.near(p, rt)[0]));
  group.sx = group.sy = 1;
  assert.ok(!hitsHazard(p, world.near(p, rt)[0]));
});

test("large scaled blocks and orbs remain reachable beyond the original search window", () => {
  for (const id of [1, 36]) {
    const { world, rt, group } = fixture(id);
    group.sx = group.sy = 10;
    const p = at(150);
    const item = id === 1 ? world.near(p, rt)[0] : world.nearInteractives(p, rt)[0];
    assert.ok(item && touchesRect(p, item));
  }
});

test("a portal turning in place moves its long touch axis with the artwork", () => {
  const { world, rt, group } = fixture(13);
  const p = at(90);
  assert.ok(!touchesRect(p, world.nearInteractives(p, rt)[0]));
  group.spin = Math.PI / 2;
  assert.ok(touchesRect(p, world.nearInteractives(p, rt)[0]));
  assert.ok(!touchesRect({ ...at(60), y: 130 }, world.nearInteractives(p, rt)[0]));
});
