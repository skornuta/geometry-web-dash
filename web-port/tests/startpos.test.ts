// StartPos (object 31), from GD 2.2081 (win):
// - `PlayLayer::addObject` 0x3ae46b-0x3ae522 keeps one: disabled ones (kA21) are
//   skipped; a candidate wins on a higher target order (kA19), or at the same order
//   or above when it is further right (further left with Reverse, kA20).
// - `GJBaseGameLayer::loadStartPosObject` 0x235760 plays the level's triggers
//   forward to its x without the player (`loadUpToPosition` 0x235900, 1/60 s steps),
//   puts the player on it, then applies its own settings (`setupLevelStart` 0x212220).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { chosenStartPos, createSim, resetSim, startPositions } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";
import { groupState, resolveColor } from "../src/gd/triggers.ts";

const lvl = (body: string) => parseLevelString(`kS38,|;${body}1,1,2,9000,3,-1000;`);

test("a StartPos keeps its inline level settings", async () => {
  const level = await lvl("1,31,2,900,3,105,kA2,1,kA3,1,kA4,3,kA11,1;");
  const [sp] = startPositions(level);
  assert.deepEqual([sp.x, sp.y], [900, 105]);
  assert.equal(sp.settings.mode, 1);
  assert.equal(sp.settings.mini, true);
  assert.equal(sp.settings.speed, 3);
  assert.equal(sp.settings.flipped, true);
});

test("the furthest enabled StartPos is the one a level starts from", async () => {
  const level = await lvl("1,31,2,600,3,15;1,31,2,2400,3,15;1,31,2,1500,3,15;1,31,2,3000,3,15,kA21,1;");
  assert.equal(chosenStartPos(level)?.x, 2400, "the disabled one at 3000 is skipped");
  assert.deepEqual(startPositions(level).map((p) => p.x), [600, 1500, 2400]);
});

test("a higher target order beats a further position", async () => {
  const level = await lvl("1,31,2,600,3,15,kA19,2;1,31,2,2400,3,15;");
  assert.equal(chosenStartPos(level)?.x, 600);
  assert.equal(chosenStartPos(await lvl("1,1,2,300,3,15;")), undefined);
});

test("starting on a StartPos puts the player there with its settings", async () => {
  const level = await lvl("1,31,2,1200,3,195,kA2,1,kA4,2,kA11,1;");
  const s = createSim(0, SPEEDS[1], level, chosenStartPos(level));
  assert.deepEqual([s.player.x, s.player.y, s.player.yVel], [1200, 195, 0]);
  assert.equal(s.player.mode, "ship");
  assert.equal(s.player.gravityFlipped, true);
  assert.equal(s.run.speed, SPEEDS[2]);
});

test("triggers behind the StartPos have run; the ones ahead have not", async () => {
  // a move trigger (group 5 by +100 x, instant) and a colour trigger behind; another move ahead
  const level = await lvl(
    "1,1,2,300,3,300,57,5;1,901,2,450,3,15,51,5,28,100,29,0,10,0;"
    + "1,899,2,600,3,15,23,7,7,255,8,0,9,0,10,0;"
    + "1,1,2,300,3,400,57,6;1,901,2,2000,3,15,51,6,28,100,29,0,10,0;"
    + "1,31,2,1500,3,15;");
  const s = createSim(0, SPEEDS[1], level, chosenStartPos(level));
  const rt = s.triggers!.rt;
  assert.equal(groupState(rt, 5).dx, 100, "the move behind the start has finished");
  assert.equal(groupState(rt, 6).dx, 0, "the move ahead has not fired");
  const c = resolveColor(rt, 7);
  assert.deepEqual([c.r, c.g, c.b], [255, 0, 0]);
  // a restart lands in the same state
  resetSim(s, 0, SPEEDS[1], chosenStartPos(level));
  assert.equal(groupState(s.triggers!.rt, 5).dx, 100);
  assert.equal(s.player.x, 1500);
});

test("the trigger timeline follows the speed portals on the way", async () => {
  // a 2 s move fired at x 300; the start is 1 s of 1x running later unless a 4x portal shortens it
  const body = (portal: string) => `1,1,2,90,3,300,57,5;1,901,2,300,3,15,51,5,28,100,29,0,10,2;${portal}1,31,2,${300 + SPEEDS[1]},3,15;`;
  const plain = await lvl(body(""));
  const a = createSim(0, SPEEDS[1], plain, chosenStartPos(plain));
  assert.ok(Math.abs(groupState(a.triggers!.rt, 5).dx - 50) < 1, `half way after 1 s: ${groupState(a.triggers!.rt, 5).dx}`);
  const fast = await lvl(body("1,1334,2,300,3,15;"));
  const b = createSim(0, SPEEDS[1], fast, chosenStartPos(fast));
  const want = 100 * (SPEEDS[1] / SPEEDS[4]) / 2;
  assert.ok(Math.abs(groupState(b.triggers!.rt, 5).dx - want) < 1, `less far at 4x: ${groupState(b.triggers!.rt, 5).dx} vs ${want}`);
});

test("the switcher's list also holds disabled start positions; the level's own start never does", async () => {
  const level = await lvl("1,31,2,600,3,105,kA21,1;1,31,2,1500,3,105,kA21,1;");
  assert.deepEqual(startPositions(level).map((p) => p.x), []);
  assert.deepEqual(startPositions(level, true).map((p) => p.x), [600, 1500]);
  assert.equal(chosenStartPos(level), undefined);
});

test("Reset Camera clears the visible camera locks as well as the flight band lock", async () => {
  const body = "1,1,2,150,3,600,57,304;1,1914,2,100,3,0,71,304,101,1;1,1914,2,200,3,0,71,304,101,2;";
  for (const reset of [0, 1]) {
    const level = lvl(body + `1,31,2,600,3,165,kA35,${reset};`);
    const rt = createSim(0, SPEEDS[1], level, chosenStartPos(level)).triggers!.rt;
    assert.equal(!!rt.viewStatic, !reset);
    assert.equal(!!rt.viewStaticOther, !reset);
    if (reset) assert.equal(rt.cameraStatic, null);
  }
});
