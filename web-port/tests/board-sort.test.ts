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

test("two players at the same demon difficulty are ordered by the ladder tier of their hardest", async () => {
  const { rateBoard } = await import("../src/gd/boardSort.ts");
  const { parseGddl, tierLabel } = await import("../src/gd/demonTiers.ts");
  const tiers = parseGddl([
    '"ID","Level name","Creator","Song name","Official Difficulty","Tier","Enjoyment"',
    '"1","Clubstep","RobTop","Clubstep","Official","2.84","6.55"',
    '"100","Soft","a","s","Medium Demon","6.2","5"',
    '"200","Rough","b","s","Medium Demon","9.7","5"',
    '"300","Unrated","c","s","Medium Demon","","5"',
  ].join("\n"));
  assert.equal(tiers.get("m14"), 2.84);
  assert.equal(tiers.get("o200"), 9.7);
  assert.equal(tiers.has("o300"), false);
  // "soft" has more stars, which used to settle the tie; "rough" beat the harder medium demon
  const list: BoardPlayer[] = [
    { ...p("soft", 90, 2, "Medium Demon"), topDemons: [{ key: "o100", name: "Soft" }, { key: "o300", name: "Unrated" }] },
    { ...p("rough", 30, 2, "Medium Demon"), topDemons: [{ key: "o100", name: "Soft" }, { key: "o200", name: "Rough" }] },
    { ...p("hard", 10, 1, "Hard Demon"), topDemons: [{ key: "o999", name: "Unknown" }] },
  ];
  const rated = sortBoard(rateBoard(list, tiers), "hardest");
  assert.deepEqual(names(rated), ["hard", "rough", "soft"]);
  assert.equal(rated[1].hardest, "Rough");
  assert.equal(tierLabel(rated[1].hardestTier!), "Tier 10");
  assert.equal(rated[0].hardestTier, undefined);
  // without tiers the board is as it was
  assert.deepEqual(names(sortBoard(list, "hardest")), ["hard", "soft", "rough"]);
});
