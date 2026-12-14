// The leaderboard's orders. The server lists players by stars; the screen can
// also rank them by demons beaten or by the hardest level they have beaten.
import type { BoardPlayer } from "./account.ts";

export type BoardSort = "stars" | "demons" | "hardest";

/** the server's words for a level's difficulty, easiest first (proxy/accounts.js `RANK_NAMES`) */
export const HARDEST_ORDER = ["", "Auto", "Easy", "Normal", "Hard", "Harder", "Insane",
  "Easy Demon", "Medium Demon", "Hard Demon", "Insane Demon", "Extreme Demon"];

const hardest = (p: BoardPlayer) => Math.max(0, HARDEST_ORDER.indexOf(p.hardestRank));

/** a new list in the given order; ties fall back to stars, then demons, then levels completed, then the name */
export function sortBoard(players: readonly BoardPlayer[], by: BoardSort): BoardPlayer[] {
  const first = (p: BoardPlayer) => (by === "stars" ? p.stars : by === "demons" ? p.demons : hardest(p));
  return [...players].sort((a, b) =>
    first(b) - first(a) || b.stars - a.stars || b.demons - a.demons || hardest(b) - hardest(a)
    || b.completed - a.completed || a.name.localeCompare(b.name));
}
