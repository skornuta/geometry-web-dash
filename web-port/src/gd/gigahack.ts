/**
 * Giga-Hack — the port's own mod menu. Nothing in here is part of the game:
 * every entry is an extra a player switches on, in the spirit of the PC mod
 * menus. Its settings live in their own storage key, apart from the game save.
 */

export interface GigaHackSettings {
  /** Q / E step through a level's start positions */
  startPosSwitcher: boolean;
  /**
   * a start position takes its gamemode, size, speed, gravity, dual and mirror
   * from the portals in front of it, instead of the settings stored in it
   */
  smartStartPos: boolean;
}

export const GIGAHACK_DEFAULTS: GigaHackSettings = {
  startPosSwitcher: true,
  smartStartPos: true,
};

/** the menu's layout: windows of entries, as the menu draws them */
export interface GigaHackEntry { id: keyof GigaHackSettings; label: string; hint: string }
export const GIGAHACK_WINDOWS: { title: string; entries: GigaHackEntry[] }[] = [
  {
    title: "Level",
    entries: [
      { id: "startPosSwitcher", label: "StartPos Switcher", hint: "Q / E switch between a level's start positions" },
      { id: "smartStartPos", label: "Smart StartPos", hint: "Start positions take gamemode, speed, size and gravity from the portals before them" },
    ],
  },
];

const KEY = "giga-hack";
let cache: GigaHackSettings | undefined;

/** read stored settings over the defaults; unknown or mistyped values are dropped */
export function parseGigaHack(text: string | null): GigaHackSettings {
  const out = { ...GIGAHACK_DEFAULTS };
  if (!text) return out;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    for (const k of Object.keys(out) as (keyof GigaHackSettings)[]) {
      if (typeof raw[k] === "boolean") out[k] = raw[k] as boolean;
    }
  } catch { /* a damaged blob reads as the defaults */ }
  return out;
}

export function gigaHack(): GigaHackSettings {
  if (!cache) {
    let text: string | null = null;
    try { text = globalThis.localStorage?.getItem(KEY) ?? null; } catch { /* storage off */ }
    cache = parseGigaHack(text);
  }
  return cache;
}

export function setGigaHack(patch: Partial<GigaHackSettings>) {
  Object.assign(gigaHack(), patch);
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(cache)); } catch { /* storage off */ }
}
