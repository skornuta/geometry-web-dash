/**
 * The Giga-Hack menu, opened with Tab: a row of narrow windows across the top
 * of the screen, one per category, in the manner of the PC mod menus. A hack
 * is a line of text — lit in the accent colour while it is on; its options
 * stay folded under it behind the arrow on its right. Windows drag by their
 * title and fold when it is clicked. It is drawn in the DOM, over the canvas,
 * because it is a tool laid on top of the game rather than one of its screens.
 */
import "@fontsource-variable/nunito";
import {
  GIGAHACK_ACCENTS, GIGAHACK_CHEATS, GIGAHACK_WINDOWS, gigaHack, gigaHackLayout, saveGigaHackLayout, setGigaHack,
  type GigaHackEntry, type GigaHackId,
} from "../gd/gigahack.ts";

const WIDTH = 190, GAP = 4, ROW = 22;
const TEXT = "#d6d6d6";
export const FONT = '"Nunito Variable",Nunito,ui-rounded,system-ui,sans-serif';
let root: HTMLDivElement | undefined;
let actionHandler: ((action: string) => void) | undefined;
/** the hack waiting for a key to be bound to it */
let binding: GigaHackId | undefined;
/** hacks whose options are unfolded (not remembered between visits) */
const unfolded = new Set<string>();
const repaint: (() => void)[] = [];

/** the scene on screen handles the menu's buttons (record, screenshot, ...) */
export function setGigaHackActionHandler(fn: ((action: string) => void) | undefined) { actionHandler = fn; }
export function gigaHackOpen(): boolean { return !!root && root.style.display !== "none" && closing === undefined; }

const accent = () => GIGAHACK_ACCENTS[gigaHack().accent]?.color ?? GIGAHACK_ACCENTS[0].color;
const keyName = (code: string) => code.replace(/^Key|^Digit/, "").replace(/^Arrow/, "");
const paintAll = () => { for (const p of repaint) p(); };

function css<T extends HTMLElement>(el: T, text: string): T { el.style.cssText = text; return el; }

function baseRow(e: { hint: string; label: string }, sub: boolean): HTMLDivElement {
  const row = document.createElement("div");
  row.title = e.hint;
  row.dataset.label = e.label.toLowerCase();
  css(row, `position:relative;display:flex;align-items:center;height:${ROW}px;padding:0 6px 0 ${sub ? 16 : 9}px;`
    + "cursor:pointer;user-select:none;white-space:nowrap");
  row.addEventListener("mouseenter", () => { row.style.background = "rgba(255,255,255,.07)"; });
  row.addEventListener("mouseleave", () => { row.style.background = "none"; });
  return row;
}

