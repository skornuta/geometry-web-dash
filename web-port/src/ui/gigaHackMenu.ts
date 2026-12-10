/**
 * The Giga-Hack menu: an overlay of small draggable windows of toggles,
 * sliders and buttons, opened with Tab. It is drawn in the DOM, over the
 * canvas, because it is a tool laid on top of the game rather than one of the
 * game's own screens.
 */
import {
  GIGAHACK_WINDOWS, gigaHack, gigaHackLayout, saveGigaHackLayout, setGigaHack,
  type GigaHackEntry, type GigaHackId,
} from "../gd/gigahack.ts";

const ACCENT = "#7df9c4";
let root: HTMLDivElement | undefined;
let actionHandler: ((action: string) => void) | undefined;
/** the toggle waiting for a key to be bound to it */
let binding: GigaHackId | undefined;
const repaint: (() => void)[] = [];

/** the scene on screen handles the menu's buttons (record, screenshot, ...) */
export function setGigaHackActionHandler(fn: ((action: string) => void) | undefined) { actionHandler = fn; }
export function gigaHackOpen(): boolean { return !!root && root.style.display !== "none"; }

function keyName(code: string): string {
  return code.replace(/^Key|^Digit/, "").replace(/^Arrow/, "");
}

function entryRow(e: GigaHackEntry): HTMLElement {
  const pad = "sub" in e && e.sub ? "22px" : "10px";
  if (e.kind === "note") {
    const n = document.createElement("div");
    n.textContent = e.label;
    n.style.cssText = "padding:5px 10px 7px;opacity:.55;font-size:11px;max-width:200px";
    return n;
  }
  if (e.kind === "button") {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = e.label;
    b.title = e.hint;
    b.dataset.action = e.action;
    b.style.cssText = `display:block;width:calc(100% - 20px);margin:5px 10px;padding:5px 8px;border-radius:5px;`
      + `border:1px solid ${ACCENT}55;background:${ACCENT}1c;color:inherit;font:inherit;cursor:pointer`;
    b.addEventListener("click", () => {
      if (e.action === "resetLayout") { gigaHackLayout().pos = {}; saveGigaHackLayout(); rebuild(); return; }
      if (e.action === "clearBinds") { gigaHackLayout().binds = {}; saveGigaHackLayout(); for (const p of repaint) p(); return; }
      actionHandler?.(e.action);
    });
    return b;
  }
  const row = document.createElement("div");
  row.title = e.hint;
  row.dataset.label = e.label.toLowerCase();
  row.style.cssText = `display:flex;align-items:center;gap:8px;padding:6px 10px 6px ${pad};cursor:pointer;user-select:none`;
  row.addEventListener("mouseenter", () => { row.style.background = "rgba(255,255,255,.07)"; });
  row.addEventListener("mouseleave", () => { row.style.background = "none"; });
  const text = document.createElement("span");
  text.textContent = e.label;
  text.style.flex = "1";
  if (e.kind === "toggle") {
    const dot = document.createElement("span");
    dot.style.cssText = `width:10px;height:10px;border-radius:3px;flex:none;border:1px solid ${ACCENT}`;
    const key = document.createElement("span");
    key.style.cssText = "font-size:10px;opacity:.7;padding:0 4px;border-radius:3px;border:1px solid rgba(255,255,255,.25)";
    const paint = () => {
      const on = gigaHack()[e.id] === true;
      dot.style.background = on ? ACCENT : "transparent";
      text.style.opacity = on ? "1" : ".6";
      row.setAttribute("aria-pressed", String(on));
      const bound = gigaHackLayout().binds[e.id];
      key.textContent = binding === e.id ? "press a key" : bound ? keyName(bound) : "";
      key.style.display = key.textContent ? "inline" : "none";
    };
    repaint.push(paint);
    row.setAttribute("role", "button");
    row.addEventListener("click", () => { setGigaHack({ [e.id]: !gigaHack()[e.id] }); paint(); });
    row.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      binding = binding === e.id ? undefined : e.id;
      for (const p of repaint) p();
    });
    row.append(dot, text, key);
    paint();
  } else if (e.kind === "slider") {
    row.style.cursor = "default";
    const value = document.createElement("span");
    value.style.cssText = "font-variant-numeric:tabular-nums;opacity:.8;min-width:34px;text-align:right";
    const input = document.createElement("input");
    input.type = "range";
    input.min = String(e.min); input.max = String(e.max); input.step = String(e.step);
    input.style.cssText = `width:84px;accent-color:${ACCENT}`;
    const paint = () => {
      const v = gigaHack()[e.id] as number;
      input.value = String(v);
      value.textContent = v.toFixed(2);
    };
    input.addEventListener("input", () => { setGigaHack({ [e.id]: Number(input.value) }); paint(); applyOpacity(); });
    row.append(text, input, value);
    paint();
  } else {
    row.style.cursor = "default";
    const sel = document.createElement("select");
    sel.style.cssText = "background:#1b2233;color:inherit;border:1px solid rgba(255,255,255,.2);border-radius:4px;font:inherit;padding:1px 3px";
    e.options.forEach((o, i) => {
      const opt = document.createElement("option");
      opt.value = String(i); opt.textContent = o;
      sel.appendChild(opt);
    });
    sel.value = String(gigaHack()[e.id]);
    sel.addEventListener("change", () => setGigaHack({ [e.id]: Number(sel.value) }));
    row.append(text, sel);
  }
  return row;
}

