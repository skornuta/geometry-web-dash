import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, resetSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";

function levelOf(objects: { id: number; x: number; y: number }[] = [], rawHeader = ""): Level {
  return {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader,
    objects: objects.map((o) => ({ rotation: 0, flipX: false, flipY: false, props: new Map<number, string>(), ...o })),
  } as unknown as Level;
}
const worldOf = (level: Level) => new CollisionWorld(level, () => ({ w: 30, h: 30 }));

test("the kill height is the max gameplay y: 2790 flat, or from the highest object with kA37", () => {
  assert.equal(createSim(0, SPEEDS[1]).killHeight, 2700);
  assert.equal(createSim(0, SPEEDS[1], levelOf([{ id: 1, x: 300, y: 3000 }])).killHeight, 2700, "flat without kA37");
  assert.equal(createSim(0, SPEEDS[1], levelOf([{ id: 1, x: 300, y: 3000 }], "kA37,1")).killHeight, 3000 + 90 + 300);
  assert.equal(createSim(0, SPEEDS[1], levelOf([{ id: 1, x: 300, y: 15 }], "kA37,1")).killHeight, 1200 + 300, "never under 1200 + 390");
  assert.equal(createSim(0, SPEEDS[1], levelOf([{ id: 1, x: 300, y: 3000 }], "kA22,1")).killHeight, 3000 + 90 + 300, "a platformer level's is dynamic too (0x23aed9)");
});

test("a mini player dies 6 higher than a full-size one (0x213bfe)", () => {
  const run = (mini: boolean, y: number) => {
    const level = levelOf();
    const s = createSim(0, SPEEDS[1], level);
    s.player.mode = "ufo"; s.player.freeMode = true; s.player.mini = mini; s.player.y = y; s.player.yVel = 0;
    for (let i = 0; i < 3 && !s.dead; i++) { s.player.y = y; s.player.yVel = 0; simStep(s, worldOf(level), STEP, false); }
    return s.dead;
  };
  assert.equal(run(false, 2701), true);
  assert.equal(run(true, 2701), false);
  assert.equal(run(true, 2707), true);
});

test("a portal's centre is H/2 over the 30-line under y - H/2, the floor never under the level's (0x213415)", async () => {
  const { cameraCenterForPortal, bandFor, groundPair } = await import("../src/gd/camera.ts");
  const native = (mode: "ship" | "ball" | "spider" | "swing", y: number) => cameraCenterForPortal(mode, y - 90)! + 90;
  for (const [mode, h] of [["ship", 300], ["ball", 240], ["spider", 270]] as const) {
    for (let y = 0; y < 900; y += 7) {
      assert.equal(native(mode, y), h / 2 + Math.max(90, Math.floor((y - h / 2) / 30) * 30), `${mode} at ${y}`);
    }
  }
  assert.equal(native("spider", 300) - 135, 150);
  assert.equal(native("spider", 200) - 135, 90);
  assert.deepEqual(bandFor("spider", false), { below: 121.5, above: 121.5 });
  assert.deepEqual(groundPair("spider", native("spider", 300) - 90), { floor: 60, ceiling: 330 });
  // key 370 (the layer's +0x312) leaves the floor line off the 30-grid
  assert.equal(cameraCenterForPortal("ship", 317 - 90, true)! + 90, 317);
  assert.equal(cameraCenterForPortal("ship", 317 - 90)! + 90, 300);
  assert.equal(cameraCenterForPortal("ship", 200 - 90, true)! + 90, 240, "never under the level's floor");
  assert.equal(cameraCenterForPortal("cube", 300), null);
  assert.equal(cameraCenterForPortal("robot", 300), null);
});

test("the swing is banded like the ship: 300 high around its portal's centre (0x2139dc)", async () => {
  const { cameraCenterForPortal, bandFor } = await import("../src/gd/camera.ts");
  assert.deepEqual(bandFor("swing", false), { below: 135, above: 135 });
  assert.deepEqual(bandFor("swing", true), { below: 141, above: 141 });
  assert.equal(cameraCenterForPortal("swing", 500 - 90)! + 90, 150 + 330);
  assert.equal(cameraCenterForPortal("swing", 100 - 90)! + 90, 240);
  const level = levelOf([{ id: 1, x: 9000, y: 15 }]);
  const world = worldOf(level);
  const s = createSim(0, SPEEDS[1], level);
  s.player.mode = "swing"; s.player.cameraYCenter = 300; s.player.y = 300;
  let peak = -1e9, low = 1e9;
  for (let i = 0; i < Math.round(4 / STEP) && !s.dead; i++) {
    if (i % 480 === 0) simPress(s, world);
    simStep(s, world, STEP, i % 480 < 8);
    peak = Math.max(peak, s.player.y); low = Math.min(low, s.player.y);
  }
  assert.equal(s.dead, false);
  assert.equal(peak, 435);
  assert.equal(low, 165);
});