function entryRow(e: GigaHackEntry, sub: boolean, options: HTMLElement | null): HTMLElement {
  if (e.kind === "note") {
    const n = document.createElement("div");
    n.textContent = e.label;
    return css(n, "padding:4px 9px 6px;opacity:.5;font-size:10px;white-space:normal");
  }
  if (e.kind === "button") {
    const row = baseRow(e, false);
    row.dataset.action = e.action;
    row.style.justifyContent = "center";
    row.textContent = e.label;
    row.addEventListener("click", () => {
      if (e.action === "resetLayout") { gigaHackLayout().pos = {}; gigaHackLayout().closed = {}; saveGigaHackLayout(); rebuild(); return; }
      if (e.action === "clearBinds") { gigaHackLayout().binds = {}; saveGigaHackLayout(); paintAll(); return; }
      if (e.action === "disableCheats") { setGigaHack(Object.fromEntries(GIGAHACK_CHEATS.map((id) => [id, false]))); paintAll(); return; }
      row.style.color = accent();
      setTimeout(() => { row.style.color = ""; }, 160);
      actionHandler?.(e.action);
    });
    return row;
  }
  const row = baseRow(e, sub);
  const text = document.createElement("span");
  text.textContent = e.label;
  css(text, "flex:1;overflow:hidden;text-overflow:ellipsis");
  if (e.kind === "toggle") {
    // the mark on the right edge: a bar, or a corner triangle when there are options behind it
    const mark = document.createElement("span");
    css(mark, options
      ? "width:0;height:0;border-style:solid;border-width:0 0 9px 9px;border-color:transparent;margin:9px 0 0 2px;padding:0;cursor:pointer;flex:none"
      : "width:3px;height:14px;flex:none;margin-left:4px");
    const key = css(document.createElement("span"), "font-size:9px;opacity:.75;padding:1px 3px;margin-left:4px;border-radius:2px;border:1px solid rgba(255,255,255,.3)");
    repaint.push(() => {
      const on = gigaHack()[e.id] === true;
      const c = on ? accent() : "#6a6a6a";
      if (options) mark.style.borderBottomColor = c; else mark.style.background = c;
      text.style.color = on ? accent() : "";
      row.setAttribute("aria-pressed", String(on));
      const bound = gigaHackLayout().binds[e.id];
      key.textContent = binding === e.id ? "key?" : bound ? keyName(bound) : "";
      key.style.display = key.textContent ? "inline" : "none";
    });
    row.setAttribute("role", "button");
    row.addEventListener("click", () => { setGigaHack({ [e.id]: !gigaHack()[e.id] }); paintAll(); });
    row.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      binding = binding === e.id ? undefined : e.id;
      paintAll();
    });
    row.append(text, key, mark);
    if (options) {
      // the corner triangle unfolds this hack's options; so does a right-hand click zone
      const zone = css(document.createElement("span"), "position:absolute;right:0;top:0;bottom:0;width:22px;cursor:pointer");
      zone.title = "Options";
      const show = () => { options.style.display = unfolded.has(e.id) ? "block" : "none"; };
      zone.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (!unfolded.delete(e.id)) unfolded.add(e.id);
        show();
      });
      row.appendChild(zone);
      show();
    }
  } else if (e.kind === "slider") {
    row.style.cursor = "default";
    row.style.height = `${ROW + 12}px`;
    row.style.flexWrap = "wrap";
    row.style.alignContent = "center";
    const value = css(document.createElement("span"), "font-variant-numeric:tabular-nums;opacity:.85");
    const input = document.createElement("input");
    input.type = "range";
    input.min = String(e.min); input.max = String(e.max); input.step = String(e.step);
    css(input, "width:100%;height:10px;margin:1px 0 0");
    const paint = () => {
      const v = gigaHack()[e.id] as number;
      input.value = String(v);
      input.style.accentColor = accent();
      value.textContent = e.step >= 1 ? String(v) : v.toFixed(2);
    };
    repaint.push(paint);
    input.addEventListener("input", () => { setGigaHack({ [e.id]: Number(input.value) }); paint(); applyTheme(); });
    row.append(text, value, input);
  } else if (e.kind === "color") {
    row.style.cursor = "default";
    const input = css(document.createElement("input"), "width:34px;height:16px;padding:0;border:1px solid rgba(255,255,255,.25);background:none;cursor:pointer");
    input.type = "color";
    const paint = () => { input.value = String(gigaHack()[e.id]); };
    repaint.push(paint);
    paint();
    input.addEventListener("input", () => setGigaHack({ [e.id]: input.value }));
    row.append(text, input);
  } else if (e.kind === "text") {
    row.style.cursor = "default";
    const input = css(document.createElement("input"),
      "flex:1;min-width:0;background:#1d1d1d;color:inherit;border:1px solid rgba(255,255,255,.15);font:inherit;font-size:11px;padding:1px 4px;outline:none");
    input.type = "text";
    input.placeholder = e.label;
    input.value = String(gigaHack()[e.id]);
    input.addEventListener("input", () => setGigaHack({ [e.id]: input.value }));
    for (const type of ["keydown", "keyup"]) input.addEventListener(type, (ev) => { if ((ev as KeyboardEvent).code !== "Tab") ev.stopPropagation(); });
    row.append(input);
  } else {
    row.style.cursor = "default";
    const sel = css(document.createElement("select"),
      "max-width:96px;background:#1d1d1d;color:inherit;border:1px solid rgba(255,255,255,.18);border-radius:3px;font:inherit;font-size:11px;padding:0 2px");
    e.options.forEach((o, i) => {
      const opt = document.createElement("option");
      opt.value = String(i); opt.textContent = o;
      sel.appendChild(opt);
    });
    sel.value = String(gigaHack()[e.id]);
    sel.addEventListener("change", () => { setGigaHack({ [e.id]: Number(sel.value) }); applyTheme(); paintAll(); });
    row.append(text, sel);
  }
  return row;
}

function applyTheme() {
  if (!root) return;
  for (const w of root.querySelectorAll<HTMLElement>("[data-window]")) {
    w.style.background = `rgba(43,43,43,${gigaHack().menuOpacity})`;
    (w.firstElementChild as HTMLElement).style.background = accent();
  }
}

