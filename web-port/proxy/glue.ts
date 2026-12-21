// What the accounts module (accounts.js) needs from the game: where a level's
// data, stars and difficulty come from, and the replay that checks a run.
// Shared by the Cloudflare Worker (worker.js) and the Vite dev server.

import { CollisionWorld } from "../src/game/collision.ts";
import { replayRun, type RunEvent } from "../src/game/verifyRun.ts";
import { decodeLevelString } from "../src/gd/level.ts";
import { levelInfo, starsFor } from "../src/gd/levels.ts";
import { buildTriggers, movableGroups } from "../src/gd/triggers.ts";

export interface LevelMeta {
  kind: "main" | "online";
  id: number;
  name: string;
  /** stars a completion is worth (0 for an unrated level) */
  stars: number;
  /** 0 unrated, 1-9 by stars, 10-14 easy to extreme demon (see RANK_NAMES in accounts.js) */
  rank: number;
  /** the level string, still encoded */
  data: string;
  /**
   * do its coins count: a main level's secret coins always; an online level's
   * user coins only once the server has verified them (key 38)
   */
  coinsCount: boolean;
}

/** the server's demon difficulty (key 43) in order of difficulty */
const DEMON_RANK: Record<number, number> = { 3: 10, 4: 11, 0: 12, 5: 13, 6: 14 };

/** read a `downloadGJLevel22.php` answer: key:value pairs up to the first `#` */
export function metaFromDownload(text: string, id: number): LevelMeta | null {
  if (/^-?\d+$/.test(text.trim())) return null; // a bare number is the server's error
  const parts = text.split("#")[0].split(":");
  const m = new Map<string, string>();
  for (let i = 0; i + 1 < parts.length; i += 2) m.set(parts[i], parts[i + 1]);
  const data = m.get("4");
  if (!data) return null;
  const stars = Math.max(0, parseInt(m.get("18") ?? "0", 10) || 0);
  const demon = m.get("17") === "1";
  const rank = stars <= 0 ? 0 : demon ? DEMON_RANK[parseInt(m.get("43") ?? "0", 10) || 0] ?? 12 : Math.min(9, stars);
  return { kind: "online", id, name: (m.get("2") ?? "").slice(0, 40), stars, rank, data, coinsCount: m.get("38") === "1" };
}

export interface GlueOptions {
  /** the site the main levels' files are served from */
  siteUrl: string;
  /** the level server's download answer for an online level */
  fetchLevelText: (id: number) => Promise<string>;
  /** a main level's string, when it is not fetched from the site (the dev server reads the file) */
  readMainLevel?: (id: number) => Promise<string>;
  /** an object's untrimmed sprite size in world units — what the collision world is built from */
  frameSize: (id: number) => { w: number; h: number } | null;
}

export function makeGlue(o: GlueOptions) {
  const levelMeta = async (kind: "main" | "online", id: number): Promise<LevelMeta | null> => {
    if (kind === "main") {
      const info = levelInfo(id);
      if (!info) return null;
      let data: string;
      if (o.readMainLevel) data = await o.readMainLevel(id);
      else {
        const res = await fetch(`${o.siteUrl.replace(/\/+$/, "")}/assets/levels/${id}.txt`);
        if (!res.ok) return null;
        data = await res.text();
      }
      const stars = starsFor(id);
      // a main level's face is its own, not a function of its stars (Stereo Madness: Easy, 1 star);
      // the three main demons carry the plain Demon face
      const face: Record<string, number> = { easy: 2, normal: 3, hard: 5, harder: 7, insane: 9, demon: 10 };
      return { kind, id, name: info.name, stars, rank: face[info.difficulty] ?? Math.min(9, stars), data: data.trim(), coinsCount: true };
    }
    return metaFromDownload(await o.fetchLevelText(id), id);
  };

  const verify = async (meta: LevelMeta, events: RunEvent[], steps: number, deadline = Infinity, seed?: number) => {
    const level = await decodeLevelString(meta.data);
    if (meta.kind === "main") level.mainLevelId = meta.id;
    const world = new CollisionWorld(level, o.frameSize, movableGroups(buildTriggers(level)));
    const r = replayRun(level, world, events, steps, meta.kind === "main" ? meta.id : 0, deadline, seed);
    return meta.coinsCount ? r : { ...r, coins: 0 };
  };

  return { levelMeta, verify };
}

/** send a mail through Resend's HTTP API (the only thing the reset flow needs) */
export function resendMailer(apiKey: string | undefined, from: string | undefined) {
  if (!apiKey || !from) return undefined;
  return async (m: { to: string; subject: string; text: string }) => {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text }),
    });
    if (!res.ok) throw new Error(`mail not sent: ${res.status}`);
  };
}