const far = () => levelOf([{ id: 1, x: 9000, y: 15 }]);

test("hitGround at the band: on the ground unless faster than 5.0 from gravity's side (0x39bfc0)", () => {
  const level = far(), world = worldOf(level);
  const s = createSim(0, SPEEDS[1], level);
  s.player.mode = "ship"; s.player.cameraYCenter = 300; s.player.y = 434; s.player.yVel = 400; s.player.onGround = false;
  simStep(s, world, STEP, true);
  assert.equal(s.player.y, 435);
  assert.equal(s.player.yVel, 0);
  assert.equal(s.player.onGround, false, "in at 400 > 270: stopped, not grounded");
  simStep(s, world, STEP, true);
  assert.equal(s.player.y, 435);
  assert.equal(s.player.onGround, true, "pressed on the ceiling right way up");
  const f = createSim(0, SPEEDS[1], level);
  f.player.mode = "ball"; f.player.gravityFlipped = true; f.player.cameraYCenter = 300; f.player.y = 404; f.player.yVel = 600; f.player.onGround = false;
  simStep(f, world, STEP, false);
  assert.deepEqual([f.player.y, f.player.yVel, f.player.onGround], [405, 0, true]);
});

test("at the band floor ship and swing hit the ground whatever their velocity, the others only falling (0x2140df)", () => {
  const level = far(), world = worldOf(level);
  const under = (mode: "ship" | "swing" | "ufo" | "ball") => {
    const s = createSim(0, SPEEDS[1], level);
    s.player.mode = mode; s.player.cameraYCenter = 300; s.player.y = 100; s.player.yVel = 108; s.player.onGround = false;
    simStep(s, world, STEP, false);
    return s.player;
  };
  for (const mode of ["ship", "swing"] as const) {
    const p = under(mode);
    assert.deepEqual([p.y, p.yVel, p.onGround], [165, 0, true], mode);
  }
  const ufo = under("ufo");
  assert.equal(ufo.y, 165);
  assert.ok(ufo.yVel > 0 && !ufo.onGround, `the rising UFO is placed on the line and keeps its ${ufo.yVel}`);
  const ball = under("ball");
  assert.equal(ball.y, 195);
  assert.ok(ball.yVel > 0 && !ball.onGround);
});

test("a floor, ceiling or kill-height death takes two steps in a row past the line (0x214168)", () => {
  const level = far(), world = worldOf(level);
  const s = createSim(0, SPEEDS[1], level);
  s.player.gravityFlipped = true; s.player.flipAge = 1; s.player.onGround = false;
  s.player.y = 14; s.player.yVel = -300;
  simStep(s, world, STEP, false);
  assert.equal(s.dead, false, "the first step only raises the flag");
  assert.ok(s.player.y < 14, "and does not hold the player");
  simStep(s, world, STEP, false);
  assert.equal(s.dead, true);
  assert.equal(s.deathCause?.reason, "ceiling-floor");
  const r = createSim(0, SPEEDS[1], level);
  r.player.gravityFlipped = true; r.player.flipAge = 1; r.player.onGround = false;
  r.player.y = 14.9; r.player.yVel = -100;
  simStep(r, world, STEP, false);
  assert.equal(r.overLimit, true);
  r.player.y = 40; r.player.yVel = 0;
  simStep(r, world, STEP, false);
  assert.equal(r.dead, false);
  assert.equal(r.overLimit, false);
  const k = createSim(0, SPEEDS[1], level);
  k.player.mode = "ufo"; k.player.freeMode = true; k.player.y = 2702; k.player.yVel = 0; k.player.onGround = false;
  simStep(k, world, STEP, false);
  assert.equal(k.dead, false);
  k.player.y = 2702;
  simStep(k, world, STEP, false);
  assert.equal(k.dead, true);
});

