/**
 * The player node's rotation, as the game turns it: a per-tick rate
 * (`m_rotationSpeed`, win +0x720) set by the jump, ring, pad and landing code,
 * and `PlayerObject::updateRotation(dt)` (win 0x391020), which the layer calls
 * once a tick after the collisions (win 0x23866d). The rotation is the angle
 * of the player's oriented box (`updateOrientedBox` win 0x1a1570 reads it
 * through vtable +0x580 = `getRotation`).
 *
 * `rotation` is in degrees, clockwise positive (the node's own convention).
 */
import type { PlayerState } from "./gamemodes.ts";

const f = Math.fround;
/** win 0x6229bc / 0x623200 */
const RAD = 0.01745329238474369, DEG = 57.295780181884766;

/** `m_playerSpeed` (+0x9f4) -> the ball's divisor (win 0x38d3ac-0x38d406) */
function ballSpeedFactor(s: number): number {
  if (s === 0.7) return 1.2405637502670288;
  if (s === 1.1) return 0.8042434453964233;
  if (s === 1.3) return 0.6657692790031433;
  if (s === 1.6) return 0.5409374833106995;
  return 1;
}

/** `stopRotation`, inlined everywhere as +0x728/+0x729 = 0, +0x668 = 0, +0x720 = 0 */
export function stopRotation(p: PlayerState) {
  p.rotRate = 0;
  p.rotating = false;
  p.rotating2 = false;
  p.rotBall = false;
}

/** win 0x38d220 with its flag clear: the cube's (and ball's) 180 degrees per 0.4333 s */
export function runRotateAction(p: PlayerState, mult = 1) {
  if (p.mode !== "cube" && p.mode !== "ball") return;
  if (p.dash) return;
  const dir = (p.gravityFlipped ? -180 : 180) * (p.reversed ? -1 : 1) * (p.sideways ? -1 : 1);
  p.rotating = true;
  p.rotRate = f(f(dir * mult) / f(p.mini ? 0.3333333432674408 : 0.4333333373069763));
}

/** win 0x38d350: the ball's roll, `mult` kept apart in +0x724 */
export function runBallRotation(p: PlayerState, mult = 1) {
  if (p.dash) return;
  p.rotBall = mult !== 1;
  p.rotMult = mult;
  const div = f(f(f(p.mini ? 0.800000011920929 : 1) * f(0.20000000298023224)) * f(ballSpeedFactor(p.rotSpeed ?? 0.9)));
  const dir = (p.gravityFlipped ? -120 : 120) * (p.reversed ? -1 : 1) * (p.sideways ? -1 : 1);
  p.rotRate = f(dir / div);
  p.rotating = true;
}

/** win 0x38d480: the ball's spin after a switch or a ring */
export function runBallRotation2(p: PlayerState) {
  if (p.dash) return;
  p.rotating2 = true;
  const dir = (p.gravityFlipped ? 340 : -340) * (p.reversed ? -1 : 1);
  p.rotRate = f(dir / ((p.mini ? 0.800000011920929 : 1) * 0.8 * ballSpeedFactor(p.rotSpeed ?? 0.9)));
}

/**
 * The rotation starts the jump, ring and pad code share: stop, then the mode's
 * own. `launch` is a jump, ring or pad, which also takes the player off the
 * ground (`m_isOnGround2` +0xa0c: win 0x38bbe1, 0x399205, 0x39f875).
 */
export function spinPlayer(p: PlayerState, mult = 1, launch = true) {
  if (launch) { p.rotGround = false; p.rotLaunched = true; }
  if (p.dash) return;
  stopRotation(p);
  if (p.mode === "ball") runBallRotation(p, mult);
  else runRotateAction(p, mult);
}

/** `boostPlayer` win 0x39fee0, the launch off a ramp: the cube spins backward at half rate */
export function boostRotation(p: PlayerState) {
  p.rotGround = false;
  if (p.dash || p.mode !== "cube") return;
  p.rotating2 = false;
  p.rotBall = false;
  p.rotRate = f((p.gravityFlipped ? 180 : -180) / f(p.mini ? 0.6666666865348816 : 0.8666666746139526));
  p.rotating = true;
}

