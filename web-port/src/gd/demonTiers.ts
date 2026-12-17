// Demon tiers from the Geometry Dash Demon Ladder, the community's 1-35 scale
// that the Demons In Between mod reads. The leaderboard uses them to tell two
// demons of the same official difficulty apart.
//
// The source is the sheet that mod downloads (its `DemonsInBetween.cpp`): one
// CSV with the columns ID, Level name, Creator, Song name, Official Difficulty,
// Tier, Enjoyment. Its ids 1, 2 and 3 are the three main-level demons
// (Clubstep, Theory of Everything 2, Deadlocked), as the mod maps them.

export const GDDL_SHEET =
  "https://docs.google.com/spreadsheets/d/1qKlWKpDkOpU1ZF6V6xGfutDY2NvcA8MNPnsv6GBkKPQ/gviz/tq?tqx=out:csv&sheet=GDDL";

/** the sheet's ids for the main levels' demons, as the server's level keys */
const MAIN_DEMONS: Record<number, string> = { 1: "m14", 2: "m18", 3: "m20" };

/** level key ("o<online id>" or "m<main level>") to tier */
export type DemonTiers = ReadonlyMap<string, number>;

/** the sheet's rows as tiers; rows without an id or a tier are left out */
export function parseGddl(csv: string): Map<string, number> {
  const out = new Map<string, number>();
  const lines = csv.split(/\r?\n/);
  const cells = (line: string) => line.replace(/^"|"$/g, "").split('","');
  const head = cells(lines[0] ?? "");
  const idAt = head.indexOf("ID"), tierAt = head.indexOf("Tier");
  if (idAt < 0 || tierAt < 0) return out;
  for (let i = 1; i < lines.length; i++) {
    const c = cells(lines[i]);
    // (the tier is counted from the row's end, so a comma inside a name cannot shift it)
    const id = Number(c[idAt]), tier = Number(c[c.length - (head.length - tierAt)]);
    if (!Number.isInteger(id) || id <= 0 || !(tier > 0) || !Number.isFinite(tier)) continue;
    out.set(MAIN_DEMONS[id] ?? `o${id}`, tier);
  }
  return out;
}

const CACHE = "gd-web-demon-tiers";
const DAY = 24 * 3600 * 1000;
let loaded: Promise<DemonTiers> | null = null;

/** the tiers, fetched once a day and kept in this browser; an empty map when the sheet cannot be reached */
export function loadDemonTiers(now = Date.now()): Promise<DemonTiers> {
  return loaded ??= (async () => {
    let old: Map<string, number> | null = null;
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE) ?? "null") as { at: number; tiers: [string, number][] } | null;
      if (raw && Array.isArray(raw.tiers)) {
        old = new Map(raw.tiers);
        if (now - raw.at < DAY) return old;
      }
    } catch { /* no cache */ }
    try {
      const res = await fetch(GDDL_SHEET);
      if (!res.ok) throw new Error(String(res.status));
      const tiers = parseGddl(await res.text());
      if (!tiers.size) throw new Error("empty sheet");
      try { localStorage.setItem(CACHE, JSON.stringify({ at: now, tiers: [...tiers] })); } catch { /* storage full or off */ }
      return tiers;
    } catch {
      loaded = null; // asked again the next time the board opens
      return old ?? new Map<string, number>();
    }
  })();
}

/** the tier as the board shows it: "Tier 12" */
export const tierLabel = (tier: number) => `Tier ${Math.round(tier)}`;