function build(): HTMLDivElement {
  repaint.length = 0;
  const el = css(document.createElement("div"), "position:fixed;inset:0;z-index:50;display:none;pointer-events:none;"
    + `font:600 13px/1 ${FONT};color:${TEXT}`);

  // the search box sits in a window of its own, first in the row
  const windows: { title: string; body: HTMLElement; win: HTMLElement }[] = [];
  const search = document.createElement("input");
  const all = [{ title: "Giga-Hack", entries: [] as GigaHackEntry[] }, ...GIGAHACK_WINDOWS];
  for (const w of all) {
    const win = document.createElement("div");
    win.dataset.window = w.title;
    css(win, `position:absolute;width:${WIDTH}px;overflow:hidden;pointer-events:auto;box-shadow:0 2px 10px rgba(0,0,0,.45)`);
    const saved = gigaHackLayout().pos[w.title];
    if (saved) { win.style.left = `${saved.x}px`; win.style.top = `${saved.y}px`; }

    const head = document.createElement("div");
    const dash = css(document.createElement("span"), "position:absolute;left:8px;font-weight:700");
    dash.textContent = "\u2013";
    head.append(dash, w.title);
    css(head, `position:relative;height:${ROW}px;line-height:${ROW}px;text-align:center;font-weight:800;font-size:14px;color:#fff;`
      + "cursor:grab;user-select:none");
    const body = document.createElement("div");
    body.style.cssText = "max-height:calc(100vh - 60px);overflow-y:auto;scrollbar-width:thin;padding:2px 0 3px";
    body.style.display = gigaHackLayout().closed[w.title] ? "none" : "block";
    // the title drags the window; a click without a drag folds it
    head.addEventListener("pointerdown", (ev) => {
      const ox = ev.clientX - win.offsetLeft, oy = ev.clientY - win.offsetTop;
      let moved = false;
      head.setPointerCapture(ev.pointerId);
      const move = (m: PointerEvent) => {
        if (!moved && Math.abs(m.clientX - ev.clientX) + Math.abs(m.clientY - ev.clientY) < 4) return;
        moved = true;
        win.style.left = `${Math.max(0, Math.min(innerWidth - 40, m.clientX - ox))}px`;
        win.style.top = `${Math.max(0, Math.min(innerHeight - ROW, m.clientY - oy))}px`;
      };
      const up = () => {
        head.removeEventListener("pointermove", move);
        head.removeEventListener("pointerup", up);
        if (moved) gigaHackLayout().pos[w.title] = { x: win.offsetLeft, y: win.offsetTop };
        else {
          const closed = body.style.display !== "none";
          body.style.display = closed ? "none" : "block";
          if (closed) gigaHackLayout().closed[w.title] = true; else delete gigaHackLayout().closed[w.title];
        }
        saveGigaHackLayout();
      };
      head.addEventListener("pointermove", move);
      head.addEventListener("pointerup", up);
    });
    win.append(head, body);

    if (w.title === "Giga-Hack") {
      search.type = "search";
      search.placeholder = "Search";
      css(search, "display:block;width:calc(100% - 8px);margin:3px 4px;padding:3px 6px;"
        + "border:0;background:#1d1d1d;color:inherit;font:inherit;outline:none;box-sizing:border-box");
      const note = css(document.createElement("div"), "padding:2px 9px 6px;opacity:.5;font-size:10px;line-height:1.35;white-space:normal");
      note.textContent = "Tab opens the menu. Right-click a hack to bind a key. Click a title to fold its window.";
      body.append(search, note);
    }
    for (let i = 0; i < w.entries.length; i++) {
      const e = w.entries[i];
      // the entries marked `sub` after this one are its options
      let n = i + 1;
      while (n < w.entries.length && "sub" in w.entries[n] && (w.entries[n] as { sub?: boolean }).sub) n++;
      const options = n > i + 1 ? css(document.createElement("div"), "background:#222;box-shadow:inset 2px 0 0 #555") : null;
      body.appendChild(entryRow(e, false, options));
      if (options) {
        for (let k = i + 1; k < n; k++) options.appendChild(entryRow(w.entries[k], true, null));
        body.appendChild(options);
        i = n - 1;
      }
    }
    windows.push({ title: w.title, body, win });
    el.appendChild(win);
  }
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    for (const { title, body, win } of windows) {
      if (title === "Giga-Hack") continue;
      let any = false;
      for (const row of body.querySelectorAll<HTMLElement>("[data-label]")) {
        const hit = !q || row.dataset.label!.includes(q);
        row.style.display = hit ? "flex" : "none";
        any ||= hit;
      }
      // a match inside folded options shows them
      for (const box of body.querySelectorAll<HTMLElement>(":scope > div:not([data-label])")) {
        if (q) box.style.display = "block";
      }
      win.style.display = any || !q ? "block" : "none";
    }
    if (!q) rebuild();
  });
  // a click or a key in the menu is not one for the game underneath
  for (const type of ["pointerdown", "pointerup", "pointermove", "click", "touchstart", "wheel", "contextmenu"]) {
    el.addEventListener(type, (ev) => { if (ev.target !== el) ev.stopPropagation(); });
  }
  for (const type of ["keydown", "keyup"]) {
    search.addEventListener(type, (ev) => { if ((ev as KeyboardEvent).code !== "Tab") ev.stopPropagation(); });
  }
  document.body.appendChild(el);
  return el;
}

