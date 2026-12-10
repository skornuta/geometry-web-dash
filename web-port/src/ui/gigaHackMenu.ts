/**
 * The Giga-Hack menu: an overlay of small windows of toggles, opened with Tab.
 * It is drawn in the DOM, over the canvas, because it is a tool laid on top of
 * the game rather than one of the game's own screens.
 */
import { GIGAHACK_WINDOWS, gigaHack, setGigaHack, type GigaHackSettings } from "../gd/gigahack.ts";

let root: HTMLDivElement | undefined;
const listeners = new Set<(s: GigaHackSettings) => void>();

/** be told when a toggle changes */
export function onGigaHackChange(fn: (s: GigaHackSettings) => void) { listeners.add(fn); }
export function gigaHackOpen(): boolean { return !!root && root.style.display !== "none"; }

function build(): HTMLDivElement {
  const el = document.createElement("div");
  el.id = "giga-hack";
  el.style.cssText = "position:fixed;inset:0;z-index:50;display:none;pointer-events:none;"
    + "font:13px/1.35 ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;color:#e8ecf4";
  const bar = document.createElement("div");
  bar.textContent = "Giga-Hack";
  bar.style.cssText = "position:absolute;top:10px;left:50%;transform:translateX(-50%);padding:4px 14px;"
    + "border-radius:6px;background:rgba(14,18,28,.88);font-weight:700;letter-spacing:.06em;"
    + "color:#7df9c4;border:1px solid rgba(125,249,196,.35)";
  el.appendChild(bar);
  const row = document.createElement("div");
  row.style.cssText = "position:absolute;top:48px;left:14px;display:flex;gap:10px;align-items:flex-start;pointer-events:auto";
  for (const w of GIGAHACK_WINDOWS) {
    const win = document.createElement("div");
    win.style.cssText = "min-width:190px;border-radius:7px;overflow:hidden;background:rgba(14,18,28,.92);"
      + "border:1px solid rgba(255,255,255,.12);box-shadow:0 6px 22px rgba(0,0,0,.45)";
    const head = document.createElement("div");
    head.textContent = w.title;
    head.style.cssText = "padding:6px 10px;font-weight:700;background:rgba(125,249,196,.14);color:#7df9c4";
    win.appendChild(head);
    for (const e of w.entries) {
      const item = document.createElement("button");
      item.type = "button";
      item.title = e.hint;
      item.style.cssText = "display:flex;width:100%;align-items:center;gap:8px;padding:7px 10px;border:0;"
        + "background:none;color:inherit;font:inherit;text-align:left;cursor:pointer";
      const dot = document.createElement("span");
      dot.style.cssText = "width:10px;height:10px;border-radius:3px;flex:none;border:1px solid #7df9c4";
      const text = document.createElement("span");
      text.textContent = e.label;
      const paint = () => {
        const on = gigaHack()[e.id];
        dot.style.background = on ? "#7df9c4" : "transparent";
        text.style.opacity = on ? "1" : ".6";
        item.setAttribute("aria-pressed", String(on));
      };
      item.addEventListener("click", () => {
        setGigaHack({ [e.id]: !gigaHack()[e.id] });
        paint();
        for (const fn of listeners) fn(gigaHack());
      });
      item.addEventListener("mouseenter", () => { item.style.background = "rgba(255,255,255,.07)"; });
      item.addEventListener("mouseleave", () => { item.style.background = "none"; });
      item.append(dot, text);
      paint();
      win.appendChild(item);
    }
    row.appendChild(win);
  }
  el.appendChild(row);
  // a click on the menu is not a click on the game underneath
  for (const type of ["pointerdown", "pointerup", "pointermove", "click", "touchstart"]) {
    row.addEventListener(type, (ev) => ev.stopPropagation());
  }
  document.body.appendChild(el);
  return el;
}

export function toggleGigaHack(show?: boolean) {
  root ??= build();
  const open = show ?? root.style.display === "none";
  root.style.display = open ? "block" : "none";
}

/** Tab opens and closes the menu, on every screen */
export function installGigaHack() {
  window.addEventListener("keydown", (e) => {
    if (e.code !== "Tab" || e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
    toggleGigaHack();
  }, true);
}
