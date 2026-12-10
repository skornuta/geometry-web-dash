// Move trigger (901) "target" mode, from GD 2.2081 (win), `triggerMoveCommand`
// 0x21ec51-0x21ed43:
// - the point that is moved is key 395's group, or the moved group (key 51) when
//   there is none (0x21ec67-0x21ec79);
// - a group stands for one object: its parent, else its only member (0x224520);
//   with 2.2 changes a group of several with no parent gives a random member
//   (0x224590), otherwise none — and none on either side is no offset (0x21ed32);
// - key 138 makes the target player 1 (0x21ec93 -> 0x21ecdc).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLevelString } from "../src/gd/level.ts";
import { buildTriggers, createRuntime, groupState, updateTriggers } from "../src/gd/triggers.ts";

/** the test level: everything up to x 100 fires with the player at (100, 45); returns group 5's offset */
async function moved(body: string, header = "kS38,|") {
  const level = await parseLevelString(`${header};${body}`);
  const list = buildTriggers(level), rt = createRuntime(level);
  updateTriggers(rt, list, 100, 1 / 240, 45);
  const s = groupState(rt, 5);
  return [s.dx, s.dy];
}

test("without key 395 the moved group's own object is taken to the target", async () => {
  // group 5 is one block at (300, 15); the target, group 9, is at (500, 75)
  assert.deepEqual(await moved("1,901,2,10,3,0,51,5,71,9,100,1;1,1,2,300,3,15,57,5;1,1,2,500,3,75,57,9;"), [200, 60]);
});

test("a target group of several objects uses its parent, not the middle of the group", async () => {
  const body = "1,901,2,10,3,0,51,5,71,9,100,1;1,1,2,300,3,15,57,5;1,1,2,500,3,75,57,9,274,9;1,1,2,900,3,475,57,9;";
  assert.deepEqual(await moved(body), [200, 60]);
});

test("several objects and no parent: no move without 2.2 changes, one of the members with them", async () => {
  const body = "1,901,2,10,3,0,51,5,71,9,100,1;1,1,2,300,3,15,57,5;1,1,2,500,3,75,57,9;1,1,2,900,3,475,57,9;";
  assert.deepEqual(await moved(body), [0, 0]);
  const got = await moved(body, "kA40,1,kS38,|");
  assert.ok(got.join() === "200,60" || got.join() === "600,460", `onto one of the two members: ${got}`);
});

test("key 138 moves the object onto player 1", async () => {
  assert.deepEqual(await moved("1,901,2,10,3,0,51,5,138,1,100,1;1,1,2,300,3,15,57,5;"), [-200, 30]);
});

test("a target that does not exist is no move", async () => {
  assert.deepEqual(await moved("1,901,2,10,3,0,51,5,71,9,100,1,28,40,29,40;1,1,2,300,3,15,57,5;"), [0, 0]);
});
