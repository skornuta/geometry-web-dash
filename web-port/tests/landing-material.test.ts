// The landing events go out under the material of the object landed on:
// `PlayerObject::hitGround` (win 0x39bf68) reads `m_objectMaterial` (+0x3fe,
// key 446; 0 for the ground) and passes it to `gameEventTriggered`, which
// only reaches the listeners asking for that material (an Event trigger's
// key 447).
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, groupState } from "../src/gd/triggers.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";

const obj = (id: number, x: number, y: number, props: Record<number, string>) =>
  ({ id, x, y, props: new Map(Object.entries(props).map(([k, v]) => [Number(k), v])) });

/** drop the player from above x = 400; a block there has `material`, or there is only the ground */
function land(material: number | null) {
  const events = "2.3.4.5";
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [
      // listeners: group 5 for material 3, group 6 for no material
      obj(3604, 0, 0, { 51: "5", 430: events, 447: "3" }),
      obj(3604, 0, 0, { 51: "6", 430: events }),
      obj(1049, 300, 300, { 57: "5", 62: "1", 87: "1", 51: "98", 56: "0" }),
      obj(1049, 300, 300, { 57: "6", 62: "1", 87: "1", 51: "97", 56: "0" }),
      ...(material === null ? [] : [
        obj(1, 400, 15, material ? { 446: String(material) } : {}),
        obj(1, 430, 15, material ? { 446: String(material) } : {}),
        obj(1, 460, 15, material ? { 446: String(material) } : {}),
      ]),
      obj(1, 5000, 500, { 57: "97.98" }),
    ],
  } as unknown as Level;
  const rt = createRuntime(level), list = buildTriggers(level);
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }));
  const s = createSim(395, SPEEDS[1]);
  s.triggers = { list, rt, level, blocks: [] };
  s.player.y = 140; s.player.yVel = -300; s.player.onGround = false;
  for (let i = 0; i < 60 && !s.dead; i++) simStep(s, world, 1 / 240, false);
  assert.equal(s.dead, false);
  assert.equal(s.player.onGround, true, "it landed");
  return { forMaterial: !groupState(rt, 98).enabled, forNone: !groupState(rt, 97).enabled };
}

test("landing on an object with a material reaches that material's listeners only", () => {
  assert.deepEqual(land(3), { forMaterial: true, forNone: false });
});
test("landing on an object without one, or on the ground, reaches the listeners that name none", () => {
  assert.deepEqual(land(0), { forMaterial: false, forNone: true });
  assert.deepEqual(land(null), { forMaterial: false, forNone: true });
});

test("a collected item with a particle id spawns that particle group where it is, in place of its own puff", () => {
  // `GJBaseGameLayer::destroyObject` win 0x216106 (`m_collectibleParticleID`, +0x6ac, key 440)
  const pick = (extra: Record<number, string>) => {
    const level = {
      colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
      objects: [obj(1614, 450, 15, extra), obj(3604, 0, 0, { 51: "5", 430: "63" })],
    } as unknown as Level;
    const rt = createRuntime(level), list = buildTriggers(level);
    const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }));
    const s = createSim(380, SPEEDS[1]);
    s.triggers = { list, rt, level, blocks: [] };
    let fx: (typeof s.effects)[number] | undefined;
    for (let i = 0; i < 120 && !s.dead; i++) { simStep(s, world, 1 / 240, false); fx ??= s.effects.find((e) => e.kind === "collect"); }
    assert.ok(fx, "the item was collected");
    return { spawns: rt.particleSpawns.map((p) => ({ group: p.group, x: p.x, y: p.y, scale: p.scale })), own: fx.ownParticle ?? false };
  };
  assert.deepEqual(pick({ 440: "12" }), { spawns: [{ group: 12, x: 450, y: 15, scale: 1 }], own: true });
  assert.deepEqual(pick({}), { spawns: [], own: false });
});
