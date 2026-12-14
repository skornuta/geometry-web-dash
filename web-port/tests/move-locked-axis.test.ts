// A move's own distance on a locked axis, from GD 2.2081 (win):
// `GJEffectManager::createMoveCommand` 0x25c700 keeps one flag per axis that
// is set by either lock, to the player or to the camera (0x25c8c5-0x25c8eb),
// and `GroupCommandObject2::step` 0x257900 skips that axis' eased share when
// it is set (0x257aee for x, 0x257aa7 for y). The lock alone moves the axis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, groupState, moveWithCamera, updateTriggers } from "../src/gd/triggers.ts";

const DT = 1 / 240;
function run(extra: string, each?: (rt: ReturnType<typeof createRuntime>) => void) {
  const level = parseLevelString("kS38,|;" + `1,901,2,10,3,0,51,5,28,300,29,300,10,1${extra};`);
  const list = buildTriggers(level);
  const rt = createRuntime(level);
  // the player stands still at x 1000, so a lock to the player adds nothing
  for (let i = 0; i < 300; i++) { updateTriggers(rt, list, 1000, DT, 0); each?.(rt); }
  return groupState(rt, 5);
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} vs ${b}`);

test("an unlocked move travels its whole distance on both axes", () => {
  const s = run("");
  near(s.dx, 300); near(s.dy, 300);
});

test("lock to player x leaves the move's own x distance out", () => {
  const s = run(",58,1");
  near(s.dx, 0); near(s.dy, 300);
});

test("lock to camera y leaves the move's own y distance out, and the camera carries it", () => {
  const still = run(",142,1,144,-1");
  near(still.dx, 300); near(still.dy, 0);
  // the camera rises 0.5 a step: the group goes the other way by the modifier
  const s = run(",142,1,144,-1", (rt) => moveWithCamera(rt, 0, 0.5));
  near(s.dx, 300);
  assert.ok(s.dy < -100, `carried against the camera: ${s.dy}`);
});

test("both camera locks: nothing of the move's own distance is applied", () => {
  const s = run(",141,1,142,1");
  near(s.dx, 0); near(s.dy, 0);
});
