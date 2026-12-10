// What the game records of an attempt is what the verifier replays (gd/account.ts + game/verifyRun.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { createSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import { replayRun } from "../src/game/verifyRun.ts";
import { RunRecorder } from "../src/gd/account.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";

test("an attempt played live and its recording replayed end in the same place", async () => {
  // three spikes, so the run needs three well-placed clicks
  const level = await parseLevelString("kS38,|;1,8,2,600,3,15;1,8,2,1200,3,15;1,8,2,1800,3,15;1,1,2,3000,3,-1000;");
  const world = new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level)));
  // play it the way the scene does: a press between steps, the held state sampled each step
  const play = (clicks: number[]) => {
    const s = createSim(0, SPEEDS[1], level), log = new RunRecorder();
    let holding = false;
    while (!s.dead && !s.ended && s.steps < 240 * 60) {
      if (clicks.includes(s.steps)) { log.press(s.steps); simPress(s, world); holding = true; }
      if (clicks.includes(s.steps - 10)) holding = false;
      log.hold(s.steps, holding);
      simStep(s, world, STEP, holding);
    }
    return { s, log };
  };
  // find clicks that clear all three by trying each spike in turn
  const clicks: number[] = [];
  for (let spike = 0; spike < 3; spike++) {
    const died = play(clicks).s.steps;
    let found = false;
    for (let back = 10; back <= 80 && !found; back += 5) {
      const r = play([...clicks, died - back]);
      if (r.s.steps > died + 20 || r.s.ended) { clicks.push(died - back); found = true; }
    }
    assert.ok(found, `a click clears spike ${spike + 1}`);
  }
  const live = play(clicks);
  assert.equal(live.s.ended && !live.s.dead, true, "the live run completes");
  assert.deepEqual(replayRun(level, world, live.log.events, live.s.steps), { percent: 100, completed: true, steps: live.s.steps, coins: 0 });
  // and a failed attempt replays to the same step it died on
  const failed = play(clicks.slice(0, 2));
  const replayed = replayRun(level, world, failed.log.events, 240 * 60);
  assert.equal(replayed.completed, false);
  assert.equal(replayed.steps, failed.s.steps);
});
