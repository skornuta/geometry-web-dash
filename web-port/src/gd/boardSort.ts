// The leaderboard's orders. The server lists players by stars; the screen can
// also rank them by demons beaten or by the hardest level they have beaten.
import type { BoardPlayer } from "./account.ts";

export type BoardSort = "stars" | "demons" | "hardest";

/** the server's words for a level's difficulty, easiest first (proxy/accounts.js `RANK_NAMES`) */
export const HARDEST_ORDER = ["", "Auto", "Easy", "Normal", "Hard", "Harder", "Insane",
  "Easy Demon", "Medium Demon", "Hard Demon", "Insane Demon", "Extreme Demon"];

/** the difficulty first, then the ladder tier of the hardest demon at it (`rateBoard`) */
const hardest = (p: BoardPlayer) => Math.max(0, HARDEST_ORDER.indexOf(p.hardestRank)) + Math.min(0.99, (p.hardestTier ?? 0) / 100);

/**
 * Give each player the ladder tier of their hardest demon: of the demons beaten
 * at their highest difficulty, the one with the highest tier becomes the level
 * the board names. A player whose demons the ladder does not know is unchanged.
 */
export function rateBoard(players: readonly BoardPlayer[], tiers: ReadonlyMap<string, number>): BoardPlayer[] {
  return players.map((p) => {
    let best: { name: string; tier: number } | null = null;
    for (const d of p.topDemons ?? []) {
      const t = tiers.get(d.key);
      if (t !== undefined && (!best || t > best.tier)) best = { name: d.name, tier: t };
    }
    return best ? { ...p, hardest: best.name || p.hardest, hardestTier: best.tier } : p;
  });
}

/** a new list in the given order; ties fall back to stars, then demons, then levels completed, then the name */
export function sortBoard(players: readonly BoardPlayer[], by: BoardSort): BoardPlayer[] {
  const first = (p: BoardPlayer) => (by === "stars" ? p.stars : by === "demons" ? p.demons : hardest(p));
  return [...players].sort((a, b) =>
    first(b) - first(a) || b.stars - a.stars || b.demons - a.demons || hardest(b) - hardest(a)
    || b.completed - a.completed || a.name.localeCompare(b.name));
}
