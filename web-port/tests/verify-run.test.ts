// The run verifier (src/game/verifyRun.ts): a score is what the inputs really reach.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { CollisionWorld } from "../src/game/collision.ts";
import { replayRun, type RunEvent } from "../src/game/verifyRun.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";
import { createSim, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";

async function load(body: string) {
  const level = await parseLevelString(`kS38,|;${body}1,1,2,3000,3,-1000;`);
  return { level, world: new CollisionWorld(level, () => ({ w: 30, h: 30 }), movableGroups(buildTriggers(level))) };
}
const SPIKE = "1,8,2,600,3,15;";

test("an empty level completes with no inputs", async () => {
  const { level, world } = await load("");
  const r = replayRun(level, world, [], 240 * 60);
  assert.deepEqual([r.percent, r.completed], [100, true]);
});

test("a run that walks into the spike gets the percentage of the spike, whatever it claims", async () => {
  const { level, world } = await load(SPIKE);
  const r = replayRun(level, world, [], 240 * 60);
  assert.equal(r.completed, false);
  assert.ok(r.percent > 5 && r.percent < 40, `${r.percent}`);
});

test("the same inputs always give the same result, and a jump at the right step clears the spike", async () => {
  const { level, world } = await load(SPIKE);
  const died = replayRun(level, world, [], 240 * 60);
  // press a little before the step the run died on, wherever that is
  let cleared: RunEvent[] | null = null;
  for (let back = 10; back <= 80 && !cleared; back += 5) {
    const at = died.steps - back;
    // a click as the game records it: the press, the button held, then let go
    const events = [{ step: at, press: true }, { step: at, hold: true }, { step: at + 12, hold: false }];
    if (replayRun(level, world, events, 240 * 60).completed) cleared = events;
  }
  assert.ok(cleared, "some jump clears it");
  assert.deepEqual(replayRun(level, world, cleared!, 240 * 60), replayRun(level, world, cleared!, 240 * 60));
  assert.equal(replayRun(level, world, cleared!, 240 * 60).percent, 100);
});

test("the step budget is a hard stop: a run cut short is not a completion", async () => {
  const { level, world } = await load("");
  const r = replayRun(level, world, [], 100);
  assert.deepEqual([r.completed, r.steps], [false, 100]);
  assert.ok(r.percent < 100);
});

test("a level's stars and difficulty are read from the level server's own answer", async () => {
  const { metaFromDownload } = await import("../proxy/glue.ts");
  const answer = (pairs: Record<number, string>) => Object.entries(pairs).map(([k, v]) => `${k}:${v}`).join(":") + "#hash#hash";
  assert.deepEqual(metaFromDownload(answer({ 1: "7", 2: "Some Level", 4: "H4sIAAAA", 18: "10", 17: "1", 43: "6" }), 7),
    { kind: "online", id: 7, name: "Some Level", stars: 10, rank: 14, data: "H4sIAAAA", coinsCount: false });
  assert.equal(metaFromDownload(answer({ 2: "x", 4: "d", 18: "10", 17: "1", 43: "3" }), 1)!.rank, 10);
  assert.equal(metaFromDownload(answer({ 2: "x", 4: "d", 18: "6" }), 1)!.rank, 6);
  assert.equal(metaFromDownload(answer({ 2: "x", 4: "d" }), 1)!.rank, 0, "unrated");
  assert.equal(metaFromDownload("-1", 1), null);
  assert.equal(metaFromDownload(answer({ 2: "no data" }), 1), null);
});

test("a random trigger replays from the run's seed", async () => {
  const { level, world } = await load("1,1912,2,300,3,15,10,50,51,1,71,2;1,1049,2,2900,3,500,57,1,62,1,51,3;1,8,2,900,3,15,57,3;");
  const ends = new Set<number>();
  for (let seed = 1; seed < 2 ** 31; seed += 178956970) {
    const r = replayRun(level, world, [], 240 * 60, 0, Infinity, seed);
    assert.deepEqual(replayRun(level, world, [], 240 * 60, 0, Infinity, seed), r);
    ends.add(r.percent);
  }
  assert.deepEqual([...ends].sort((a, b) => a - b).length, 2);
  assert.ok(ends.has(100));
  for (let i = 0; i < 6; i++) {
    const live = createSim(0, SPEEDS[1], level);
    live.triggers!.rt.rng = (live.triggers!.rt.rng + i * 715827883) | 0;
    const seed = live.triggers!.rt.rng;
    while (!live.dead && !live.ended) simStep(live, world, STEP, false);
    assert.equal(replayRun(level, world, [], 240 * 60, 0, Infinity, seed).steps, live.steps);
  }
});
