/**
 * Best progress on downloaded levels, per level id. Kept apart from the main
 * save (`gd/save.ts`), whose shape the progress-file format pins: this is a
 * plain id -> { normal, practice } map in localStorage.
 */
const KEY = "gd-web-online-progress";
/** entries kept; the least recently played drop off past this */
const MAX_ENTRIES = 500;

export interface OnlineProgress { normal: number; practice: number }

function read(): Record<string, OnlineProgress> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function onlineProgress(id: number): OnlineProgress {
  const e = read()[id];
  return { normal: Math.max(0, Math.min(100, Math.floor(e?.normal ?? 0))), practice: Math.max(0, Math.min(100, Math.floor(e?.practice ?? 0))) };
}

/** neither bar ever moves backwards, as in the main save */
export function recordOnlineProgress(id: number, percent: number, practice: boolean) {
  const all = read();
  const cur = all[id] ?? { normal: 0, practice: 0 };
  const p = Math.max(0, Math.min(100, Math.floor(percent)));
  const field = practice ? "practice" : "normal";
  if (p <= cur[field]) return;
  delete all[id];
  all[id] = { ...cur, [field]: p }; // re-inserted last: most recently played
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) delete all[k];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full or disabled */ }
}
