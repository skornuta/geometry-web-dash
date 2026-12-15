/**
 * Visitor statistics events. The Google tag is only on the live site
 * (index.html), so elsewhere these do nothing. Events carry what was done and
 * which level, never who did it: no account name, e-mail or progress.
 */
type Params = Record<string, string | number | boolean>;

export function track(event: string, params: Params = {}) {
  try {
    const g = (globalThis as { gtag?: (...a: unknown[]) => void }).gtag;
    if (typeof g === "function") g("event", event, params);
  } catch { /* statistics never get in the game's way */ }
}

/** how a level is named in an event: a main level's number, an online level's id, or a file */
export const levelLabel = (levelNum: number, custom?: { onlineId?: number } | null) =>
  custom ? (custom.onlineId ? `online-${custom.onlineId}` : "file") : `main-${levelNum}`;
