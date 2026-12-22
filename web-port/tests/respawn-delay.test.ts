// `PlayLayer::destroyPlayer` (win 0x3b411e-0x3b46fa): how long a death lasts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { respawnWait } from "../src/gd/levelEnd.ts";

test("a death lasts 1 s, an Options trigger can only lengthen it, a new best holds 1.4 s", () => {
  assert.equal(respawnWait(), 1);
  assert.equal(respawnWait(0.5), 1);
  assert.equal(respawnWait(2.5), 2.5);
  assert.equal(respawnWait(0, true), 1.4);
  assert.equal(respawnWait(1.2, true), 1.4);
  assert.equal(respawnWait(3, true), 3);
});
