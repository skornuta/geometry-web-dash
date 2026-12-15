// The account window and the leaderboard: DOM panels over the canvas, like the
// Giga-Hack menu, because they need real text fields (passwords, autofill, the
// on-screen keyboard). Not a reproduction of the game's own account screens.

import {
  AccountError, confirmReset, isCreator, leaderboard, login, logout, register, requestReset, session, type BoardPlayer,
} from "../gd/account.ts";
import { FONT } from "./gigaHackMenu.ts";

type Mode = "login" | "register" | "forgot" | "reset" | "account";

let root: HTMLDivElement | null = null;
const listeners = new Set<() => void>();
/** told whenever the player logs in or out */
export function onAccountChange(fn: () => void) { listeners.add(fn); }
/** true while a panel is up (scenes leave the keyboard alone) */
export const accountPanelOpen = () => !!root;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration> = {}, text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e.style, style);
  if (text) e.textContent = text;
  return e;
}

function close() {
  root?.remove();
  root = null;
}

function shell(title: string, width = 340): HTMLDivElement {
  close();
  root = el("div", {
    position: "fixed", inset: "0", zIndex: "40", display: "flex", alignItems: "center", justifyContent: "center",
    background: "rgba(0,0,0,0.55)", fontFamily: FONT,
  });
  // keys typed here are not the game's
  for (const ev of ["keydown", "keyup", "keypress", "pointerdown", "pointerup", "wheel"] as const) {
    root.addEventListener(ev, (e) => {
      if (ev === "keydown" && (e as KeyboardEvent).key === "Escape") close();
      e.stopPropagation();
    });
  }
  root.addEventListener("click", (e) => { if (e.target === root) close(); });
  const box = el("div", {
    width: `min(${width}px, 92vw)`, maxHeight: "88vh", overflowY: "auto", boxSizing: "border-box", padding: "18px 20px 16px",
    background: "#1f4fa8", border: "3px solid #fff", borderRadius: "14px", boxShadow: "0 6px 0 rgba(0,0,0,0.35)", color: "#fff",
  });
  const head = el("div", { fontSize: "22px", fontWeight: "900", textAlign: "center", marginBottom: "12px", textShadow: "0 2px 0 rgba(0,0,0,0.4)" }, title);
  box.appendChild(head);
  root.appendChild(box);
  document.body.appendChild(root);
  return box;
}

function field(box: HTMLElement, label: string, type: string, autocomplete: string, max: number): HTMLInputElement {
  const wrap = el("label", { display: "block", marginBottom: "10px", fontSize: "13px", fontWeight: "700" }, label);
  const input = el("input", {
    display: "block", width: "100%", boxSizing: "border-box", marginTop: "4px", padding: "9px 10px", fontSize: "16px",
    fontFamily: FONT, border: "2px solid #0b2a66", borderRadius: "8px", background: "#0f3178", color: "#fff", outline: "none",
  });
  input.type = type;
  input.maxLength = max;
  input.autocomplete = autocomplete as AutoFill;
  input.autocapitalize = "off";
  input.spellcheck = false;
  wrap.appendChild(input);
  box.appendChild(wrap);
  return input;
}