test("within 0.1 s of a flip the level floor catches a flipped cube, and that step's objects are not met (0x213b53)", () => {
  const level = levelOf([{ id: 8, x: 100, y: 15 }, { id: 1, x: 9000, y: 15 }]);
  const world = worldOf(level);
  const s = createSim(100, SPEEDS[1], level);
  s.player.gravityFlipped = true; s.player.flipAge = 0.01; s.player.onGround = false;
  s.player.y = 14; s.player.yVel = -100;
  simStep(s, world, STEP, false);
  assert.equal(s.dead, false, "caught, and the spike it stands in is not tested this step");
  assert.equal(s.player.y, 15);
  assert.equal(s.player.yVel, 0);
  assert.equal(s.player.onGround, true, "in at 100 <= 270: on the ground");
  simStep(s, world, STEP, false);
  assert.equal(s.deathCause?.reason, "hazard", "the next step meets it");
});

test("a slope ride carried more than half the player past a band line is crushed, a nearer one is held (0x213ca3, 0x213ef8)", () => {
  const level = far(), world = worldOf(level);
  const ride = (y: number, steps: number) => {
    const s = createSim(0, SPEEDS[1], level);
    s.player.mode = "ship"; s.player.cameraYCenter = 300; s.player.onGround = false; s.player.y = 300;
    simStep(s, world, STEP, false);
    assert.ok(s.player.ns, "the native slope state is on");
    for (let i = 0; i < steps && !s.dead; i++) {
      s.player.y = y; s.player.yVel = 0; s.player.ns!.isOnSlope = true;
      simStep(s, world, STEP, false);
    }
    return s;
  };
  assert.equal(ride(451, 1).dead, false, "one step only raises the flag");
  assert.equal(ride(451, 1).player.y > 440, true, "and does not hold the ship");
  assert.equal(ride(451, 2).deathCause?.reason, "ceiling");
  assert.equal(ride(149, 2).deathCause?.reason, "ceiling-floor");
  const held = ride(449, 2);
  assert.equal(held.dead, false);
  assert.equal(held.player.y, 435);
  assert.equal(held.player.ns!.wasOnSlope, false, "the clamp ended the ride");
  const s = createSim(0, SPEEDS[1], level);
  s.player.mode = "ship"; s.player.cameraYCenter = 300; s.player.y = 600; s.player.yVel = 0;
  simStep(s, world, STEP, false); simStep(s, world, STEP, false);
  assert.equal(s.dead, false);
});

test("under an H block a dual's ceiling holds the cube instead of killing it (0x213d1e)", () => {
  const run = (h: boolean) => {
    const objs = [{ id: 286, x: 300, y: 135 }, { id: 1, x: 9000, y: 15 }];
    if (h) for (let x = 330; x < 700; x += 30) objs.push({ id: 1859, x, y: 255 });
    const level = levelOf(objs), world = worldOf(level);
    const s = createSim(285, SPEEDS[1], level);
    s.player.y = 135; s.player.onGround = false;
    for (let i = 0; i < Math.round(0.4 / STEP) && !s.dead && !(s.dual && s.player.modeAge! >= 0.2 && s.player.x > 380); i++) simStep(s, world, STEP, false);
    assert.ok(s.dual, "in a dual");
    for (let i = 0; i < 6 && !s.dead; i++) {
      s.player.y = 256; s.player.yVel = 100; s.player.onGround = false; s.player.flipAge = undefined;
      simStep(s, world, STEP, false);
    }
    return s;
  };
  assert.equal(run(false).deathCause?.reason, "ceiling");
  const held = run(true);
  assert.equal(held.dead, false);
  assert.equal(held.player.y, 255);
});

test("a retry does not inherit the previous attempt's step beyond a limit", () => {
  const level = far(), world = worldOf(level);
  const s = createSim(0, SPEEDS[1], level);
  for (const high of [false, true]) {
    for (let attempt = 0; attempt < 2; attempt++) {
      resetSim(s, 0, SPEEDS[1]);
      s.player.y = high ? 2702 : 14;
      s.player.onGround = false;
      s.player.gravityFlipped = !high;
      s.player.flipAge = 1;
      s.player.yVel = -100;
      simStep(s, world, STEP, false);
      assert.equal(s.dead, false);
      assert.equal(high ? s.overHigh : s.overLimit, true);
    }
  }
});

