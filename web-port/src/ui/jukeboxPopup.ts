/**
 * Jukebox's popup, laid out after the Geode mod's (`gd/jukebox.ts`): the
 * game's brown panel with its gold corners, the level's own song on top, the
 * stored NONGs under it — name, artist, where it is hosted, a checkbox for
 * the one that plays and a trash can — and the close, delete-all and add
 * buttons round the edge. It is drawn with the game's own sprites and fonts
 * on a 2D canvas laid over the page, so the level page and the pause menu
 * open the same popup without sharing a renderer.
 *
 * APPROXIMATION: the mod's own art (its pixel "Jukebox" logo, the disc
 * button) is not the game's and is not copied: the title is in the gold
 * font and the disc is drawn here. Its settings and Discord buttons are left
 * out.
 */
import { ASSET } from "../assetBase.ts";
import { parseAtlas, loadImageRaw, type Atlas, type SpriteFrame } from "../engine/atlas.ts";
import { parseBMFont, type BMFont } from "../engine/bmfont.ts";
import {
  activeNongId, activeNongInfo, addNong, downloadHosted, isSfxKey, hostedNongs, nongsFor, removeNong, setActiveNong, storedSongCount,
  type HostedNong, type Nong,
} from "../gd/jukebox.ts";
import { FONT } from "./gigaHackMenu.ts";

const HD = 0.5;
/** the popup's size, in the game's points (the screen is 320 high) */
const W = 420, H = 280, VIEW_H = 320;

interface Font { f: BMFont; img: HTMLImageElement; tints: Map<string, HTMLCanvasElement> }
interface Assets {
  sheet: HTMLImageElement; atlas: Atlas; panel: HTMLImageElement;
  big: Font; gold: Font; chat: Font;
}
let assets: Promise<Assets> | undefined;
function load(): Promise<Assets> {
  const font = async (name: string): Promise<Font> => ({
    f: parseBMFont(await (await fetch(`${ASSET}${name}-hd.fnt`)).text()),
    img: await loadImageRaw(`${ASSET}${name}-hd.png`), tints: new Map(),
  });
  return assets ??= (async () => ({
    atlas: parseAtlas(await (await fetch(`${ASSET}GJ_GameSheet03-hd.plist`)).text()),
    sheet: await loadImageRaw(`${ASSET}GJ_GameSheet03-hd.png`),
    panel: await loadImageRaw(`${ASSET}GJ_square01-hd.png`),
    big: await font("bigFont"), gold: await font("goldFont"), chat: await font("chatFont"),
  }))().catch((e) => { assets = undefined; throw e; });
}

let root: HTMLDivElement | undefined;
export function jukeboxOpen(): boolean { return !!root; }
export function closeJukebox() { root?.remove(); root = undefined; }

/**
 * The disc button that opens the popup. The mod puts it on the corner of the
 * level page's song panel; the caller places it.
 */
export function jukeboxButton(onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.title = "Jukebox: play another song in this one's place";
  b.setAttribute("aria-label", "Jukebox");
  // a record: black vinyl with its grooves and shine, a pink-to-orange label, white rim
  const disc = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>"
    + "<defs><linearGradient id='l' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='%23ff5fa2'/><stop offset='1' stop-color='%23ffb02e'/></linearGradient></defs>"
    + "<circle cx='32' cy='32' r='30' fill='%23fff'/><circle cx='32' cy='32' r='27' fill='%2317171c'/>"
    + "<g fill='none' stroke='%233a3a44' stroke-width='1.2'><circle cx='32' cy='32' r='23'/><circle cx='32' cy='32' r='19.5'/><circle cx='32' cy='32' r='16'/></g>"
    + "<path d='M32 5a27 27 0 0 1 19 8L42 22a14 14 0 0 0-10-4z' fill='%23fff' opacity='.22'/>"
    + "<path d='M32 59a27 27 0 0 1-19-8l9-9a14 14 0 0 0 10 4z' fill='%23fff' opacity='.12'/>"
    + "<circle cx='32' cy='32' r='11.5' fill='url(%23l)'/><circle cx='32' cy='32' r='11.5' fill='none' stroke='%23fff' stroke-width='1.2' opacity='.7'/>"
    + "<circle cx='32' cy='32' r='3' fill='%2317171c'/></svg>";
  b.style.cssText = "position:fixed;z-index:20;display:none;width:34px;height:34px;padding:0;border:0;border-radius:50%;cursor:pointer;"
    + "filter:drop-shadow(0 2px 2px rgba(0,0,0,.55));transform:translate(-50%,-50%);transition:transform .12s;"
    + `background:url("data:image/svg+xml,${disc}") center/contain no-repeat`;
  b.addEventListener("pointerenter", () => { b.style.transform = "translate(-50%,-50%) scale(1.15) rotate(20deg)"; });
  b.addEventListener("pointerleave", () => { b.style.transform = "translate(-50%,-50%)"; });
  b.addEventListener("click", (ev) => { ev.stopPropagation(); b.blur(); onClick(); });
  for (const t of ["mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend"]) {
    b.addEventListener(t, (ev) => ev.stopPropagation());
  }
  document.body.appendChild(b);
  return b;
}

