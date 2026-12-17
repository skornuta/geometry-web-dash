// The Account screen's Save and Load (`AccountLayer::onBackup` / `onSync`):
// the progress kept in this browser, packed for the account's cloud copy, and
// merged back in. The game's Load text says it "will merge current data with
// the saved data"; how its merge decides each field is not decoded.
// APPROXIMATION: progress only ever goes up (best percentages, coins united,
// the larger counts); the settings, icons, keys, Giga-Hack options and chosen
// songs are the saved copy's, so a Load on another device brings them along.

import * as save from "./save.ts";
import { gigaHackBlob, restoreGigaHack } from "./gigahack.ts";

/** the songs picked in the jukebox, by song id */
const JUKEBOX = "gd-jukebox-active";

const CURRENCY = "gd-web-currency";
const ONLINE = "gd-web-online-progress";

/** the parts of the stores that are progress, as one string */
export function packCloud(): string {
  const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
  return JSON.stringify({ v: 1, save: save.save(), currency: read(CURRENCY), online: read(ONLINE),
    giga: gigaHackBlob(), jukebox: read(JUKEBOX) });
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** merge a cloud copy into this browser's progress. Throws on a copy it cannot read. */
export function mergeCloud(text: string) {
  const cloud = JSON.parse(text);
  if (!cloud || cloud.v !== 1) throw new Error("not a save");

  // main levels: each stat at its best
  const local = save.save();
  const merged = structuredClone(local);
  for (const [k, raw] of Object.entries(obj(obj(cloud.save).levels))) {
    const c = obj(raw), l = merged.levels[k] ?? save.emptyStats();
    const coins = new Set([...l.coins, ...(Array.isArray(c.coins) ? c.coins.filter((n): n is number => Number.isInteger(n)) : [])]);
    merged.levels[k] = {
      normal: Math.max(l.normal, num(c.normal)),
      practice: Math.max(l.practice, num(c.practice)),
      coins: [...coins].sort((a, b) => a - b),
      attempts: Math.max(l.attempts, num(c.attempts)),
      jumps: Math.max(l.jumps, num(c.jumps)),
    };
  }
  // settings, icons and keys: the saved copy's, where it has them (`loadFrom`
  // repairs each field, so a damaged or older copy keeps this browser's)
  const cs = obj(cloud.save);
  const withPrefs = {
    ...merged,
    settings: { ...merged.settings, ...obj(cs.settings) },
    icons: { ...merged.icons, ...obj(cs.icons) },
    keybinds: cs.keybinds && typeof cs.keybinds === "object" ? cs.keybinds : merged.keybinds,
    kbRev: cs.keybinds && typeof cs.keybinds === "object" ? num(cs.kbRev) : merged.kbRev,
  };
  save.loadFrom(withPrefs);
  save.flush();
  restoreGigaHack(cloud.giga);
  if (cloud.jukebox && typeof cloud.jukebox === "object") write(JUKEBOX, cloud.jukebox);

  // orbs: what each level has paid, at its furthest
  const lc = obj(readJson(CURRENCY)), cc = obj(cloud.currency);
  const paid = { ...obj(lc.paid) } as Record<string, number>;
  for (const [k, v] of Object.entries(obj(cc.paid))) paid[k] = Math.max(num(paid[k]), num(v));
  write(CURRENCY, { orbs: Math.max(num(lc.orbs), num(cc.orbs)), paid });

  // online levels' bars
  const lo = obj(readJson(ONLINE)) as Record<string, { normal: number; practice: number }>;
  for (const [k, raw] of Object.entries(obj(cloud.online))) {
    const c = obj(raw), l = lo[k] ?? { normal: 0, practice: 0 };
    lo[k] = { normal: Math.max(num(l.normal), num(c.normal)), practice: Math.max(num(l.practice), num(c.practice)) };
  }
  write(ONLINE, lo);
}

function readJson(k: string): unknown {
  try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; }
}
function write(k: string, v: unknown) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or off */ }
}
