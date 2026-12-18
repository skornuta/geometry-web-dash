/**
 * Online levels: the Geometry Dash level server's wire format.
 *
 * The server (`www.boomlings.com/database/*.php`) only answers form POSTs
 * carrying the game's shared secret and an empty User-Agent, and sends no CORS
 * headers, so a web page cannot call it. Requests therefore go through a small
 * relay (`proxy/worker.js`, or the dev server's own copy of it) which exposes
 *
 *   GET {relay}/search?q=<text>&page=<n>   -> getGJLevels21.php, verbatim
 *   GET {relay}/level?id=<levelID>         -> downloadGJLevel22.php, verbatim
 *   GET {relay}/song?id=<songID>           -> the song's audio, streamed
 *
 * and this module parses what comes back. The parsers are pure, so they are
 * tested against responses of the documented shape without a network.
 *
 * Response shapes (the game's own, unchanged since 2.1):
 *   search:   levels # creators # songs # total:offset:pageSize # hash
 *     levels    level|level|…          each  key:value:key:value…
 *     creators  playerID:name:accountID|…
 *     songs     song~:~song~:~…        each  key~|~value~|~…
 *   download: key:value:key:value… # hash # hash
 *   an error is a bare negative number ("-1")
 */
import type { CustomLevel } from "./gmd.ts";

export const ONLINE_LEVELS = true;

/** set at build time (`VITE_GD_PROXY=https://…`); the dev server serves `/gdproxy` itself */
export const RELAY: string =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_GD_PROXY
    ?? "/gdproxy").replace(/\/+$/, "");

export type Difficulty =
  | "na" | "auto" | "easy" | "normal" | "hard" | "harder" | "insane"
  | "demon-easy" | "demon-medium" | "demon-hard" | "demon-insane" | "demon-extreme";

export interface OnlineLevel {
  id: number;
  name: string;
  author: string;
  /** the creator's user id — what a "levels by this user" search takes */
  authorId: number;
  description: string;
  difficulty: Difficulty;
  stars: number;
  downloads: number;
  likes: number;
  /** 0 tiny … 4 XL, 5 platformer */
  length: number;
  coins: number;
  /** official song index (0 = Stereo Madness), used when `songId` is 0 */
  officialSong: number;
  /** Newgrounds / library song id, or 0 */
  songId: number;
  songName: string;
  /** the custom song's artist and size in MB ("" / 0 when the server sent none) */
  songArtist: string;
  songSize: number;
  objects: number;
  /** the level's version: its creator's updates raise it (absent on records saved before this was read) */
  version?: number;
  /** 0 none, 1 featured, 2 epic, 3 legendary, 4 mythic */
  rating: number;
  twoPlayer: boolean;
}

export interface SearchPage {
  levels: OnlineLevel[];
  total: number;
  offset: number;
  pageSize: number;
}

export const isClassic = (level: OnlineLevel) => level.length !== 5;

export const LENGTH_NAMES = ["Tiny", "Short", "Medium", "Long", "XL", "Plat."] as const;

/** `key<sep>value<sep>key<sep>value…` -> map */
function pairs(text: string, sep: string): Map<string, string> {
  const out = new Map<string, string>();
  const parts = text.split(sep);
  for (let i = 0; i + 1 < parts.length; i += 2) out.set(parts[i], parts[i + 1]);
  return out;
}

const int = (v: string | undefined) => {
  const n = parseInt(v ?? "", 10);
  return Number.isFinite(n) ? n : 0;
};