/** `doReversePlayer` win 0x3985fc-0x39863c: the ball takes its roll afresh, whichever way it now faces */
export function reverseRotation(p: PlayerState) {
  if (p.mode !== "ball" || p.dash) return;
  stopRotation(p);
  runBallRotation(p, 1);
}

/**
 * `rotateGameplay` handing the travel to the gravity axis (win 0x399fee,
 * 0x39a01b-0x39a0b1): off the ground, and a cube not yet turning starts.
 */
export function handOffRotation(p: PlayerState) {
  p.rotGround = false;
  if (p.mode !== "cube" || p.rotating || p.dash) return;
  stopRotation(p);
  runRotateAction(p, 1);
}

/**
 * `hitGround`'s rotation part (win 0x39c438-0x39c584): a landing stops the
 * cube's spin, and the ball takes up its roll.
 */
export function landRotation(p: PlayerState, onSlope: boolean, wasOnSlope: boolean) {
  p.rotGround = true;
  if (p.mode !== "ball") {
    if (p.rotating || wasOnSlope) stopRotation(p);
  } else {
    if (p.rotBall && !onSlope) stopRotation(p);
    if (p.rotating2) stopRotation(p);
    if (!p.rotating && !p.dash) { stopRotation(p); runBallRotation(p, 1); }
    return;
  }
  if (p.mode !== "cube" && p.mode !== "robot" && p.mode !== "spider") return;
  if (onSlope || wasOnSlope) return;
  if (Math.trunc(p.rotation) % 90 !== 0) stopRotation(p);
}

/** win 0x38d100: the quarter turn nearest the rotation, for the cube and ball */
function closestRotation(p: PlayerState, target: number): number {
  if ((p.mode !== "cube" && p.mode !== "ball") || p.dash) return target;
  const r = Math.trunc(p.rotation) % 360;
  let prev = target, next = target;
  if (next > r) while (next > r) { prev = next; next = f(next - 90); }
  else while (r > next) { prev = next; next = f(next + 90); }
  return Math.abs(r - prev) > Math.abs(r - next) ? next : prev;
}

/** win 0x71ef0: the turn from `a` to `b` (radians) along the shorter arc, on half angles */
function slerpAngle(a: number, b: number, t: number): number {
  const c1 = f(Math.cos(f(a * 0.5))), s1 = f(Math.sin(f(a * 0.5)));
  let c2 = f(Math.cos(f(b * 0.5))), s2 = f(Math.sin(f(b * 0.5)));
  let dot = f(f(c2 * c1) + f(s2 * s1));
  if (dot < 0) { dot = -dot; s2 = -s2; c2 = -c2; }
  let w1 = f(1 - t), w2 = t;
  if (f(1 - dot) > 9.999999747378752e-05) {
    const th = f(Math.acos(dot)), sn = f(Math.sin(th));
    w1 = f(f(Math.sin(f(w1 * th))) / sn);
    w2 = f(f(Math.sin(f(t * th))) / sn);
  }
  return f(2 * Math.atan2(f(f(s1 * w1) + f(w2 * s2)), f(f(c1 * w1) + f(w2 * c2))));
}

/** `updateRotation(dt, target)` win 0x391260 */
function easeRotation(p: PlayerState, dt: number, target: number, grounded: boolean, sloped: boolean) {
  if (p.dash) return;
  const flier = p.mode === "ship" || p.mode === "ufo" || p.mode === "wave" || p.mode === "swing";
  let k = f(f(p.rotSpeed ?? 0.9) * f(0.17499999701976776));
  // win 0x3912ae-0x3912dd, 0x391378-0x3913e0: the ship alone is halved
  if (p.mode === "ship") k = f(k * 0.5);
  else if (!flier && p.mode !== "ball" && grounded && !sloped) k = f(k * 3);
  const t = Math.min(dt, f(k * dt));
  p.rotation = f(slerpAngle(f(p.rotation * RAD), f(target * RAD), t) * DEG);
}

