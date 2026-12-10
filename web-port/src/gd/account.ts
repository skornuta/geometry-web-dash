// The player's account on the relay (proxy/accounts.js): logging in, sending
// runs to be checked, reading the leaderboard. The browser keeps only the
// session token and the name; the password is sent once and never stored.

import { RELAY } from "./online.ts";

const KEY = "gd-web-account";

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
  constructor(message: string, status: number) { super(message); this.status = status; }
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
  const data = await res.json().catch(() => ({})) as { error?: string };
  if (!res.ok) {
    // a session the server no longer knows is forgotten here too
    if (res.status === 401 && auth) keep(null);
    throw new AccountError(data.error ?? "Something went wrong", res.status);
  }
  return data as T;
}

export async function register(name: string, email: string, password: string): Promise<Session> {
  const s = await api<Session>("POST", "/account/register", { name, email, password });
  keep(s);
  return s;
}
export async function login(name: string, password: string): Promise<Session> {
  const s = await api<Session>("POST", "/account/login", { name, password });
  keep(s);
  return s;
}
export async function logout(): Promise<void> {
  await api("POST", "/account/logout", undefined, true).catch(() => {});
  keep(null);
}
export const requestReset = (name: string, email: string) => api<{ ok: true }>("POST", "/account/reset/request", { name, email });
export const confirmReset = (token: string, password: string) => api<{ ok: true }>("POST", "/account/reset/confirm", { token, password });

export interface BoardPlayer { name: string; stars: number; completed: number; demons: number; hardest: string; hardestRank: string }
export const leaderboard = () => api<{ players: BoardPlayer[] }>("GET", "/leaderboard");
export const levelBoard = (kind: "main" | "online", id: number) =>
  api<{ scores: { name: string; percent: number }[] }>("GET", `/leaderboard/level?kind=${kind}&id=${id}`);

/** one input of a run, on the 240 Hz step it was made (the server's `RunEvent`) */
export interface RunEvent { step: number; press?: boolean; hold?: boolean }

/**
 * The inputs of the attempt being played, as the server needs them to replay
 * it. Every attempt is recorded; nothing is sent unless it ends as a new best.
 */
export class RunRecorder {
  events: RunEvent[] = [];
  private held = false;
  reset() { this.events = []; this.held = false; }
  press(step: number) { this.events.push({ step, press: true }); }
  hold(step: number, held: boolean) {
    if (held === this.held) return;
    this.held = held;
    this.events.push({ step, hold: held });
  }
}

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
export async function submitRun(kind: "main" | "online", id: number, percent: number, events: RunEvent[], steps: number): Promise<void> {
  const s = session();
  if (!s) return;
  const key = `${s.name}:${kind[0]}${id}`, done = sent();
  const p = Math.floor(percent);
  if (p <= (done[key] ?? 0)) return;
  try {
    await api("POST", "/score", { kind, id, percent: p, events, steps }, true);
    done[key] = p;
    try { localStorage.setItem(SENT_KEY, JSON.stringify(done)); } catch { /* storage off */ }
  } catch (e) {
    console.warn("run not sent:", (e as Error).message);
  }
}
