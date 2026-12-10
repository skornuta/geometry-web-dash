// Mana orbs. `GameStatsManager::getBaseCurrencyForLevel` (win 0x1e0480) gives a
// level its worth, and `awardCurrencyForLevel` (0x1e0960) pays it out as the
// best percentage goes up.

/** online levels, by stars (the jump table at 0x1e06ec: 1 star and unrated are 0) */
const BY_STARS = [0, 0, 40, 60, 100, 140, 180, 220, 280, 340, 400];

/** a main level's worth (0x1e069d): 400 for the three demons, else 20 per star above zero, plus 20 */
export function mainLevelOrbs(level: number, stars: number): number {
  return level === 14 || level === 18 || level === 20 ? 400 : (stars + 1) * 20;
}
export function onlineLevelOrbs(stars: number): number {
  return BY_STARS[Math.max(0, Math.min(10, Math.floor(stars)))] ?? 0;
}

/**
 * Orbs held at `percent` (0x1e0b51-0x1e0ba8): floor(base * percent / 100),
 * and a completion adds a quarter of the base on top.
 */
export function orbsAt(base: number, percent: number): number {
  const p = Math.max(0, Math.min(100, Math.floor(percent)));
  const part = Math.floor(Math.fround(Math.fround(p / 100) * base));
  return p === 100 ? Math.trunc(base * 0.25 + part) : part;
}

/** what going from `from` percent to `to` pays; nothing unless it went up (0x1e0b3a) */
export function orbReward(base: number, from: number, to: number): number {
  if (!(base > 0) || Math.floor(to) <= Math.floor(from)) return 0;
  return Math.max(0, orbsAt(base, to) - orbsAt(base, from));
}

const KEY = "gd-web-currency";
interface Stored { orbs: number; paid: Record<string, number> }
function read(): Stored {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (v && typeof v === "object") return { orbs: Math.max(0, Math.floor(v.orbs ?? 0)), paid: v.paid && typeof v.paid === "object" ? v.paid : {} };
  } catch { /* unreadable: start empty */ }
  return { orbs: 0, paid: {} };
}

export function totalOrbs(): number { return read().orbs; }

/**
 * Pay a level's orbs up to `percent` and remember how far it has been paid
 * (the game keeps that per level too), so a level never pays the same stretch
 * twice. Returns what was paid now. `key` is "m<n>" for a main level, "o<id>"
 * for an online one.
 */
export function awardOrbs(key: string, base: number, percent: number): number {
  const s = read();
  const from = s.paid[key] ?? 0;
  const reward = orbReward(base, from, percent);
  if (reward <= 0) return 0;
  s.orbs += reward;
  s.paid[key] = Math.floor(percent);
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or disabled */ }
  return reward;
}