/** `updateSlopeRotation(dt)` win 0x390bc0, from the slope collision: toward the ramp's angle (degrees) */
export function turnToSlope(p: PlayerState, dt: number, angle: number) {
  if ((p.mode === "ship" || p.mode === "ufo") && p.rotSlopeApplied) return;
  p.rotSlopeApplied = true;
  easeRotation(p, dt, closestRotation(p, f(p.reversed ? -angle : angle)), !!p.rotGround, true);
}

export interface RotationStep {
  /** this tick's movement of the node, since the last call (+0x9f8, win 0x2386af) */
  dx: number; dy: number; movingGround?: boolean;
  /** `m_isOnSlope` (+0x9b0), `m_wasOnSlope` (+0x9b1) and the slope's angle in degrees (+0x930) */
  onSlope: boolean; wasOnSlope: boolean; slopeAngle: number;
}

/** what the rate turns the node by in one 240 Hz tick (win 0x3911d6-0x391236) */
export function rotationPerTick(p: PlayerState, dt = 0.25): number {
  if (!p.rotRate) return 0;
  const m = p.rotBall && p.mode === "ball" ? p.rotMult ?? 1 : 1;
  return f(f(f(dt / 60) * f(p.rotRate)) * m);
}

/** `PlayerObject::updateRotation(dt)` win 0x391020, `dt` in 60 Hz frames */
export function updateRotation(p: PlayerState, dt: number, st: RotationStep) {
  // `updateJump` win 0x38c42c-0x38c4eb: a fall past 4 a frame is off the ground
  if (p.gravityFlipped ? p.yVel > 216 : p.yVel < -216) p.rotGround = false;
  if (p.dash) return;
  const grounded = !!p.rotGround;
  const sloped = st.onSlope || st.wasOnSlope;
  if (p.mode !== "ball") {
    const flier = p.mode === "ship" || p.mode === "ufo" || p.mode === "wave" || p.mode === "swing";
    if (st.onSlope) {
      // win 0x391069-0x391079: the angle is rounded to a float before the quarter turns
      easeRotation(p, dt, closestRotation(p, f(p.reversed ? -st.slopeAngle : st.slopeAngle)), grounded, sloped);
    } else if (flier) {
      updateShipRotation(p, dt, st);
    } else if (grounded && (p.rotLanded || !(p.gravityFlipped ? p.yVel > 13.5 : p.yVel < -13.5)) && !st.wasOnSlope) {
      stopRotation(p);
      easeRotation(p, dt, closestRotation(p, 0), grounded, sloped);
    } else if ((p.mode === "robot" || p.mode === "spider") && !st.wasOnSlope) {
      easeRotation(p, f(dt * 0.5), 0, grounded, sloped);
    }
  }
  // win 0x3911d6: the rate, per second, over this tick
  if (p.rotRate) p.rotation = f(p.rotation + rotationPerTick(p, dt));
}

/** `updateShipRotation` win 0x390c40: the fliers lean into their path */
function updateShipRotation(p: PlayerState, dt: number, st: RotationStep) {
  if (st.onSlope || p.dash) return;
  let dx = p.sideways ? st.dy : st.dx;
  const dy = p.sideways ? st.dx : -st.dy;
  if (p.reversed) dx = Math.abs(dx);
  if (f(f(dx * dx) + f(dy * dy)) < f(dt * 1.2000000476837158)) return;
  let a = f(Math.atan2(dy, dx));
  let rate = 0.15000000596046448;
  if (p.mode === "ufo") a = f(a * -0.4000000059604645);
  if (p.reversed) a = -a;
  if (p.mode === "ship" && st.movingGround && st.dy < 0 && !p.sideways) {
    a = 0;
    rate *= 0.25;
  }
  if (p.mode === "ufo") {
    rate = 0.07000000029802322;
    a = !!p.reversed === p.gravityFlipped ? Math.max(f(-0.1), a) : Math.min(f(0.1), a);
  } else if (p.mode === "wave") rate = p.mini ? 0.4000000059604645 : 0.25;
  const t = Math.min(dt, f(rate * dt));
  p.rotation = f(slerpAngle(f(p.rotation * RAD), a, t) * DEG);
}
