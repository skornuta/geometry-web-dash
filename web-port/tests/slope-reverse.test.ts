// The far-end wall of a slope climbed toward its tall end, in both directions
// (`preSlopeCollision`, win 0x38e462-0x38e50b). Going right the wall needs
// the slope to outrun the player, so a static slope never builds it; going
// left it is built as soon as the player's centre is past the tall end. A
// reversed player runs in a mirrored frame, which has to give the latter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { preSlopeCollision, type Rect, type SlopeHost, type SlopeObject, type SlopePlayer } from "../src/gd/slopeCollision.ts";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";
// @ts-expect-error plain JS module
import { frameSize } from "../scripts/headless.mjs";

const f = Math.fround;

/** a 30x30 slope centred on (cx, 15), and a player at `px` low enough to touch the end wall */
function pre(type: 0 | 2, cx: number, px: number, flags: Partial<SlopePlayer>, move = 0) {
  const o: SlopeObject = {
    id: 7, x: cx, y: 15, lastX: cx - move, lastY: 15,
    rect: { x: f(cx - 15), y: 0, w: 30, h: 30 }, slopeType: type, slopeTop: type === 0, slopeOffset4: false,
  };
  const p = {
    x: px, y: 44, w: 30, h: 30, speedMultiplier: 5.7700018882751465, playerSpeed: f(0.9),
    isPlatformer: false, isOnSlope: false, wasOnSlope: false, isSideways: false, isGoingLeft: false,
    collidingWithSlopeId: 0, slopeCollidedWith: true, potentialSlopes: new Map(), currentPotentialSlope: null,
    ...flags,
  } as unknown as SlopePlayer;
  const solids: Rect[] = [];
  const host = { collideSolid: (_p: SlopePlayer, _o: SlopeObject, r: Rect) => { solids.push(r); } } as unknown as SlopeHost;
  const skipped = preSlopeCollision(host, p, o, f(1 / 240));
  return { skipped, solids, potential: p.potentialSlopes.size };
}

test("going right, a static slope's tall end is no wall once the centre is past it", () => {
  const r = pre(0, 100, 120, {});
  assert.equal(r.skipped, false);
  assert.deepEqual(r.solids, []);
  assert.equal(r.potential, 1);
});

test("going left, the mirror-image slope's tall end is a wall as soon as the centre is past it", () => {
  // the game's own frame: a left-tall slope, `m_isGoingLeft` set
  const r = pre(2, -100, -120, { isGoingLeft: true });
  assert.equal(r.skipped, true);
  assert.deepEqual(r.solids, [{ x: -115, y: 1, w: 1, h: 28 }]);
  assert.equal(r.potential, 0);
  // not before the centre reaches the end
  assert.equal(pre(2, -100, -114, { isGoingLeft: true }).skipped, false);
});

test("the mirrored frame of a reversed player gives the going-left wall, mirrored", () => {
  const r = pre(0, 100, 120, { isMirrored: true });
  assert.equal(r.skipped, true);
  assert.deepEqual(r.solids, [{ x: 114, y: 1, w: 1, h: 28 }]);
  assert.equal(r.potential, 0);
  assert.equal(pre(0, 100, 114, { isMirrored: true }).skipped, false);
});

test("going left the wall is skipped only when the slope keeps up (`step <= moveAlong`), in either frame", () => {
  const step = f(5.7700018882751465 * f(0.9) * f(1 / 240));
  // real frame: the slope moves right by the player's step or more
  assert.equal(pre(2, -100, -120, { isGoingLeft: true }, step).skipped, false);
  assert.equal(pre(2, -100, -120, { isGoingLeft: true }, step / 2).skipped, true);
  assert.equal(pre(2, -100, -120, { isGoingLeft: true }, -step * 2).skipped, true);
  // the same three, mirrored
  assert.equal(pre(0, 100, 120, { isMirrored: true }, -step).skipped, false);
  assert.equal(pre(0, 100, 120, { isMirrored: true }, -step / 2).skipped, true);
  assert.equal(pre(0, 100, 120, { isMirrored: true }, step * 2).skipped, true);
  // going right it takes a slope moving faster than the player
  assert.equal(pre(0, 100, 120, {}, step * 2).skipped, true);
  assert.equal(pre(0, 100, 120, {}, step).skipped, false);
});

test("a cube dropped just past the crest rides off it going right, and lands on the end wall reversed", async () => {
  const run = async (rev: boolean) => {
    const level = await parseLevelString(`kS38,|;1,289,2,615,3,15${rev ? ",4,1" : ""};1,1,2,3000,3,-1000;`);
    const world = new CollisionWorld(level, frameSize, movableGroups(buildTriggers(level)));
    const s = createSim(0, SPEEDS[1], level);
    Object.assign(s.player, { x: rev ? 599 : 631, y: 47, yVel: -300, onGround: false, reversed: rev });
    let rode = false, top = 0;
    for (let i = 0; i < 12; i++) {
      simStep(s, world, STEP, false);
      rode ||= !!s.player.ns?.isOnSlope;
      if (i >= 2) top = Math.max(top, s.player.y);
    }
    return { rode, top, dead: s.dead };
  };
  // forward: caught by the slope's line at its top (45) and launched off it
  const fwd = await run(false);
  assert.deepEqual([fwd.dead, fwd.rode], [false, true]);
  assert.ok(fwd.top > 45, `launched (${fwd.top})`);
  // reversed: the wall (one unit short of the top, 0x38e4a8) is what it lands on
  const rev = await run(true);
  assert.deepEqual([rev.dead, rev.rode, rev.top], [false, false, 44]);
});
