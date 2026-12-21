// A rising platform that stops throws its rider on at the platform's speed
// (`PlayerObject::postCollision`, win 0x38eb5c-0x38ec6f).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";

/**
 * a cube on a long platform that a move trigger lifts by `units` over
 * `seconds`, with no easing: the fastest rise seen, and the state on the first
 * step off the ground (or the last step when it never leaves)
 */
function ride(units: number, seconds: number, platform: [number, string][] = []) {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0,
    lineColorChannel: 0, rawHeader: "",
    objects: [
      ...Array.from({ length: 40 }, (_, i) =>
        ({ id: 1, x: 150 + 30 * i, y: 90, props: new Map([[57, "11"], ...platform]) })),
      { id: 901, x: 10, y: 0, props: new Map([[51, "11"], [29, String(units)], [10, String(seconds)]]) },
    ],
  } as unknown as Level;
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const s = createSim(140, SPEEDS[1], level);
  s.player.y = 120; s.player.onGround = true; s.player.yVel = 0;
  let fastest = 0;
  for (let i = 0; i < 240 * (seconds + 0.5); i++) {
    const before = s.triggers!.rt.groups.get(11)?.dy ?? 0;
    simStep(s, world, STEP, false);
    fastest = Math.max(fastest, ((s.triggers!.rt.groups.get(11)?.dy ?? 0) - before) / (STEP * 60));
    if (!s.player.onGround) break;
  }
  assert.equal(s.dead, false);
  return { p: s.player, fastest };
}

test("a platform rising faster than 5 a frame throws the cube on when it stops", () => {
  const { p, fastest } = ride(300, 0.5);
  assert.ok(fastest > 5 && fastest < 20, `rise ${fastest}`);
  assert.equal(p.onGround, false);
  assert.ok(Math.abs(p.yVel - fastest * 54) < 0.06, `yVel ${p.yVel}, platform ${fastest * 54}`);
  assert.equal(p.noClamp, true);
  assert.equal(p.boosted, true);
});

test("the throw is capped at 20 a frame", () => {
  const { p, fastest } = ride(900, 0.5);
  assert.ok(fastest > 20, `rise ${fastest}`);
  assert.equal(p.yVel, 20 * 54);
});

test("a platform at 5 a frame or less sets the cube down", () => {
  const { p, fastest } = ride(300, 1.2);
  assert.ok(fastest > 3 && fastest <= 5, `rise ${fastest}`);
  assert.equal(p.onGround, true);
  assert.equal(p.yVel, 0);
  assert.ok(!p.noClamp);
});

test("Dont Boost Y (key 496) on the platform switches the throw off", () => {
  const { p, fastest } = ride(300, 0.5, [[496, "1"]]);
  assert.ok(fastest > 5);
  assert.equal(p.onGround, true);
  assert.equal(p.yVel, 0);
});