test("in free mode the level floor kills every flipped mode; with a band it is the band's floor that holds (0x213ab1)", () => {
  const level = far(), world = worldOf(level);
  const fall = (mode: "ship" | "ufo" | "swing" | "ball" | "wave" | "spider", free: boolean) => {
    const s = createSim(0, SPEEDS[1], level);
    s.player.mode = mode; s.player.freeMode = free; s.player.gravityFlipped = true; s.player.flipAge = 1;
    s.player.onGround = false; s.player.y = 30; s.player.yVel = -400;
    // (a flipped wave dives while the button is held)
    for (let i = 0; i < 40 && !s.dead; i++) { s.player.yVel = -400; simStep(s, world, STEP, mode === "wave"); }
    return s;
  };
  for (const mode of ["ship", "ufo", "swing", "ball", "wave", "spider"] as const) {
    assert.equal(fall(mode, true).deathCause?.reason, "ceiling-floor", `free ${mode}`);
    assert.equal(fall(mode, false).dead, false, `banded ${mode}`);
  }
  // the default centre's band floor is the level's: the ship rests 15 over it
  assert.equal(fall("ship", false).player.y, 15);
});

test("a teleport's step skips the whole band, the floor as the ceiling (0x213c2f)", () => {
  const level = far(), world = worldOf(level);
  const at = (y: number, teleported: boolean) => {
    const s = createSim(0, SPEEDS[1], level);
    s.player.mode = "ship"; s.player.cameraYCenter = 300; s.player.y = y; s.player.yVel = 0; s.player.onGround = false;
    s.player.teleported = teleported;
    simStep(s, world, STEP, false);
    return s.player;
  };
  assert.equal(at(100, false).y, 165);
  assert.ok(at(100, true).y < 101, "left under the floor");
  assert.equal(at(500, false).y, 435);
  assert.ok(at(500, true).y > 499, "left over the ceiling");
  assert.equal(at(100, true).teleported, false);
  // the flag does not outlive its step in a mode without a band
  const s = createSim(0, SPEEDS[1], level);
  s.player.teleported = true;
  simStep(s, world, STEP, false);
  assert.equal(s.player.teleported, false);
});

test("right way up the level floor has no velocity test, only the boosted latch (0x213bab)", () => {
  const level = far(), world = worldOf(level);
  const under = (yVel: number, boosted: boolean) => {
    const s = createSim(0, SPEEDS[1], level);
    s.player.y = 5; s.player.yVel = yVel; s.player.boosted = boosted; s.player.onGround = false;
    simStep(s, world, STEP, false);
    return s.player;
  };
  const slow = under(200, false);
  assert.deepEqual([slow.y, slow.yVel, slow.onGround], [15, 0, true], "rising at 200 <= 270: landed");
  const fast = under(400, false);
  assert.deepEqual([fast.y, fast.yVel, fast.onGround], [15, 0, false], "rising at 400: stopped on the line, not grounded");
  const boosted = under(400, true);
  assert.ok(boosted.y < 15 && boosted.yVel > 0, "a boosted player is left alone");
});

test("the band is H / zoom high and rides the camera offset; a floor held at the level's carries the ceiling (0x213727, 0x2137c7)", async () => {
  const { bandEdges } = await import("../src/gd/camera.ts");
  assert.deepEqual(bandEdges("ship", 300), { floor: 150, ceiling: 450 });
  assert.deepEqual(bandEdges("ship", 400, 0.6), { floor: 150, ceiling: 650 }, "500 high, not 480");
  assert.deepEqual(bandEdges("ship", 300, 1, 40), { floor: 190, ceiling: 490 });
  assert.deepEqual(bandEdges("ship", 150, 1, -40), { floor: 0, ceiling: 300 });
  assert.deepEqual(bandEdges("ball", 300, 2), { floor: 240, ceiling: 360 });
  assert.deepEqual(bandEdges("ship", 400, 0.6, 0, true), { floor: 160, ceiling: 640 }, "under a camera static: the 30-grid lines");
  assert.equal(bandEdges("cube", 300), null);
  const level = far(), world = worldOf(level);
  const rest = (y: number, set: (s: ReturnType<typeof createSim>) => void) => {
    const s = createSim(0, SPEEDS[1], level);
    s.player.mode = "ufo"; s.player.cameraYCenter = 400; s.player.y = y; s.player.yVel = 0; s.player.onGround = false;
    set(s);
    simStep(s, world, STEP, false);
    return s.player.y;
  };
  assert.equal(rest(0, (s) => { s.triggers!.rt.zoom = 0.6; }), 165);
  assert.equal(rest(900, (s) => { s.triggers!.rt.zoom = 0.6; }), 635);
  assert.equal(rest(0, (s) => { s.triggers!.rt.camOffset.y = 40; }), 305);
  assert.equal(rest(900, (s) => { s.triggers!.rt.camOffset.y = 40; }), 575);
});