function applyOpacity() {
  if (!root) return;
  for (const w of root.querySelectorAll<HTMLElement>("[data-window]")) {
    w.style.background = `rgba(14,18,28,${gigaHack().menuOpacity})`;
  }
}

function build(): HTMLDivElement {
  repaint.length = 0;
  const el = document.createElement("div");
  el.id = "giga-hack";
  el.style.cssText = "position:fixed;inset:0;z-index:50;display:none;pointer-events:none;"
    + "font:13px/1.35 ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;color:#e8ecf4";
  const bar = document.createElement("div");
  bar.style.cssText = "position:absolute;top:8px;left:50%;transform:translateX(-50%);display:flex;gap:8px;align-items:center;"
    + `padding:4px 8px 4px 14px;border-radius:7px;background:rgba(14,18,28,.92);border:1px solid ${ACCENT}59;pointer-events:auto`;
  const title = document.createElement("span");
  title.textContent = "Giga-Hack";
  title.style.cssText = `font-weight:700;letter-spacing:.06em;color:${ACCENT}`;
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "Search";
  search.style.cssText = "width:130px;padding:3px 7px;border-radius:5px;border:1px solid rgba(255,255,255,.2);"
    + "background:#1b2233;color:inherit;font:inherit;outline:none";
  bar.append(title, search);
  el.appendChild(bar);

  const windows: HTMLElement[] = [];
  let col = 0, top = 48;
  for (const w of GIGAHACK_WINDOWS) {
    const win = document.createElement("div");
    win.dataset.window = w.title;
    win.style.cssText = "position:absolute;min-width:212px;border-radius:7px;overflow:hidden;pointer-events:auto;"
      + "border:1px solid rgba(255,255,255,.12);box-shadow:0 6px 22px rgba(0,0,0,.45)";
    const saved = gigaHackLayout().pos[w.title];
    const height = 34 + w.entries.length * 30;
    if (top + height > innerHeight - 10 && top > 48) { col++; top = 48; }
    win.style.left = `${saved ? saved.x : 12 + col * 224}px`;
    win.style.top = `${saved ? saved.y : top}px`;
    top += height + 10;
    const head = document.createElement("div");
    head.textContent = w.title;
    head.style.cssText = `padding:6px 10px;font-weight:700;background:${ACCENT}24;color:${ACCENT};cursor:grab;user-select:none`;
    // drag a window by its title; where it is left is remembered
    head.addEventListener("pointerdown", (ev) => {
      const ox = ev.clientX - win.offsetLeft, oy = ev.clientY - win.offsetTop;
      head.setPointerCapture(ev.pointerId);
      const move = (m: PointerEvent) => {
        win.style.left = `${Math.max(0, Math.min(innerWidth - 60, m.clientX - ox))}px`;
        win.style.top = `${Math.max(0, Math.min(innerHeight - 30, m.clientY - oy))}px`;
      };
      const up = () => {
        head.removeEventListener("pointermove", move);
        head.removeEventListener("pointerup", up);
        gigaHackLayout().pos[w.title] = { x: win.offsetLeft, y: win.offsetTop };
        saveGigaHackLayout();
      };
      head.addEventListener("pointermove", move);
      head.addEventListener("pointerup", up);
    });
    win.appendChild(head);
    for (const e of w.entries) win.appendChild(entryRow(e));
    windows.push(win);
    el.appendChild(win);
  }
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    for (const win of windows) {
      let any = false;
      for (const row of win.querySelectorAll<HTMLElement>("[data-label]")) {
        const hit = !q || row.dataset.label!.includes(q);
        row.style.display = hit ? "flex" : "none";
        any ||= hit;
      }
      win.style.display = any || !q ? "block" : "none";
    }
  });
  // a click or a key in the menu is not one for the game underneath
  for (const type of ["pointerdown", "pointerup", "pointermove", "click", "touchstart", "wheel"]) {
    el.addEventListener(type, (ev) => { if (ev.target !== el) ev.stopPropagation(); });
  }
  for (const type of ["keydown", "keyup"]) {
    search.addEventListener(type, (ev) => { if ((ev as KeyboardEvent).code !== "Tab") ev.stopPropagation(); });
  }
  document.body.appendChild(el);
  return el;
}

function rebuild() {
  const open = gigaHackOpen();
  root?.remove();
  root = build();
  applyOpacity();
  root.style.display = open ? "block" : "none";
}

export function toggleGigaHack(show?: boolean) {
  if (!root) { root = build(); applyOpacity(); }
  const open = show ?? root.style.display === "none";
  root.style.display = open ? "block" : "none";
  if (!open) binding = undefined;
}

/** Tab opens and closes the menu on every screen; bound keys flip their toggles */
export function installGigaHack() {
  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    if (binding) {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== "Escape" && e.code !== "Tab") gigaHackLayout().binds[binding] = e.code;
      else delete gigaHackLayout().binds[binding];
      binding = undefined;
      saveGigaHackLayout();
      for (const p of repaint) p();
      return;
    }
    if (e.code === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      toggleGigaHack();
      return;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    for (const [id, code] of Object.entries(gigaHackLayout().binds)) {
      if (code !== e.code) continue;
      setGigaHack({ [id]: !gigaHack()[id as GigaHackId] });
      for (const p of repaint) p();
    }
  }, true);
}
