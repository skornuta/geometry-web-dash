import { test } from "node:test";
import assert from "node:assert/strict";
import { sortBoard } from "../src/gd/boardSort.ts";
import type { BoardPlayer } from "../src/gd/account.ts";

const p = (name: string, stars: number, demons: number, hardestRank: string, completed = 1): BoardPlayer =>
  ({ name, stars, demons, hardestRank, hardest: "x", completed });
const board = [
  p("stars", 90, 0, "Insane"),
  p("demons", 40, 3, "Easy Demon"),
  p("hard", 20, 1, "Extreme Demon"),
  p("new", 2, 0, "Easy"),
];
const names = (l: BoardPlayer[]) => l.map((x) => x.name);

test("the leaderboard orders by stars, by demons, or by the hardest level beaten", () => {
  assert.deepEqual(names(sortBoard(board, "stars")), ["stars", "demons", "hard", "new"]);
  assert.deepEqual(names(sortBoard(board, "demons")), ["demons", "hard", "stars", "new"]);
  assert.deepEqual(names(sortBoard(board, "hardest")), ["hard", "demons", "stars", "new"]);
});

test("ties fall back to stars, and sorting leaves the list it was given alone", () => {
  const tie = [p("b", 10, 1, "Hard Demon"), p("a", 30, 1, "Hard Demon")];
  assert.deepEqual(names(sortBoard(tie, "hardest")), ["a", "b"]);
  assert.deepEqual(names(tie), ["b", "a"]);
});