function button(text: string, onClick: () => void, primary = true): HTMLButtonElement {
  const b = el("button", {
    padding: "9px 16px", fontSize: "15px", fontWeight: "900", fontFamily: FONT, cursor: "pointer", color: "#fff",
    background: primary ? "#5bc21f" : "#2f66c9", border: "2px solid #fff", borderRadius: "10px", boxShadow: "0 3px 0 rgba(0,0,0,0.35)",
  }, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}
const link = (text: string, onClick: () => void) => {
  const a = el("button", { background: "none", border: "0", color: "#bfe0ff", fontFamily: FONT, fontSize: "13px", cursor: "pointer", textDecoration: "underline", padding: "4px" }, text);
  a.type = "button";
  a.addEventListener("click", onClick);
  return a;
};

/** a form: fields, one action, and a line for what went wrong */
function form(box: HTMLElement, submitText: string, run: () => Promise<string | void>, links: HTMLElement[] = []) {
  const note = el("div", { minHeight: "18px", fontSize: "13px", fontWeight: "700", color: "#ffd24a", margin: "2px 0 10px" });
  box.appendChild(note);
  let busy = false;
  const go = async () => {
    if (busy) return;
    busy = true;
    note.style.color = "#ffd24a";
    note.textContent = "Working...";
    try {
      const done = await run();
      if (done) { note.style.color = "#b6ff8a"; note.textContent = done; }
    } catch (e) {
      note.textContent = e instanceof AccountError ? e.message : "Something went wrong";
    } finally { busy = false; }
  };
  const row = el("div", { display: "flex", gap: "10px", justifyContent: "center", alignItems: "center", flexWrap: "wrap" });
  row.appendChild(button(submitText, () => { void go(); }));
  row.appendChild(button("Close", close, false));
  box.appendChild(row);
  if (links.length) {
    const l = el("div", { display: "flex", justifyContent: "center", gap: "8px", marginTop: "10px", flexWrap: "wrap" });
    for (const a of links) l.appendChild(a);
    box.appendChild(l);
  }
  box.addEventListener("keydown", (e) => { if (e.key === "Enter") void go(); });
  (box.querySelector("input") as HTMLInputElement | null)?.focus();
}

const changed = () => { for (const fn of listeners) fn(); };

/** open the account window: the account when logged in, else log in / create */
export function openAccountPanel(mode?: Mode, resetToken = "") {
  const s = session();
  const m: Mode = mode ?? (s ? "account" : "login");
  if (m === "account" && s) {
    const box = shell("Account");
    box.appendChild(el("div", { textAlign: "center", fontSize: "18px", fontWeight: "900", marginBottom: "6px", color: "#ffd24a" }, s.name));
    box.appendChild(el("div", { textAlign: "center", fontSize: "13px", marginBottom: "14px", lineHeight: "1.4" },
      "New bests you set from the start of a level, in normal mode and without cheats, go on the leaderboard."));
    const row = el("div", { display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" });
    row.appendChild(button("Leaderboard", () => { void openLeaderboard(); }));
    row.appendChild(button("Log out", () => { void logout().then(() => { changed(); close(); }); }, false));
    row.appendChild(button("Close", close, false));
    box.appendChild(row);
    return;
  }
  if (m === "register") {
    const box = shell("Create Account");
    const name = field(box, "Name (3-15 letters, numbers, _)", "text", "username", 15);
    const email = field(box, "E-mail (only used to reset your password)", "email", "email", 254);
    const pass = field(box, "Password (8 or more characters)", "password", "new-password", 72);
    form(box, "Create", async () => {
      await register(name.value.trim(), email.value.trim(), pass.value);
      changed();
      openAccountPanel("account");
    }, [link("I have an account", () => openAccountPanel("login"))]);
    return;
  }
  if (m === "forgot") {
    const box = shell("Reset Password");
    const name = field(box, "Name", "text", "username", 15);
    const email = field(box, "The e-mail you signed up with", "email", "email", 254);
    form(box, "Send link", async () => {
      await requestReset(name.value.trim(), email.value.trim());
      return "If that name and e-mail match, a reset link is on its way.";
    }, [link("Back to log in", () => openAccountPanel("login"))]);
    return;
  }
  if (m === "reset") {
    const box = shell("New Password");
    const pass = field(box, "New password (8 or more characters)", "password", "new-password", 72);
    form(box, "Save", async () => {
      await confirmReset(resetToken, pass.value);
      // the link is used up: take it out of the address bar
      history.replaceState(null, "", location.pathname);
      openAccountPanel("login");
    });
    return;
  }
  const box = shell("Log In");
  const name = field(box, "Name", "text", "username", 15);
  const pass = field(box, "Password", "password", "current-password", 72);
  form(box, "Log in", async () => {
    await login(name.value.trim(), pass.value);
    changed();
    close();
  }, [link("Create an account", () => openAccountPanel("register")), link("Forgot password", () => openAccountPanel("forgot"))]);
}

function boardTable(players: BoardPlayer[], me: string | undefined): HTMLElement {
  const table = el("table", { width: "100%", borderCollapse: "collapse", fontSize: "14px" });
  const head = el("tr");
  for (const [h, align] of [["#", "right"], ["Player", "left"], ["Stars", "right"], ["Demons", "right"], ["Hardest", "left"]] as const) {
    head.appendChild(el("th", { textAlign: align, padding: "4px 8px", fontSize: "12px", color: "#bfe0ff", borderBottom: "2px solid rgba(255,255,255,0.35)" }, h));
  }
  table.appendChild(head);
  players.forEach((p, i) => {
    const tr = el("tr", { background: p.name === me ? "rgba(255,210,74,0.22)" : i % 2 ? "rgba(0,0,0,0.14)" : "transparent" });
    const cells: [string, "left" | "right", string][] = [
      [`${i + 1}`, "right", "#ffd24a"], [isCreator(p.name) ? `${p.name} \u{1F451}` : p.name, "left", "#fff"], [`${p.stars}`, "right", "#fff"],
      [`${p.demons}`, "right", "#fff"], [p.hardest ? `${p.hardest}${p.hardestRank ? ` (${p.hardestRank})` : ""}` : "", "left", "#dbe9ff"],
    ];
    for (const [text, align, color] of cells) tr.appendChild(el("td", { textAlign: align, padding: "5px 8px", fontWeight: "800", color }, text));
    table.appendChild(tr);
  });
  return table;
}

/** the leaderboard: players by stars from completed levels, with each one's hardest */
export async function openLeaderboard() {
  const box = shell("Leaderboard", 620);
  const body = el("div", { minHeight: "80px", textAlign: "center", fontSize: "14px", fontWeight: "700" }, "Loading...");
  box.appendChild(body);
  const row = el("div", { display: "flex", gap: "10px", justifyContent: "center", marginTop: "14px", flexWrap: "wrap" });
  if (!session()) row.appendChild(button("Log in to take part", () => openAccountPanel("login")));
  row.appendChild(button("Close", close, false));
  box.appendChild(row);
  try {
    const { players } = await leaderboard();
    if (!root || !box.isConnected) return;
    body.textContent = "";
    if (!players.length) body.textContent = "Nobody is on the board yet. Complete a level to be first.";
    else body.appendChild(boardTable(players, session()?.name));
  } catch (e) {
    body.textContent = e instanceof AccountError ? e.message : "Could not load the leaderboard";
  }
}

/** a password reset link (`?reset=<token>`) opens straight on the new-password form */
export function openResetFromUrl() {
  const token = new URLSearchParams(location.search).get("reset");
  if (token && /^[0-9a-f]{64}$/.test(token)) openAccountPanel("reset", token);
}
