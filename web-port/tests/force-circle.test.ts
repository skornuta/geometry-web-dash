// Force Circle (3645) and the force block's per-mode push, from GD 2.2081 (win):
// - `collisionCheckObjects` 0x215ad6-0x215af6: ids 2069 and 3645 share one branch.
// - `GameObject::customSetup` 0x19184f: 3645 has `m_objectRadius` 15; it is met by
//   `playerCircleCollision` 0x211df0 with radius 15 x max(scale) when a scale is not 1.
// - `ForceBlockGameObject::calculateForceToTarget` 0x4c1ec0: angle 90 - rotation,
//   + 180 when `isFlipY` (key 5, vtable +0x4f0 = 0x1981b0).
// - `PlayerObject::update` 0x38921e-0x389302: yVel += dt x 0.9 x force.y x mult, mult
//   by mode (ship 0.47, UFO 0.58, swing 0.4, ball/spider 0.6, robot 0.9, else 1); a
//   dash zeroes the velocity right after (0x389485), so a dashing player gets nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import { setGamemode, type Gamemode } from "../src/gd/gamemodes.ts";
import { SPEEDS } from "../src/gd/physics.ts";

/** the test level: one force object at (100, 150), the player dropped onto its centre */
function levelOf(id: number, props: [number, string][], header = ""): Level {
  return {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: header,
    objects: [{ id, x: 100, y: 150, props: new Map<number, string>(props) }],
  } as unknown as Level;
}

/** velocity gained from the force alone over `steps`, against the same run with force 0 */
function gain(id: number, props: [number, string][], mode: Gamemode = "cube", opts: { dy?: number; steps?: number; mini?: boolean; header?: string; dash?: boolean } = {}): number {
  const run = (force: boolean) => {
    const level = levelOf(id, force ? props : props.map(([k, v]) => [k, k === 149 ? "0" : v] as [number, string]), opts.header);
    const world = new CollisionWorld(level, () => null);
    const s = createSim(100, SPEEDS[1], level);
    if (mode !== "cube") setGamemode(s.player, mode);
    s.player.mini = !!opts.mini;
    s.player.y = 150 + (opts.dy ?? 0);
    s.player.yVel = 0;
    s.player.onGround = false;
    if (opts.dash) { s.player.dash = 1; s.player.dashSlope = 0; }
    const n = opts.steps ?? 2;
    for (let i = 0; i < n; i++) simStep(s, world, STEP, !!opts.dash);
    return s.player.yVel;
  };
  return run(true) - run(false);
}

/** one step of push for force 1 on a cube: 0.9 x 54 x 60 / 240 */
const UNIT = 0.9 * 54 / 4;

test("Force Circle 3645 pushes like a force block", () => {
  // two steps: the first only registers the touch, the second carries the push
  const g = gain(3645, [[149, "3"]]);
  assert.ok(Math.abs(g - 3 * UNIT) < 0.03, `one step of 3 x 12.15, got ${g}`);
  assert.ok(Math.abs(gain(2069, [[149, "3"]]) - g) < 1e-9, "the block gives the same push");
});

test("the circle's radius is 15, times the larger scale when a scale is set", () => {
  // player centre 40 above the circle's centre: its lower corners are at
  // (+-15, 25) from it, 29.2 away — outside radius 15, inside radius 15 x 2
  assert.equal(gain(3645, [[149, "3"]], "cube", { dy: 40 }), 0, "radius 15 does not reach");
  assert.ok(gain(3645, [[149, "3"], [128, "2"], [129, "1"]], "cube", { dy: 40 }) > 30, "radius 30 (max of the two scales) does");
});

test("without kA39 a circle crossing only an edge between two corners is not a touch", () => {
  // centre 31 above: the nearest point of the box is 16 away (inside radius 17.1),
  // the corners 21.9 away (outside) — the binary tests the corners
  const props: [number, string][] = [[149, "3"], [128, "1.14"], [129, "1.14"]];
  assert.equal(gain(3645, props, "cube", { dy: 31 }), 0);
  // with the level's Fix Radius Collision it is centre distance <= radius + 15
  assert.ok(gain(3645, props, "cube", { dy: 31, header: "kA39,1" }) > 30);
});

test("the push is reversed by a vertical flip (key 5), not a horizontal one (key 4)", () => {
  assert.ok(gain(2069, [[149, "3"], [4, "1"]]) > 0, "key 4 leaves it pointing up");
  assert.ok(gain(2069, [[149, "3"], [5, "1"]]) < 0, "key 5 points it down");
  assert.ok(gain(2069, [[149, "3"], [6, "180"]]) < 0, "so does a half turn");
  assert.ok(gain(2069, [[149, "3"], [6, "180"], [5, "1"]]) > 0, "and both together point up again");
});

test("every gamemode takes the push with its own multiplier", () => {
  const cube = gain(2069, [[149, "2"], [128, "20"], [129, "20"]]);
  const of = (mode: Gamemode, mini = false) => gain(2069, [[149, "2"], [128, "20"], [129, "20"]], mode, { mini }) / cube;
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.003, `${what}: ${a} vs ${b}`);
  near(of("ship"), 0.47, "ship");
  near(of("ship", true), 0.5875, "mini ship");
  near(of("ufo"), 0.58, "UFO");
  near(of("ufo", true), 0.725, "mini UFO");
  near(of("swing"), 0.4, "swing");
  near(of("swing", true), 0.61538, "mini swing");
  near(of("ball"), 0.6, "ball");
  near(of("robot"), 0.9, "robot");
  near(of("wave"), 1, "wave");
});

test("a dashing player takes no push, however long it stays inside", () => {
  assert.equal(gain(3645, [[149, "3"], [128, "3"], [129, "3"]], "ball", { dash: true, steps: 6 }), 0);
});
