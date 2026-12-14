// A ring the player has already used is not touched again:
// `GJBaseGameLayer::collisionCheckObjects` asks every object whether this
// player has activated it (vtable +0x560, win 0x214a83-0x214a94) and skips it
// before any overlap test, so it never joins the touched rings that
// `PlayerObject::pushButton` (0x397ffc-0x398045) gives the press to instead of
// the spider's own jump. A spider still standing in an orb it has spent
// teleports on the next click.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import { setGamemode } from "../src/gd/gamemodes.ts";
import { SPEEDS } from "../src/gd/physics.ts";

const obj = (id: number, x: number, y: number) => ({ id, x, y, props: new Map<number, string>() });

/** a spider runs along the ground into a yellow orb at x 400, under a ceiling; the click lands inside the orb */
function clickInsideOrb(used: boolean) {
  const ceiling = Array.from({ length: 20 }, (_, i) => obj(1, 250 + i * 30, 225));
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [obj(36, 400, 15), ...ceiling],
  } as unknown as Level;
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }));
  const s = createSim(330, SPEEDS[1]);
  setGamemode(s.player, "spider");
  const orb = world.interactives.find((it) => it.kind === "orb")!;
  let n = 0;
  while (s.player.x < 398 && n++ < 400) simStep(s, world, STEP, false);
  assert.ok(s.touching.has(orb.index), "the spider is inside the orb");
  // spent while the spider is still inside it (leaving the orb re-arms it)
  if (used) { s.usedOrbs.add(orb.index); simStep(s, world, STEP, false); }
  assert.ok(s.player.onGround, "the spider is on the ground at the orb");
  simPress(s, world);
  simStep(s, world, STEP, true);
  return s;
}

test("a spider clicking inside an unused orb takes the orb", () => {
  const s = clickInsideOrb(false);
  assert.equal(s.player.gravityFlipped, false, "no teleport");
  assert.ok(s.player.yVel > 0, "the orb threw it up");
});

test("a spider clicking inside an orb it already used teleports", () => {
  const s = clickInsideOrb(true);
  assert.equal(s.onOrb, false, "a spent orb is not touched");
  assert.equal(s.player.gravityFlipped, true, "the click went to the spider's own jump");
});

// `PlayerObject::updateJump` (win 0x38ba2e-0x38bbb0) gives the spider its
// jump whenever the button is still held (+0x985) on the ground; only the
// robot also needs the buffered click (+0x986). `ringJump` clears +0x986 for
// every ordinary ring (0x3991ee) and, after a jump ring, +0x985 for a ball, a
// swing or a spider (0x3995be-0x399601) - but the drop ring (type 32, the
// black orb) leaves at 0x3991f8 for a branch that clears +0x985 only for the
// ball and the swing (0x399989-0x39999b). A spider that clicks a black orb and
// keeps holding teleports when it lands.
function spiderHoldsThrough(orbId: number) {
  const ceiling = Array.from({ length: 30 }, (_, i) => obj(1, 250 + i * 30, 345));
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [obj(orbId, 400, 105), ...ceiling],
  } as unknown as Level;
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }));
  const s = createSim(380, SPEEDS[1]);
  setGamemode(s.player, "spider");
  s.player.y = 105; s.player.yVel = 0; s.player.onGround = false;
  simPress(s, world);
  let fired = false, flipped = false;
  for (let n = 0; n < 240 && !flipped; n++) {
    simStep(s, world, STEP, true);
    fired ||= s.events?.some((e) => e.what === `orb ${orbId}`) ?? false;
    flipped = s.player.gravityFlipped;
  }
  assert.ok(fired, "the orb took the click");
  return flipped;
}

test("a spider holding through a black orb teleports when it lands", () => {
  assert.equal(spiderHoldsThrough(1330), true);
});

test("a spider holding through a pink orb does not: that ring releases the button", () => {
  assert.equal(spiderHoldsThrough(141), false);
});
