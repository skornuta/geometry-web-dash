// Mana orbs (src/gd/currency.ts), from getBaseCurrencyForLevel / awardCurrencyForLevel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mainLevelOrbs, onlineLevelOrbs, orbReward, orbsAt } from "../src/gd/currency.ts";

test("a level's worth: the star table online, 20 per star plus 20 for main levels, 400 for the main demons", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(onlineLevelOrbs), [0, 0, 40, 60, 100, 140, 180, 220, 280, 340, 400]);
  assert.equal(mainLevelOrbs(1, 1), 40);
  assert.equal(mainLevelOrbs(10, 10), 220);
  assert.equal(mainLevelOrbs(14, 14), 400);
  assert.equal(mainLevelOrbs(20, 15), 400);
});

test("orbs follow the best percentage, and a completion adds a quarter", () => {
  assert.equal(orbsAt(400, 48), 192);
  assert.equal(orbsAt(400, 100), 500);
  assert.equal(orbReward(400, 0, 48), 192);
  assert.equal(orbReward(400, 48, 60), 48);
  assert.equal(orbReward(400, 60, 100), 260);
  assert.equal(orbReward(400, 60, 60), 0);
  assert.equal(orbReward(400, 60, 30), 0);
  assert.equal(orbReward(0, 0, 100), 0);
});
