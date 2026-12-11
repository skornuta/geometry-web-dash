// Move triggers that lock to the camera (keys 141 and 142): `prepareMoveActions`
// (win 0x25f64b-0x25f710) adds the camera's movement times the modifier
// (keys 143 / 144), tests the player lock first, and rounds the y share to float32.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, groupState, moveWithCamera, updateTriggers } from "../src/gd/triggers.ts";

function moveLevel(props: Record<number, string>): Level {
  return {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0,
    lineColorChannel: 0, rawHeader: "",
    objects: [{ id: 901, x: 100, y: 0, props: new Map(Object.entries(props).map(([k, v]) => [Number(k), v])) }],
  } as unknown as Level;
}

function fired(props: Record<number, string>) {
  const level = moveLevel({ 51: "5", 28: "0", 29: "0", 10: "2", ...props });
  const rt = createRuntime(level);
  const triggers = buildTriggers(level);
  updateTriggers(rt, triggers, 100, 0, 0);
  return { rt, triggers };
}

test("keys 141 and 142 carry the group by the camera's movement while the move runs", () => {
  const { rt, triggers } = fired({ 141: "1", 142: "1" });
  moveWithCamera(rt, 40, -12);
  assert.equal(groupState(rt, 5).dx, 40);
  assert.equal(groupState(rt, 5).dy, -12);
  updateTriggers(rt, triggers, 100, 3, 0); // the move ends
  moveWithCamera(rt, 40, -12);
  assert.equal(groupState(rt, 5).dx, 40, "an ended move no longer follows");
});

test("the modifiers scale the camera's movement, and y is rounded to float32", () => {
  const { rt } = fired({ 141: "1", 142: "1", 143: "0.5", 144: "0.1" });
  moveWithCamera(rt, 10, 10);
  assert.equal(groupState(rt, 5).dx, 5);
  assert.equal(groupState(rt, 5).dy, Math.fround(0.1 * 10));
});

test("a player lock on the same axis wins over the camera lock", () => {
  const { rt } = fired({ 58: "1", 141: "1", 142: "1" });
  moveWithCamera(rt, 30, 30);
  assert.equal(groupState(rt, 5).dx, 0, "x follows the player only");
  assert.equal(groupState(rt, 5).dy, 30, "y, not player-locked, follows the camera");
});

test("without the keys the camera's movement does nothing", () => {
  const { rt } = fired({});
  moveWithCamera(rt, 30, 30);
  assert.equal(groupState(rt, 5).dx, 0);
  assert.equal(groupState(rt, 5).dy, 0);
});