/**
 * Windows nobody has dragged sit in a row across the top; the ones that do not
 * fit go under the shortest column. Needs the menu on screen, to measure it.
 */
function arrange() {
  if (!root) return;
  const columns = Math.max(1, Math.floor((innerWidth - GAP) / (WIDTH + GAP)));
  const bottom: number[] = new Array(columns).fill(GAP);
  for (const win of root.querySelectorAll<HTMLElement>("[data-window]")) {
    if (gigaHackLayout().pos[win.dataset.window!]) continue;
    let col = bottom.findIndex((b) => b === GAP);
    if (col < 0) col = bottom.indexOf(Math.min(...bottom));
    win.style.left = `${GAP + col * (WIDTH + GAP)}px`;
    win.style.top = `${bottom[col]}px`;
    bottom[col] += win.offsetHeight + GAP;
  }
}

function rebuild() {
  const open = gigaHackOpen();
  root?.remove();
  root = build();
  paintAll();
  applyTheme();
  root.style.display = open ? "block" : "none";
  if (open) arrange();
}

let closing: ReturnType<typeof setTimeout> | undefined;
/**
 * The menu's entrance: every window rises from below the screen and settles in
 * place, one a moment after the other from left to right. Leaving is a quick
 * drop and fade.
 */
function animate(open: boolean) {
  if (!root) return;
  const wins = [...root.querySelectorAll<HTMLElement>("[data-window]")]
    .sort((a, b) => a.offsetLeft - b.offsetLeft || a.offsetTop - b.offsetTop);
  const ms = gigaHack().menuAnimation;
  wins.forEach((w, i) => {
    if (ms <= 0) { w.style.transition = ""; w.style.transform = ""; w.style.opacity = "1"; return; }
    if (open) {
      w.style.transition = "none";
      w.style.transform = `translateY(${innerHeight - w.offsetTop}px)`;
      w.style.opacity = "0";
      void w.offsetHeight;
      w.style.transition = `transform ${ms}ms cubic-bezier(.16,1,.3,1) ${i * 28}ms, opacity ${ms * 0.6}ms ease-out ${i * 28}ms`;
      w.style.transform = "";
      w.style.opacity = "1";
    } else {
      w.style.transition = `transform ${ms * 0.5}ms ease-in, opacity ${ms * 0.5}ms ease-in`;
      w.style.transform = "translateY(40px)";
      w.style.opacity = "0";
    }
  });
}

export function toggleGigaHack(show?: boolean) {
  if (!root) rebuild();
  const open = show ?? (root!.style.display === "none" || closing !== undefined);
  clearTimeout(closing);
  closing = undefined;
  if (open) {
    root!.style.display = "block";
    paintAll();
    arrange();
    animate(true);
  } else {
    binding = undefined;
    const ms = gigaHack().menuAnimation;
    if (ms <= 0) { root!.style.display = "none"; return; }
    animate(false);
    closing = setTimeout(() => { closing = undefined; root!.style.display = "none"; }, ms * 0.5);
  }
}

/** Tab opens and closes the menu on every screen; bound keys flip their hacks */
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
      paintAll();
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
      paintAll();
    }
  }, true);
}

let toast: HTMLElement | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
/** a short note in the menu's own style, bottom centre */
export function gigaHackToast(text: string) {
  if (!toast) {
    toast = css(document.createElement("div"), `position:fixed;left:50%;bottom:36px;transform:translateX(-50%);z-index:60;`
      + `padding:7px 14px;background:rgba(43,43,43,.95);color:#fff;font:700 14px/1 ${FONT};pointer-events:none;`
      + "transition:opacity .2s;box-shadow:0 2px 10px rgba(0,0,0,.45)");
    document.body.appendChild(toast);
  }
  toast.textContent = text;
  toast.style.borderBottom = `3px solid ${accent()}`;
  toast.style.opacity = "1";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast!.style.opacity = "0"; }, 2200);
}
