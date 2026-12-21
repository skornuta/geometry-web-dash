// The player's account on the relay (proxy/accounts.js): logging in, sending
// runs to be checked, reading the leaderboard. The browser keeps only the
// session token and the name; the password is sent once and never stored.

import { track } from "../analytics.ts";
import { RELAY } from "./online.ts";

const KEY = "gd-web-account";

/** the accounts of the people who made this site: a crown marks them on the leaderboards */
const CREATORS = new Set(["stas"]);
export const isCreator = (name: string) => CREATORS.has(name.toLowerCase());

export interface Session { token: string; name: string }

export function session(): Session | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return v && typeof v.token === "string" && typeof v.name === "string" ? v : null;
  } catch { return null; }
}
function keep(s: Session | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
  } catch { /* storage off: the session lasts for this page */ }
}

/** what the server said was wrong, in words meant for the player */
export class AccountError extends Error {
  status: number;
  /** the game's own error number for the case, when the server gave one */
  code?: number;
  constructor(message: string, status: number, code?: number) { super(message); this.status = status; this.code = code; }
}

async function api<T>(method: "GET" | "POST", path: string, body?: unknown, auth = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const s = session();
  if (auth && s) headers.Authorization = `Bearer ${s.token}`;
  let res: Response;
  try {
    res = await fetch(`${RELAY}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new AccountError("Could not reach the server", 0);
  }
  const data = await res.json().catch(() => ({})) as { error?: string; code?: number };
  if (!res.ok) {
    // a session the server no longer knows is forgotten here too
    if (res.status === 401 && auth) keep(null);
    throw new AccountError(data.error ?? "Something went wrong", res.status, data.code);
  }
  return data as T;
}

/**
 * Create the account. As in the game, registering does not log in: the player
 * logs in afterwards with the name and password (`AccountRegisterLayer`).
 */
export async function register(name: string, email: string, password: string): Promise<void> {
  const s = await api<Session>("POST", "/account/register", { name, email, password });
  // the server opened a session with the new account; it is closed again unused
  await fetch(`${RELAY}/account/logout`, { method: "POST", headers: { Authorization: `Bearer ${s.token}` } }).catch(() => {});
  track("sign_up");
}
export async function login(name: string, password: string): Promise<Session> {
  const s = await api<Session>("POST", "/account/login", { name, password });
  keep(s);
  track("login");
  return s;
}
export async function logout(): Promise<void> {
  await api("POST", "/account/logout", undefined, true).catch(() => {});
  keep(null);
}
/** the account's cloud copy of the save (`AccountLayer`'s Save and Load) */
export const cloudSave = (data: string) => api<{ ok: true }>("POST", "/account/save", { data }, true);
export const cloudLoad = () => api<{ data: string; updated: number }>("GET", "/account/save", undefined, true);

export const requestReset = (name: string, email: string) => api<{ ok: true }>("POST", "/account/reset/request", { name, email });
export const confirmReset = (token: string, password: string) => api<{ ok: true }>("POST", "/account/reset/confirm", { token, password });

export interface BoardPlayer {
  name: string; stars: number; completed: number; demons: number; hardest: string; hardestRank: string;
  /** the demons beaten at the player's highest difficulty, by the server's level key */
  topDemons?: { key: string; name: string }[];
  /** the cube and colours from the player's garage; null until they have sent a kit */
  icon?: { cube: number; col1: number; col2: number; glow: boolean } | null;
  /** the ladder tier of the hardest of them, once `rateBoard` has looked it up */
  hardestTier?: number;
}
export const leaderboard = () => api<{ players: BoardPlayer[] }>("GET", "/leaderboard");
export const levelBoard = (kind: "main" | "online", id: number) =>
  api<{ scores: { name: string; percent: number }[] }>("GET", `/leaderboard/level?kind=${kind}&id=${id}`);

/** what the profile page shows for a player (proxy/accounts.js `GET /profile`) */
export interface Profile {
  name: string;
  /** place on the leaderboard; 0 without a completed level */
  rank: number;
  stars: number; moons: number; coins: number; userCoins: number; demons: number;
  /** levels beaten, and what they are, hardest first (absent from an older server) */
  completed?: number;
  levels?: ProfileLevel[];
  icons: (Record<"cube" | "ship" | "ball" | "ufo" | "wave" | "robot" | "spider" | "swing" | "jetpack" | "col1" | "col2", number> & { glow: boolean }) | null;
}
/** one level a player has beaten: the server's key ("o<id>" / "m<n>"), its name, stars and difficulty word */
export interface ProfileLevel { key: string; name: string; stars: number; difficulty: string; coins: number }
/** players whose name holds what was typed, the closest first */
export const searchProfiles = (q: string) => api<{ names: string[] }>("GET", `/profile/search?q=${encodeURIComponent(q)}`);
export const getProfile = (name: string) => api<Profile>("GET", `/profile?name=${encodeURIComponent(name)}`);

const ICONS_SENT = "gd-web-icons-sent";
/**
 * Send the garage's choice to the account, so the profile page shows it on any
 * device. Only when it changed since the last time it was sent.
 */
export async function uploadIcons(kit: { cube: number; ship: number; ball: number; ufo: number; wave: number; robot: number; spider: number; swing: number; jetpack: number; col1: number; col2: number; glow: boolean }): Promise<void> {
  const s = session();
  if (!s) return;
  const body = {
    cube: kit.cube, ship: kit.ship, ball: kit.ball, ufo: kit.ufo, wave: kit.wave, robot: kit.robot,
    spider: kit.spider, swing: kit.swing, jetpack: kit.jetpack, col1: kit.col1, col2: kit.col2, glow: kit.glow,
  };
  const sig = `${s.name}:${JSON.stringify(body)}`;
  try { if (localStorage.getItem(ICONS_SENT) === sig) return; } catch { /* storage off */ }
  try {
    await api("POST", "/profile/icons", body, true);
    try { localStorage.setItem(ICONS_SENT, sig); } catch { /* storage off */ }
  } catch { /* sent again next time */ }
}

/** one input of a run, on the 240 Hz step it was made (the server's `RunEvent`) */
export interface RunEvent { step: number; press?: boolean; hold?: boolean }

/**
 * The inputs of the attempt being played, as the server needs them to replay
 * it. Every attempt is recorded; nothing is sent unless it ends as a new best.
 */
export class RunRecorder {
  events: RunEvent[] = [];
  seed = 0;
  private held = false;
  reset(seed = 0) { this.events = []; this.held = false; this.seed = seed; }
  press(step: number) { this.events.push({ step, press: true }); }
  hold(step: number, held: boolean) {
    if (held === this.held) return;
    this.held = held;
    this.events.push({ step, hold: held });
  }
}

const sending = new Map<string, number>();
const SENT_KEY = "gd-web-sent";
function sent(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(SENT_KEY) ?? "{}") ?? {}; } catch { return {}; }
}

/**
 * Send a finished attempt to be checked, if there is an account and the run
 * beats what this account already sent for the level. The server replays the
 * inputs and keeps the percentage they really reach. Never throws: a run that
 * cannot be sent is simply not on the board.
 */
export async function submitRun(kind: "main" | "online", id: number, percent: number, events: RunEvent[], steps: number, seed = 0): Promise<void> {
  const s = session();
  if (!s) return;
  const key = `${s.name}:${kind[0]}${id}`;
  const p = Math.floor(percent);
  if (p <= Math.max(sent()[key] ?? 0, sending.get(key) ?? 0)) return;
  sending.set(key, p);
  try {
    await api("POST", "/score", { kind, id, percent: p, events, steps, seed }, true);
    const done = sent();
    done[key] = Math.max(done[key] ?? 0, p);
    try { localStorage.setItem(SENT_KEY, JSON.stringify(done)); } catch { /* storage off */ }
  } catch (e) {
    console.warn("run not sent:", (e as Error).message);
  } finally {
    if (sending.get(key) === p) sending.delete(key);
  }
}