/** URL-safe base64 of UTF-8 text, as descriptions are stored */
export function decodeBase64Text(b64: string): string {
  if (!b64) return "";
  try {
    let norm = b64.replace(/-/g, "+").replace(/_/g, "/");
    norm += "=".repeat((4 - (norm.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(norm), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

/**
 * The face a level shows. Key 9 is the difficulty numerator (10 easy … 50
 * insane) over key 8; key 17 marks a demon and key 43 which one (3 easy,
 * 4 medium, 0 hard, 5 insane, 6 extreme); key 25 marks auto.
 */
export function difficultyOf(m: Map<string, string>): Difficulty {
  if (m.get("25") === "1") return "auto";
  if (m.get("17") === "1") {
    switch (int(m.get("43"))) {
      case 3: return "demon-easy";
      case 4: return "demon-medium";
      case 5: return "demon-insane";
      case 6: return "demon-extreme";
      default: return "demon-hard";
    }
  }
  if (int(m.get("8")) === 0) return "na";
  switch (int(m.get("9"))) {
    case 10: return "easy";
    case 20: return "normal";
    case 30: return "hard";
    case 40: return "harder";
    case 50: return "insane";
    default: return "na";
  }
}

interface SongInfo { name: string; artist: string; size: number }

function levelFrom(m: Map<string, string>, creators: Map<number, string>, songs: Map<number, SongInfo>): OnlineLevel {
  const songId = int(m.get("35"));
  const epic = int(m.get("42"));
  return {
    id: int(m.get("1")),
    name: m.get("2") ?? "",
    author: creators.get(int(m.get("6"))) ?? "-",
    authorId: int(m.get("6")),
    description: decodeBase64Text(m.get("3") ?? ""),
    difficulty: difficultyOf(m),
    stars: int(m.get("18")),
    downloads: int(m.get("10")),
    likes: int(m.get("14")),
    length: Math.min(5, Math.max(0, int(m.get("15")))),
    coins: int(m.get("37")),
    officialSong: int(m.get("12")),
    songId,
    songName: songId ? (songs.get(songId)?.name ?? `Song ${songId}`) : "",
    songArtist: songs.get(songId)?.artist ?? "",
    songSize: songs.get(songId)?.size ?? 0,
    objects: int(m.get("45")),
    version: int(m.get("5")),
    rating: epic > 0 ? epic + 1 : int(m.get("19")) > 0 ? 1 : 0,
    twoPlayer: m.get("31") === "1",
  };
}

/** the server's way of saying no: a bare negative number, or nothing at all */
export function isServerError(text: string): boolean {
  const t = text.trim();
  return t === "" || /^-\d+$/.test(t) || t.startsWith("error code") || t.startsWith("<");
}

export function parseSearch(text: string): SearchPage {
  if (isServerError(text)) return { levels: [], total: 0, offset: 0, pageSize: 10 };
  const [levelsPart = "", creatorsPart = "", songsPart = "", pagePart = ""] = text.split("#");
  const creators = new Map<number, string>();
  for (const c of creatorsPart.split("|")) {
    const [pid, name] = c.split(":");
    if (pid && name) creators.set(int(pid), name);
  }
  const songs = new Map<number, SongInfo>();
  for (const s of songsPart.split("~:~")) {
    const m = pairs(s, "~|~");
    if (m.has("1")) {
      songs.set(int(m.get("1")), { name: m.get("2") ?? "", artist: m.get("4") ?? "", size: Number(m.get("5")) || 0 });
    }
  }
  const levels = levelsPart.split("|").filter(Boolean)
    .map((l) => levelFrom(pairs(l, ":"), creators, songs))
    .filter((l) => l.id > 0);
  const [total, offset, pageSize] = pagePart.split(":").map((v) => int(v));
  return { levels, total: total || levels.length, offset: offset || 0, pageSize: pageSize || 10 };
}

export interface Download {
  /** the level string, still encoded — what `decodeLevelString` takes */
  data: string;
  name: string;
  officialSong: number;
  songId: number;
  /** every song the level uses: the answer's fifth part, in the search answer's song format */
  songNames: Record<number, { name: string; artist: string }>;
}

export function parseDownload(text: string): Download | null {
  if (isServerError(text)) return null;
  const m = pairs(text.split("#")[0], ":");
  const data = m.get("4");
  if (!data) return null;
  const songNames: Download["songNames"] = {};
  for (const one of (text.split("#")[4] ?? "").split("~:~")) {
    const sm = pairs(one, "~|~");
    if (sm.has("1")) songNames[int(sm.get("1"))] = { name: sm.get("2") ?? "", artist: sm.get("4") ?? "" };
  }
  return { data, name: m.get("2") ?? "Online level", officialSong: int(m.get("12")), songId: int(m.get("35")), songNames };
}

/** what the play scene needs to run a downloaded level */
export function toCustomLevel(d: Download, id: number): CustomLevel {
  return {
    name: d.name,
    data: d.data,
    // official songs 0..21 are the main levels' own tracks
    songLevel: d.songId > 0 ? null : d.officialSong >= 0 && d.officialSong < 22 ? d.officialSong + 1 : 1,
    customSongId: d.songId > 0 ? d.songId : null,
    songUrl: d.songId > 0 ? `${RELAY}/song?id=${d.songId}` : undefined,
    onlineId: id,
    songNames: d.songNames,
  };
}

/** the pause before the second try (tests set it to 0) */
let relayRetryMs = 700;
export function setRelayRetryMs(ms: number) { relayRetryMs = ms; }

async function relayText(path: string, onBytes?: (got: number, total: number) => void): Promise<string> {
  // one more try after a pause: a single dropped or refused request should not
  // be what the player sees
  const signal = AbortSignal.timeout(18000);
  const ask = () => fetch(`${RELAY}${path}`, { signal });
  let res: Response;
  try { res = await ask(); }
  catch (e) { if (signal.aborted) throw e; await new Promise((r) => setTimeout(r, relayRetryMs)); res = await ask(); }
  if (!res.ok) throw new Error(`the level server relay answered ${res.status}`);
  if (!onBytes || !res.body) return res.text();
  // read in pieces, reporting how much has arrived. `total` is the size the
  // answer declares, or 0 when it is sent compressed and declares none.
  const total = res.headers.get("Content-Encoding") ? 0 : Number(res.headers.get("Content-Length")) || 0;
  const reader = res.body.getReader(), dec = new TextDecoder();
  let out = "", got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.byteLength;
    out += dec.decode(value, { stream: true });
    onBytes(got, total);
  }
  return out + dec.decode();
}

/**
 * What a search asks the server for. `type` is the server's own: 0 a text
 * search (a level id typed in full finds that level, as in the game), 1 most
 * downloaded, 2 most liked, 3 trending, 4 recent, 5 one user's levels (`query`
 * is the user id), 6 featured, 7 magic, 11 awarded, 27 sent.
 */
export interface SearchRequest {
  type: number;
  query: string;
  /** -3 auto, -2 demon, -1 N/A, 1 easy .. 5 insane; empty = any */
  diffs: number[];
  /** 0 tiny .. 5 platformer; empty = any */
  lengths: number[];
  /** rated levels only */
  star: boolean;
}

export const emptySearch = (): SearchRequest => ({ type: 0, query: "", diffs: [], lengths: [], star: false });

export function searchPath(req: SearchRequest, page: number): string {
  let path = `/search?q=${encodeURIComponent(req.query.trim())}&page=${page}&type=${req.type}`;
  if (req.diffs.length) path += `&diff=${[...req.diffs].sort().join(",")}`;
  if (req.lengths.length) path += `&len=${[...req.lengths].sort().join(",")}`;
  if (req.star) path += "&star=1";
  return path;
}

const searches = new Map<string, Promise<SearchPage>>();

export function searchLevels(req: SearchRequest, page = 0): Promise<SearchPage> {
  const path = searchPath(req, page);
  const active = searches.get(path);
  if (active) return active;
  const result = relayText(path).then(parseSearch).finally(() => searches.delete(path));
  searches.set(path, result);
  return result;
}

export async function downloadLevel(id: number, onBytes?: (got: number, total: number) => void): Promise<CustomLevel> {
  const d = parseDownload(await relayText(`/level?id=${id}`, onBytes));
  if (!d) throw new Error("the server has no such level");
  return toCustomLevel(d, id);
}
