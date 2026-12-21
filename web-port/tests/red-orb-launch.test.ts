// The red ring is a launch: `ringJump` sets the launch flag (+0x952) for
// object type 35 alone (win 0x39986b-0x39987a), `updateJump` skips the
// fliers' clamp while it is set (0x38ca9f) and clears it once the velocity is
// back inside the limits (0x38c53e-0x38c59e). A swing leaves a red ring at
// 11.18 x 1.38 x 0.6 = 9.257 raw, over its 8.0 cap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import { setGamemode } from "../src/gd/gamemodes.ts";
import { SPEEDS } from "../src/gd/physics.ts";

function press(orb: number) {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [{ id: orb, x: 400, y: 600, props: new Map<number, string>() }],
  } as unknown as Level;
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }));
  const s = createSim(393, SPEEDS[1]);
  const p = s.player;
  setGamemode(p, "swing");
  p.freeMode = true;
  p.y = 600; p.yVel = 0;
  simStep(s, world, STEP, false);
  simPress(s, world);
  simStep(s, world, STEP, true);
  const first = p.yVel / 54;
  let peak = p.y;
  for (let i = 0; i < 300; i++) { simStep(s, world, STEP, false); peak = Math.max(peak, p.y); }
  return { first, peak, p };
}

test("a swing leaves a red orb faster than its 8.0 cap", () => {
  const { first, p } = press(1333);
  assert.ok(first > 9 && first < 9.26, `one gravity step under 9.257 raw (${first.toFixed(3)})`);
  assert.equal(p.noClamp, false, "the flag clears once the launch has worn off");
});

test("a yellow orb is no launch: the swing stays inside the cap", () => {
  const { first } = press(36);
  assert.ok(first < 8, first.toFixed(3));
});

test("the red orb carries a swing higher than a yellow one by more than the cap allowed", () => {
  const red = press(1333).peak - 600, yellow = press(36).peak - 600;
  assert.ok(red > yellow + 45, `red ${red.toFixed(1)}, yellow ${yellow.toFixed(1)}`);
});
