// Replays a recorded run in the simulation and reports how far it really got.
//
// This is what makes a leaderboard score trustworthy: the page sends only the
// inputs (which 240 Hz step each press and each change of the held button fell
// on), and the server runs them through the same `simStep` the game uses. A
// run made with altered physics (noclip, a jump hack, a moved hitbox) does not
// survive here, because this simulation has none of that.
//
// What it cannot see is how fast the run was played: the steps are the same
// whether they took one minute or ten. Slowed-down play has to be refused by
// the page that recorded it.

import type { Level } from "../gd/level.ts";
import { LEVEL_TIMESTAMP, levelTimestamp, progressPercent } from "../gd/levelEnd.ts";
import { SPEEDS } from "../gd/physics.ts";
import type { CollisionWorld } from "./collision.ts";
import { createSim, simPress, simStep, STEP } from "./sim.ts";

/** one input of a run: a press, or the held button changing, on physics step `step` */
export interface RunEvent { step: number; press?: boolean; hold?: boolean }

export interface RunResult {
  /** 100 for a completion, else the whole percentage reached (at most 99) */
  percent: number;
  completed: boolean;
  /** steps actually simulated */
  steps: number;
  /** coins picked up, counted only for a completion (the game keeps them only then) */
  coins: number;
}

/** thrown when a replay runs past its deadline; the run is left waiting, not judged */
export class ReplayTooLong extends Error {
  constructor() { super("the replay took too long"); this.name = "ReplayTooLong"; }
}

/**
 * Play `events` from the start of the level for at most `steps` steps.
 * `mainLevel` is the main level's number (its progress may run on a clock).
 * `deadline` (a `performance.now()` time) stops a replay that runs past it.
 */
export function replayRun(level: Level, world: CollisionWorld, events: readonly RunEvent[], steps: number, mainLevel = 0, deadline = Infinity, seed?: number): RunResult {
  const s = createSim(0, SPEEDS[1], level);
  if (seed !== undefined && s.triggers) s.triggers.rt.rng = seed | 0;
  const length = s.levelLength;
  const timestamp = levelTimestamp(level, LEVEL_TIMESTAMP.get(mainLevel));
  let holding = false, at = 0, best = 0;
  while (s.steps < steps && !s.dead && !s.ended) {
    // the inputs made on this step, before it runs — as the game applies them
    while (at < events.length && events[at].step <= s.steps) {
      const e = events[at++];
      if (e.step !== s.steps) continue;
      if (e.press) simPress(s, world);
      if (e.hold !== undefined) holding = e.hold;
    }
    simStep(s, world, STEP, holding);
    if ((s.steps & 1023) === 0 && performance.now() > deadline) throw new ReplayTooLong();
    if (!s.dead) best = Math.max(best, progressPercent(s.player.x, length, s.steps, timestamp));
  }
  const completed = s.ended && !s.dead;
  return { percent: completed ? 100 : Math.min(99, Math.max(0, Math.floor(best))), completed, steps: s.steps, coins: completed ? s.run.coins : 0 };
}
