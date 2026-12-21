// Slopes on a trigger-moved group: the routine reads the object's last
// position (`collidedWithSlopeInternal`, win 0x38f94a), and `postCollision`
// runs it again, forced, on a slope that sank this step (win 0x38ea58-0x38eb57).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Level } from "../src/gd/level.ts";
import { CollisionWorld, type Collider } from "../src/game/collision.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";
import {
  newNativeSlopeState, nativeSlopeFollow, slopeHost, slopeLastPosition, slopePlayerView,
} from "../src/game/nativeSlope.ts";
import type { SlopeObject } from "../src/gd/slopeCollision.ts";

const N = 12;

/**
 * a 45-degree ramp of 12 tiles on group 11 (rising to the right, or falling
 * when `falls`), moved by (dx, dy) over `seconds` once the cube passes `trig`
 */
function ramp(dx: number, dy: number, seconds: number, start: number, trig: number, falls = false) {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [
      ...Array.from({ length: N }, (_, i) => ({
        id: 289, x: 315 + 30 * i, y: 15 + 30 * (falls ? N - 1 - i : i),
        props: new Map<number, string>([[57, "11"], ...(falls ? [[4, "1"] as [number, string]] : [])]),
      })),
      { id: 1, x: 3000, y: -500, props: new Map() },
      { id: 901, x: trig, y: 0, props: new Map([[51, "11"], [28, String(dx)], [29, String(dy)], [10, String(seconds)]]) },
    ],
  } as unknown as Level;
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  const s = createSim(start, SPEEDS[1], level);
  const moved = () => s.triggers!.rt.groups.get(11);
  /** the cube's height over the ramp's line */
  const over = () => {
    const rel = s.player.x - 300 - (moved()?.dx ?? 0);
    return s.player.y - (falls ? 30 * N - rel : rel) - (moved()?.dy ?? 0);
  };
  if (start > 300) s.player.y -= over() - 21.3;
  return { s, over, movedX: () => moved()?.dx ?? 0, step: () => simStep(s, world, STEP, false) };
}

test("a rising ramp hands its rise to the cube, which is thrown on when it stops", () => {
  // 600 units in a second: 10 a frame
  const { s, step, over } = ramp(0, 600, 1, 320, 330);
  let rise = 0, rode = 0;
  for (let i = 0; i < 400; i++) {
    step();
    if (!s.player.ns!.isOnSlope) break;
    rode++;
    rise = Math.max(rise, s.rise ?? 0);
    assert.ok(Math.abs(over() - 21.213) < 0.01, `on the ramp at step ${i} (${over()})`);
  }
  assert.equal(s.dead, false);
  assert.ok(rode > 200, `rode the ramp while it rose (${rode} steps)`);
  assert.ok(Math.abs(rise - 10) < 0.01, `rise ${rise}`);
  assert.equal(s.player.onGround, false);
  assert.ok(s.player.yVel > 500, `thrown at the ramp's speed (${s.player.yVel})`);
});

test("a sinking ramp keeps its rider", () => {
  const { s, step, over } = ramp(0, -240, 1.5, 150, 200);
  let rode = 0;
  for (let i = 0; i < 380; i++) {
    step();
    if (!s.player.ns!.isOnSlope) { assert.equal(rode, 0, `left the ramp at step ${i}`); continue; }
    rode++;
    assert.ok(s.player.onGround, `grounded at step ${i}`);
    assert.ok(Math.abs(over() - 21.213) < 0.01, `on the ramp at step ${i} (${over()})`);
  }
  assert.equal(s.dead, false);
  assert.ok(rode > 150, `rode the ramp while it sank (${rode} steps)`);
});

test("a slope that sank this step is run again, forced; one that did not is only let go", () => {
  const { s } = ramp(0, 0, 1, 320, 5000);
  const ns = newNativeSlopeState();
  const slope = (lastY: number): SlopeObject => ({
    id: 1, x: 315, y: 15, lastX: 315, lastY,
    rect: { x: 300, y: 0, w: 30, h: 30 }, slopeType: 0, slopeTop: true, slopeOffset4: false,
  });
  const follow = (lastY: number, flipped: boolean, nonStickY = false, material = false) => {
    s.player.gravityFlipped = flipped;
    let ran = false;
    const ctx = { dartSlide: false, hitHead: false, size: 30, speed: SPEEDS[1], held: false };
    const view = new Proxy(slopePlayerView(s.player, ns, ctx), {
      get(t, k) { if (k === "speedMultiplier") ran = true; return (t as never)[k]; },
    });
    ns.lastGroundObject = slope(lastY);
    nativeSlopeFollow(slopeHost({ died: false, grounded: false, strips: [] }), ns, view, nonStickY, material);
    // (a forced run that lands names the slope again, win 0x390840)
    return { ran, kept: !ran && ns.lastGroundObject !== null };
  };
  assert.deepEqual(follow(16, false), { ran: true, kept: false }, "sank");
  assert.deepEqual(follow(14, false), { ran: false, kept: false }, "rose");
  assert.deepEqual(follow(15, false), { ran: false, kept: false }, "still");
  assert.deepEqual(follow(14, true), { ran: true, kept: false }, "rose, upside down");
  assert.deepEqual(follow(16, true), { ran: false, kept: false }, "sank, upside down");
  assert.deepEqual(follow(16, false, true), { ran: false, kept: false }, "Non Stick Y");
  assert.deepEqual(follow(15, false, false, true), { ran: false, kept: true }, "a material in touch keeps it");
  assert.deepEqual(follow(16, false, false, true), { ran: true, kept: false }, "a material in touch, sank");
});

test("a ramp falling to the right that outruns the cube is climbed, and launches it off its top", () => {
  // 600 units a second, against the cube's 311.6
  const { s, step, movedX } = ramp(300, 0, 0.5, 320, 345, true);
  let rode = 0, left = -1;
  for (let i = 0; i < 120 && left < 0; i++) {
    const y = s.player.y, x = movedX();
    step();
    if (movedX() - x < 2) continue;
    if (s.player.ns!.isOnSlope) { if (rode++) assert.ok(s.player.y > y, `climbing at step ${i}`); }
    else if (rode) left = i;
  }
  assert.equal(s.dead, false);
  assert.ok(rode > 20, `rode the ramp (${rode} steps)`);
  assert.ok(left > 0 && s.player.yVel > 300, `launched upward (${s.player.yVel})`);
});

test("a moved slope's last position is where it was before the last step that moved it", () => {
  const ns = newNativeSlopeState();
  const at = (x: number, y: number) => {
    const was = ns.slopePos;
    ns.slopePos = new Map();
    return slopeLastPosition(ns, was, { index: 4, x, y } as Collider);
  };
  assert.deepEqual(at(100, 50), { x: 100, y: 50 }, "first seen: at rest");
  assert.deepEqual(at(100, 48), { x: 100, y: 50 });
  assert.deepEqual(at(103, 46), { x: 100, y: 48 });
  // the move has ended: the game leaves `m_lastPosition` (+0x4d0) behind
  assert.deepEqual(at(103, 46), { x: 100, y: 48 });
  assert.deepEqual(at(103, 46), { x: 100, y: 48 });
});