test("on a moving band line a landing keeps its velocity, and a pressed ship rests 1.0 over a zooming floor (0x213e6c, 0x21400a, 0x214125)", () => {
  const level = far(), world = worldOf(level);
  const land = (zooming: boolean, mode: "ufo" | "ship", press: boolean) => {
    const s = createSim(0, SPEEDS[1], level);
    s.player.mode = mode; s.player.cameraYCenter = 300; s.player.y = 300; s.player.onGround = false;
    simStep(s, world, STEP, false);
    if (zooming) s.triggers!.rt.tweens.push({ kind: "zoom", group: -1, from: 1, to: 0.5, t: 0, dur: 1, ease: 0, rate: 2, timeMod: 1 } as never);
    // (a tween moves from its second step on)
    s.player.y = 300; simStep(s, world, STEP, false);
    s.player.y = 300; simStep(s, world, STEP, false);
    if (press) simPress(s, world);
    s.player.y = 0; s.player.yVel = -200;
    simStep(s, world, STEP, press);
    return s;
  };
  const still = land(false, "ufo", false).player;
  assert.deepEqual([still.y, still.yVel, still.onGround], [165, 0, true]);
  const moving = land(true, "ufo", false);
  const floor = Math.max(0, 300 - 150 / moving.triggers!.rt.zoom);
  assert.ok(moving.triggers!.rt.zoom < 1, "the zoom is on its way");
  assert.equal(moving.player.y, floor + 15);
  assert.ok(moving.player.yVel <= -200, "landed on a line that moved: the velocity is put back");
  const ship = land(true, "ship", true);
  assert.equal(ship.player.y, Math.max(0, 300 - 150 / ship.triggers!.rt.zoom) + 15 + 1);
  assert.equal(land(false, "ship", true).player.y, 165);
});

test("a band line is a collision surface: a block pressing a ship onto the band's floor squeezes it (0x393ff0 at 0x214120)", () => {
  const press = (blockY: number, header: string) => {
    const level = levelOf([{ id: 1, x: 15, y: blockY }, { id: 1, x: 45, y: blockY }], header);
    const s = createSim(0, SPEEDS[1], level);
    s.player.mode = "ship"; s.player.cameraYCenter = 300; s.player.x = 0; s.player.y = 150; s.player.yVel = 0; s.player.onGround = false;
    simStep(s, worldOf(level), STEP, false);
    return s;
  };
  // the floor line is at 150: a block's underside 15 over it leaves half a ship
  assert.equal(press(180, "kA31,1").deathCause?.reason, "squeeze");
  assert.equal(press(188, "kA31,1").dead, false, "23 of 30 left: over 0.7");
  assert.equal(press(180, "").dead, false, "only with the level's squeeze option");
});

test("held at a dual's ceiling, a player moving into it runs hitGround; one moving away keeps its velocity (0x213dea-0x213e50)", () => {
  const at = (yVel: number) => {
    const objs = [{ id: 286, x: 300, y: 135 }, { id: 1, x: 9000, y: 15 }];
    for (let x = 330; x < 700; x += 30) objs.push({ id: 1859, x, y: 255 });
    const level = levelOf(objs), world = worldOf(level);
    const s = createSim(285, SPEEDS[1], level);
    s.player.y = 135; s.player.onGround = false;
    for (let i = 0; i < Math.round(0.4 / STEP) && !(s.dual && s.player.modeAge! >= 0.2 && s.player.x > 380); i++) simStep(s, world, STEP, false);
    assert.ok(s.dual, "in a dual");
    // (the first step is the one that touches the H block)
    for (const v of [0, yVel]) {
      s.player.y = 256; s.player.yVel = v; s.player.onGround = false; s.player.flipAge = undefined;
      simStep(s, world, STEP, false);
    }
    return s.player;
  };
  const slow = at(100);
  assert.deepEqual([slow.y, slow.yVel, slow.onGround], [255, 0, true], "in at 100 <= 270: on the ground");
  const fast = at(400);
  assert.deepEqual([fast.y, fast.yVel, fast.onGround], [255, 0, false], "in at 400: stopped only");
  const away = at(-100);
  assert.equal(away.y, 255);
  assert.ok(away.yVel <= -100, "falling away: placed on the line, the velocity kept");
});