/** one of a level's songs or sounds: the id Jukebox files it under, and what to call it */
export interface JukeEntry { song: number; name: string; artist: string }

type Row =
  | { kind: "default" }
  | { kind: "stored"; n: Nong }
  | { kind: "hosted"; h: HostedNong };

/**
 * Open the popup for `song` (the mod's id: minus the level number for one of
 * the game's own tracks). `levelId` marks the songs an index lists as verified
 * for that level; `onChange` runs whenever the song that plays changes.
 */
export function openJukebox(
  first: JukeEntry[], onChange: () => void, levelId?: number, more?: Promise<JukeEntry[]>,
) {
  closeJukebox();
  const entries = [...first];
  let song = entries[0].song, original = entries[0];
  /** the list of the level's songs and sounds, rather than one song's NONGs */
  let multi = entries.length > 1;
  /** what plays for each entry that has a NONG chosen */
  const playing = new Map<number, string>();
  const shade = root = document.createElement("div");
  shade.style.cssText = "position:fixed;inset:0;z-index:30;background:rgba(0,0,0,.55);touch-action:none";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  shade.append(canvas);
  document.body.appendChild(shade);
  // the game listens on the window: nothing typed or clicked here reaches it
  for (const t of ["keydown", "keyup", "keypress", "mousedown", "mouseup", "click", "pointerdown", "pointerup",
    "touchstart", "touchend"]) shade.addEventListener(t, (ev) => ev.stopPropagation());

  let a: Assets | undefined;
  let stored: Nong[] = [], hosted: HostedNong[] = [], count = 0;
  let scroll = 0, maxScroll = 0, status = "Fetching indexes...";
  const busy = new Set<string>();
  let buttons: { x: number; y: number; w: number; h: number; go: () => void; clip?: boolean }[] = [];
  /** canvas pixels per point, and the popup's top-left corner in points */
  let k = 1, ox = 0, oy = 0;
  let listTop = 0, listBottom = 0;

  const g = canvas.getContext("2d")!;
  const sprite = (name: string, cx: number, cy: number, s = 1, flipX = false, flipY = false, alpha = 1) => {
    const f = a!.atlas.get(name) as SpriteFrame | undefined;
    if (!f) return { w: 0, h: 0 };
    const w = f.w * HD * s, h = f.h * HD * s;
    g.save();
    g.globalAlpha = alpha;
    g.translate(cx + f.offsetX * HD * s * (flipX ? -1 : 1), cy - f.offsetY * HD * s * (flipY ? -1 : 1));
    g.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    if (f.rotated) {
      // stored a quarter turn clockwise in the sheet
      g.rotate(-Math.PI / 2);
      g.drawImage(a!.sheet, f.x, f.y, f.h, f.w, -h / 2, -w / 2, h, w);
    } else g.drawImage(a!.sheet, f.x, f.y, f.w, f.h, -w / 2, -h / 2, w, h);
    g.restore();
    return { w: f.sourceW * HD * s, h: f.sourceH * HD * s };
  };
  const tinted = (font: Font, color: string): CanvasImageSource => {
    if (color === "#ffffff") return font.img;
    let c = font.tints.get(color);
    if (!c) {
      c = document.createElement("canvas");
      c.width = font.img.width; c.height = font.img.height;
      const t = c.getContext("2d")!;
      t.drawImage(font.img, 0, 0);
      t.globalCompositeOperation = "multiply";
      t.fillStyle = color; t.fillRect(0, 0, c.width, c.height);
      t.globalCompositeOperation = "destination-in";
      t.drawImage(font.img, 0, 0);
      font.tints.set(color, c);
    }
    return c;
  };
  const textWidth = (font: Font, s: string, scale: number) => {
    let w = 0;
    for (const ch of s) w += (font.f.glyphs.get(ch.codePointAt(0)!)?.xadvance ?? 0) * HD * scale;
    return w;
  };
  /** a line of the game's text; `align` -1 left, 0 centre, 1 right; shrunk to fit `maxW` */
  const text = (font: Font, s: string, x: number, cy: number, scale: number, align = -1, color = "#ffffff", maxW = 0) => {
    let w = textWidth(font, s, scale);
    if (maxW && w > maxW) { scale *= maxW / w; w = maxW; }
    const img = tinted(font, color);
    let pen = align === 0 ? x - w / 2 : align === 1 ? x - w : x;
    const top = cy - font.f.lineHeight * HD * scale / 2;
    for (const ch of s) {
      const gl = font.f.glyphs.get(ch.codePointAt(0)!);
      if (!gl) continue;
      if (gl.w && gl.h) {
        g.drawImage(img, gl.x, gl.y, gl.w, gl.h, pen + gl.xoffset * HD * scale, top + gl.yoffset * HD * scale,
          gl.w * HD * scale, gl.h * HD * scale);
      }
      pen += gl.xadvance * HD * scale;
    }
  };
  /** cocos's default nine-slice: the texture's thirds */
  const nine = (img: HTMLImageElement, x: number, y: number, w: number, h: number) => {
    const tw = img.width / 3, th = img.height / 3, bw = tw * HD, bh = th * HD;
    const xs = [x, x + bw, x + w - bw], ws = [bw, w - 2 * bw, bw];
    const ys = [y, y + bh, y + h - bh], hs = [bh, h - 2 * bh, bh];
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
      g.drawImage(img, c * tw, r * th, tw, th, xs[c], ys[r], ws[c] + 0.5, hs[r] + 0.5);
    }
  };
  const box = (x: number, y: number, w: number, h: number, fill: string, stroke = "") => {
    g.beginPath();
    g.roundRect(x, y, w, h, 4);
    g.fillStyle = fill; g.fill();
    if (stroke) { g.lineWidth = 1.5; g.strokeStyle = stroke; g.stroke(); }
  };

  type Line = Row | { kind: "label"; text: string; gold: boolean };
  /** the scrolling part, in the mod's order: stored, then the index's */
  const lines = (): Line[] => {
    const rest = hosted.filter((h) => !stored.some((n) => n.indexId === h.key));
    const out: Line[] = stored.length ? stored.map((n): Line => ({ kind: "stored", n }))
      : [{ kind: "label", text: "You have no stored NONGs :(", gold: false }];
    out.push({ kind: "label", text: "Download nongs", gold: true });
    if (rest.length) out.push(...rest.map((h): Line => ({ kind: "hosted", h })));
    else out.push({ kind: "label", text: status || `No downloadable NONGs for this ${isSfxKey(song) ? "sound" : "song"}`, gold: false });
    return out;
  };
  const live = () => { const id = activeNongId(song); return stored.some((n) => n.id === id) ? id : null; };

  const CELL_H = 52, CELL_GAP = 4, INNER_X = 44, INNER_W = 332;
  const cell = (r: Row, y: number, clip: boolean) => {
    const x = INNER_X + 6, w = INNER_W - 12;
    const act = live();
    const on = r.kind === "default" ? act === null : r.kind === "stored" && r.n.id === act;
    const verified = levelId !== undefined && (r.kind === "hosted" ? r.h.verifiedLevels.includes(levelId)
      : r.kind === "stored" && !!r.n.verifiedLevels?.includes(levelId));
    box(x, y, w, CELL_H, "rgb(76,42,25)", verified ? "#fdc82b" : "");
    if (verified) {
      const tw = textWidth(a!.gold, "Verified For Level", 0.35) + 8;
      box(x + w - tw - 1, y - 10, tw, 11, "#fdc82b");
      text(a!.gold, "Verified For Level", x + w - tw / 2 - 1, y - 4.5, 0.35, 0);
    }
    const name = r.kind === "default" ? original.name || "Original song" : r.kind === "stored" ? r.n.name : r.h.name;
    const artist = r.kind === "default" ? original.artist : r.kind === "stored" ? r.n.artist : r.h.artist;
    const source = r.kind === "default" ? "" : r.kind === "stored" ? (r.n.source ? `hosted: ${r.n.source}` : "local file")
      : `hosted: ${r.h.source}`;
    const tx = x + 10, tw = w - 86;
    text(a!.big, name, tx, y + (source ? 13 : 17), 0.5, -1, on && r.kind !== "default" ? "#bcfece" : "#ffffff", tw);
    if (artist) text(a!.gold, artist, tx, y + (source ? 29 : 36), 0.5, -1, "#ffffff", tw);
    if (source) text(a!.big, source, tx, y + 43, 0.32, -1, "#a2bfff", tw);
    // the checkbox, and a trash can or a download arrow
    const cy = y + CELL_H / 2, bx = x + w - 56;
    const key = r.kind === "hosted" ? r.h.key : "";
    const pick = () => {
      if (r.kind === "default") { setActiveNong(song, null); changed(); }
      else if (r.kind === "stored") { setActiveNong(song, r.n.id); changed(); }
      else fetchHosted(r.h);
    };
    if (busy.has(key) && key) text(a!.big, "...", bx + 32, cy, 0.6, 0);
    else if (r.kind !== "hosted") {
      sprite(on ? "GJ_checkOn_001.png" : "GJ_checkOff_001.png", bx, cy, 0.75);
      buttons.push({ x: bx - 15, y: cy - 15, w: 30, h: 30, go: pick, clip });
    }
    if (r.kind === "stored") {
      sprite("GJ_trashBtn_001.png", bx + 32, cy, 0.7);
      buttons.push({ x: bx + 18, y: cy - 15, w: 30, h: 30, clip,
        go: () => { void removeNong(r.n.id).then(() => { changed(); }); } });
    } else if (r.kind === "hosted" && !busy.has(key)) {
      sprite("GJ_downloadBtn_001.png", bx + 32, cy, 0.7);
      buttons.push({ x: bx + 18, y: cy - 15, w: 30, h: 30, go: () => fetchHosted(r.h), clip });
    }
  };

  // (one repaint a frame, however many events ask for one)
  let queued = false;
  const draw = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (root === shade) paint(); });
  };
  /** the list of the level's songs and sounds; a row opens that one's NONGs */
  const paintMulti = () => {
    box(INNER_X, 40, INNER_W, H - 68, "rgba(0,0,0,.28)");
    listTop = 44; listBottom = 40 + H - 68 - 4;
    const ROW_H = 44;
    maxScroll = Math.max(0, entries.length * (ROW_H + CELL_GAP) + 8 - (listBottom - listTop));
    scroll = Math.min(maxScroll, Math.max(0, scroll));
    g.save();
    g.beginPath(); g.rect(INNER_X, listTop, INNER_W, listBottom - listTop); g.clip();
    entries.forEach((e, i) => {
      const y = listTop + 4 + i * (ROW_H + CELL_GAP) - scroll;
      if (y + ROW_H < listTop || y > listBottom) return;
      const x = INNER_X + 6, w = INNER_W - 12, now = playing.get(e.song);
      box(x, y, w, ROW_H, "rgb(76,42,25)");
      text(a!.big, now ?? e.name, x + 10, y + 14, 0.5, -1, now ? "#bcfece" : "#ffffff", w - 70);
      text(a!.gold, now ? `replaces ${e.name}` : e.artist || (isSfxKey(e.song) ? "Sound effect" : "Song"), x + 10, y + 31, 0.42, -1, "#ffffff", w - 70);
      sprite("GJ_arrow_03_001.png", x + w - 26, y + ROW_H / 2, 0.55, true);
      buttons.push({ x, y, w, h: ROW_H, go: () => select(e), clip: true });
    });
    g.restore();
  };
  const paint = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const cw = shade.clientWidth, ch = shade.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (!a) return;
    // the game's points: 320 down the screen, the popup in the middle
    k = Math.min(canvas.height / VIEW_H, canvas.width / (W + 60));
    ox = (canvas.width / k - W) / 2; oy = (canvas.height / k - H) / 2;
    g.setTransform(k, 0, 0, k, ox * k, oy * k);
    buttons = [];
    nine(a.panel, 0, 0, W, H);
    // the gold corners (`dailyLevelCorner_001`, drawn for the bottom left)
    const c = a.atlas.get("dailyLevelCorner_001.png");
    if (c) {
      const hw = c.sourceW * HD / 2, hh = c.sourceH * HD / 2;
      sprite("dailyLevelCorner_001.png", hw, H - hh);
      sprite("dailyLevelCorner_001.png", W - hw, H - hh, 1, true);
      sprite("dailyLevelCorner_001.png", hw, hh, 1, false, true);
      sprite("dailyLevelCorner_001.png", W - hw, hh, 1, true, true);
    }
    text(a.gold, "Jukebox", W / 2, 20, 1.15, 0);
    sprite("GJ_closeBtn_001.png", 4, 4, 0.8);
    buttons.push({ x: -14, y: -14, w: 36, h: 36, go: closeJukebox });
    if (multi) {
      paintMulti();
      text(a.chat, `This level uses ${entries.length} songs and sounds. Pick one to change it.`, W / 2, H - 12, 0.6, 0, "#dcdcdc", W - 110);
      return;
    }
    if (entries.length > 1) {
      sprite("backArrowPlain_01_001.png", 22, H / 2, 0.75);
      buttons.push({ x: 4, y: H / 2 - 20, w: 36, h: 40, go: () => { multi = true; scroll = 0; void names(); draw(); } });
    }
    // the inner list: the level's own song, then the stored NONGs
    box(INNER_X, 40, INNER_W, H - 68, "rgba(0,0,0,.28)");
    cell({ kind: "default" }, 46, false);
    text(a.gold, "Stored NONGs", W / 2, 46 + CELL_H + 12, 0.5, 0);
    listTop = 46 + CELL_H + 22; listBottom = 40 + H - 68 - 4;
    const all = lines();
    const heightOf = (l: Line) => (l.kind === "label" ? 22 : CELL_H + CELL_GAP);
    maxScroll = Math.max(0, all.reduce((t, l) => t + heightOf(l), 0) + 12 - (listBottom - listTop));
    scroll = Math.min(maxScroll, Math.max(0, scroll));
    g.save();
    g.beginPath(); g.rect(INNER_X, listTop, INNER_W, listBottom - listTop); g.clip();
    let y = listTop + 10 - scroll;
    for (const l of all) {
      const h = heightOf(l);
      if (y + h > listTop - 12 && y < listBottom) {
        if (l.kind === "label") {
          if (l.gold) text(a.gold, l.text, W / 2, y + 8, 0.5, 0);
          else text(a.big, l.text, W / 2, y + 8, 0.35, 0, "#dcdcdc", INNER_W - 30);
        } else cell(l, y, true);
      }
      y += h;
    }
    g.restore();
    // the edge buttons: delete everything stored for this song, add a file
    if (stored.length) {
      sprite("GJ_deleteIcon_001.png", W - 20, H - 96, 0.9);
      buttons.push({ x: W - 36, y: H - 112, w: 32, h: 32, go: () => {
        if (confirm("Are you sure you want to delete all nongs for this song?")) {
          void Promise.all(stored.map((n) => removeNong(n.id))).then(() => { changed(); });
        }
      } });
    }
    sprite("GJ_plusBtn_001.png", W - 20, H - 24, 0.75);
    buttons.push({ x: W - 38, y: H - 42, w: 36, h: 36, go: () => file.click() });
    text(a.chat, `Storing ${count} unique song ID${count === 1 ? "" : "s"}.`, W / 2, H - 12, 0.6, 0, "#dcdcdc", W - 110);
  };

  const refresh = async () => {
    const mine = song;
    const got = await nongsFor(mine).catch(() => []);
    count = await storedSongCount().catch(() => 0);
    if (mine === fresh()) stored = got;
    if (root === shade) draw();
  };
  const changed = () => { onChange(); void refresh(); };
  const fresh = () => song;
  const fetchHosted = (h: HostedNong) => {
    if (busy.has(h.key)) return;
    busy.add(h.key); status = `Downloading ${h.name}...`; draw();
    void downloadHosted(h)
      .then(() => { status = ""; })
      .catch(() => { status = "That song could not be downloaded."; })
      .finally(() => { busy.delete(h.key); changed(); });
  };

  // --- adding a file from the device: the picker, then its name and offset ---
  const file = document.createElement("input");
  file.type = "file";
  file.accept = "audio/*,.mp3,.ogg,.wav,.m4a,.flac";
  file.style.display = "none";
  shade.append(file);
  file.addEventListener("change", () => {
    const f = file.files?.[0];
    if (!f) return;
    const form = document.createElement("div");
    form.style.cssText = "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(340px,88vw);"
      + "display:flex;flex-direction:column;gap:8px;padding:14px;border-radius:10px;background:#5a2d12;"
      + `border:2px solid #ffb400;box-shadow:0 8px 30px rgba(0,0,0,.6);font-family:${FONT};font-size:13px;color:#fff`;
    const field = (ph: string, value = "", type = "text") => {
      const i = document.createElement("input");
      i.type = type; i.placeholder = ph; i.value = value;
      i.style.cssText = "border:1px solid rgba(255,255,255,.3);border-radius:6px;background:rgba(0,0,0,.4);color:#fff;font:inherit;padding:6px 8px";
      return i;
    };
    const name = field("Song name", f.name.replace(/\.[^.]+$/, "")), artist = field("Artist");
    const offset = field("Start offset (ms)", "", "number");
    offset.title = "Where in the file the level's music begins, in milliseconds";
    const btn = (label: string, bg: string) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.style.cssText = `border:0;border-radius:6px;padding:6px 14px;font:inherit;font-weight:800;cursor:pointer;color:#fff;background:${bg}`;
      return b;
    };
    const ok = btn("Add", "#3fa34d"), cancel = btn("Cancel", "#8a8a8a");
    const line = document.createElement("div");
    line.style.cssText = "display:flex;gap:8px;justify-content:flex-end";
    line.append(cancel, ok);
    const title = document.createElement("div");
    title.textContent = "Add a song from this device";
    title.style.cssText = "font-weight:800;font-size:15px";
    form.append(title, name, artist, offset, line);
    shade.append(form);
    name.focus();
    const done = () => { form.remove(); file.value = ""; };
    cancel.addEventListener("click", done);
    ok.addEventListener("click", () => {
      void addNong({ song, name: name.value || f.name, artist: artist.value, offsetMs: parseFloat(offset.value) || 0, audio: f })
        .then(() => { status = ""; changed(); })
        .catch(() => { status = "This browser would not store the file."; draw(); });
      done();
    });
  });

  // --- input ---
  const at = (ev: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    const sx = canvas.width / r.width;
    return { x: (ev.clientX - r.left) * sx / k - ox, y: (ev.clientY - r.top) * sx / k - oy };
  };
  let dragY: number | null = null, dragged = false;
  canvas.addEventListener("pointerdown", (ev) => { dragY = ev.clientY; dragged = false; });
  canvas.addEventListener("pointermove", (ev) => {
    if (dragY === null || !maxScroll) return;
    const d = (dragY - ev.clientY) * (canvas.height / canvas.getBoundingClientRect().height) / k;
    if (Math.abs(d) > 3 || dragged) { dragged = true; scroll += d; dragY = ev.clientY; draw(); }
  });
  canvas.addEventListener("pointerup", (ev) => {
    dragY = null;
    if (dragged) return;
    const p = at(ev);
    for (let i = buttons.length - 1; i >= 0; i--) {
      const b = buttons[i];
      if (b.clip && (p.y < listTop || p.y > listBottom)) continue;
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) { b.go(); return; }
    }
    if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) closeJukebox();
  });
  shade.addEventListener("wheel", (ev) => { ev.stopPropagation(); scroll += ev.deltaY * 0.4; draw(); }, { passive: true });
  const onResize = () => { if (root === shade) draw(); else removeEventListener("resize", onResize); };
  addEventListener("resize", onResize);

  const names = async () => {
    for (const e of entries) {
      const n = await activeNongInfo(e.song).catch(() => null);
      if (n) playing.set(e.song, n.name); else playing.delete(e.song);
    }
    if (root === shade) draw();
  };
  /** show one song's NONGs: the stored ones, and the index's (sounds have none) */
  const show = () => {
    const mine = song;
    stored = []; hosted = []; scroll = 0;
    status = isSfxKey(song) ? "" : "Fetching indexes...";
    void refresh();
    if (isSfxKey(song)) return;
    void hostedNongs(song, levelId)
      .then((list) => { if (song === mine) { hosted = list; status = ""; } })
      .catch(() => { if (song === mine) status = "The song index could not be reached"; })
      .finally(() => { if (root === shade) draw(); });
  };
  const select = (e: JukeEntry) => { song = e.song; original = e; multi = false; show(); draw(); };
  void load().then((got) => { a = got; if (root === shade) draw(); }).catch(() => { closeJukebox(); });
  if (multi) void names(); else show();
  // the level's other songs and sounds, once the caller has them
  void more?.then((extra) => {
    for (const e of extra) if (!entries.some((x) => x.song === e.song)) entries.push(e);
    if (root === shade) draw();
  }).catch(() => {});
}
