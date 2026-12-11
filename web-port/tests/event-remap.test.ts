// An Event trigger (3604) spawned under a remap keeps a copy of it, and its
// listener spawns group 51 through that remap (`triggerObject` win 0x4b88c0
// -> `activateEventTrigger` 0x232110, the copy at 0x2322f8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Level } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, updateTriggers, gameEvent, groupState } from "../src/gd/triggers.ts";

const obj = (id: number, x: number, props: Record<number, string>) =>
  ({ id, x, y: 0, props: new Map(Object.entries(props).map(([k, v]) => [Number(k), v])) });

test("an event listener spawns its group through the remap its trigger was spawned with", () => {
  const level = {
    colors: new Map(), bgColorChannel: 0, groundColorChannel: 0, lineColorChannel: 0, rawHeader: "",
    objects: [
      obj(1268, 50, { 51: "10", 442: "98.99" }),
      obj(3604, 300, { 57: "10", 62: "1", 87: "1", 51: "5", 430: "1" }),
      obj(1049, 300, { 57: "5", 62: "1", 87: "1", 51: "98", 56: "0" }),
      obj(1, 900, { 57: "98.99" }),
    ],
  } as unknown as Level;
  const rt = createRuntime(level);
  const list = buildTriggers(level);
  updateTriggers(rt, list, 100, 0, 0);
  gameEvent(rt, 1);
  updateTriggers(rt, list, 101, 0, 1 / 240);
  assert.equal(groupState(rt, 99).enabled, false, "the toggle acted on the remapped target");
  assert.equal(groupState(rt, 98).enabled, true, "not on its own target");
});
