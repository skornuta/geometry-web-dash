/**
 * Custom keybinds: which keyboard keys drive which action.
 *
 * Geometry Dash gained rebindable gameplay keys in 2.209; the port is built
 * against 2.2081, where the keys are fixed, so this is the port's own model of
 * that feature rather than decoded behaviour. The defaults are the keys the
 * port has always answered to, which are the fixed keys of 2.2081.
 *
 * Keys are `KeyboardEvent.code` values, so a binding follows the physical key
 * and survives a keyboard-layout change. `Escape` is reserved: it always backs
 * out of menus and cancels a rebind, so it cannot be given to another action.
 */

export const KEY_SLOTS = 3;

export const KEY_ACTIONS = [
  { id: "jump", label: "Jump", keys: ["Space", "ArrowUp", "KeyW"] },
  { id: "pause", label: "Pause", keys: ["Escape"] },
  { id: "placeCheckpoint", label: "Place Checkpoint", keys: ["KeyZ"] },
  { id: "removeCheckpoint", label: "Remove Checkpoint", keys: ["KeyX"] },
  { id: "restart", label: "Restart", keys: ["KeyR"] },
  // F11, the browser's own fullscreen key; F alone kept getting pressed by accident
  { id: "fullscreen", label: "Fullscreen", keys: ["F11"] },
] as const;

export type KeyAction = (typeof KEY_ACTIONS)[number]["id"];
export type Keybinds = Record<KeyAction, string[]>;

export function defaultKeybinds(): Keybinds {
  const out = {} as Keybinds;
  for (const a of KEY_ACTIONS) out[a.id] = [...a.keys];
  return out;
}

/** keys no action may take: browser/OS chords live on these */
const RESERVED = new Set([
  "MetaLeft", "MetaRight", "ContextMenu", "F5", "F12",
  "ControlLeft", "ControlRight", "AltLeft", "AltRight", "Tab",
]);

export function bindable(action: KeyAction, code: string): boolean {
  if (!code || RESERVED.has(code)) return false;
  // Escape belongs to Pause alone
  return code !== "Escape" || action === "pause";
}

/** repair whatever came out of storage; unknown actions and junk keys drop */
export function migrateKeybinds(raw: unknown): Keybinds {
  const out = defaultKeybinds();
  if (!raw || typeof raw !== "object") return out;
  const seen = new Set<string>();
  for (const a of KEY_ACTIONS) {
    const v = (raw as Record<string, unknown>)[a.id];
    if (!Array.isArray(v)) continue;
    const keys: string[] = [];
    for (const k of v) {
      if (typeof k !== "string" || k.length > 32 || !bindable(a.id, k)) continue;
      if (seen.has(k) || keys.length >= KEY_SLOTS) continue;
      seen.add(k);
      keys.push(k);
    }
    out[a.id] = keys;
  }
  // a key claimed above must not also survive in a later action's defaults
  for (const a of KEY_ACTIONS) {
    if (Array.isArray((raw as Record<string, unknown>)[a.id])) continue;
    out[a.id] = out[a.id].filter((k) => !seen.has(k));
    for (const k of out[a.id]) seen.add(k);
  }
  return out;
}

export function actionForKey(binds: Keybinds, code: string): KeyAction | null {
  for (const a of KEY_ACTIONS) if (binds[a.id].includes(code)) return a.id;
  return null;
}

/**
 * Put `code` in `slot` of `action` (or clear the slot with null). A key can
 * only do one thing, so it is taken away from whatever held it before.
 * Returns false, changing nothing, when the key cannot be bound.
 */
export function bindKey(binds: Keybinds, action: KeyAction, slot: number, code: string | null): boolean {
  if (slot < 0 || slot >= KEY_SLOTS) return false;
  const keys = binds[action];
  if (code === null) {
    if (slot < keys.length) keys.splice(slot, 1);
    return true;
  }
  if (!bindable(action, code)) return false;
  for (const a of KEY_ACTIONS) {
    const i = binds[a.id].indexOf(code);
    if (i >= 0 && !(a.id === action && i === slot)) binds[a.id].splice(i, 1);
  }
  const at = Math.min(slot, binds[action].length);
  binds[action][at] = code;
  return true;
}

const NAMES: Record<string, string> = {
  Space: "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
  Escape: "Esc", Enter: "Enter", Backspace: "Back", ShiftLeft: "L Shift", ShiftRight: "R Shift",
  Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'",
  Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Backquote: "`", CapsLock: "Caps",
  NumpadEnter: "Num Enter", NumpadAdd: "Num +", NumpadSubtract: "Num -",
  NumpadMultiply: "Num *", NumpadDivide: "Num /", NumpadDecimal: "Num .",
  PageUp: "PgUp", PageDown: "PgDn", Delete: "Del", Insert: "Ins",
};

/** the caption a key is shown with */
export function keyName(code: string): string {
  if (NAMES[code]) return NAMES[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1];
  m = /^Digit(\d)$/.exec(code);
  if (m) return m[1];
  m = /^Numpad(\d)$/.exec(code);
  if (m) return `Num ${m[1]}`;
  return code;
}
