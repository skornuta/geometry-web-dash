/**
 * Online levels: search the Geometry Dash level server and play what it returns.
 *
 * **This screen is the port's own design**, not a decoded `LevelSearchLayer` /
 * `LevelBrowserLayer`: those two layers (and `LevelInfoLayer` behind them) were
 * not read out of the binary. It is assembled from the game's own art — the
 * gradient background, the difficulty faces, the download / like / length
 * icons, the bigFont and goldFont — so it sits with the rest of the game, but
 * no position or size here is a native measurement.
 *
 * The data is real: `gd/online.ts` talks to the server through the relay
 * (`proxy/`), and a chosen level goes down the same path a dropped `.gmd`
 * does (`?custom=1`).
 */
import type { Renderer } from "../engine/renderer.ts";
import { createTexture, loadImage, type SpriteFrame } from "../engine/atlas.ts";
import { LoadedFont } from "../engine/bmfont.ts";
import { SceneFade } from "../engine/transition.ts";
import { ASSET, BASE } from "../assetBase.ts";
import { resolveView } from "../gd/camera.ts";
import { storeCustomLevel } from "../gd/gmd.ts";
import { HD } from "../gd/sheets.ts";
import {
  LENGTH_NAMES, downloadLevel, searchLevels, type Difficulty, type OnlineLevel, type SearchPage,
} from "../gd/online.ts";
import { MenuHost, MenuItem, UiMenu } from "../ui/controls.ts";
import { drawLabel } from "../ui/optionsMenu.ts";
import { UiSprites, drawNineSlice, drawUiSprite, fromGdUi, screenBounds, type LooseTexture } from "../ui/sprites.ts";

type Loose = LooseTexture & { frame: SpriteFrame };

async function loadLoose(renderer: Renderer, url: string): Promise<Loose> {
  const img = await loadImage(url);
  return {
    tex: createTexture(renderer.ctx, img), texW: img.width, texH: img.height,
    frame: { x: 0, y: 0, w: img.width, h: img.height, rotated: false, offsetX: 0, offsetY: 0, sourceW: img.width, sourceH: img.height },
  };
}

const FACE: Record<Difficulty, string> = {
  na: "difficulty_00_btn_001.png",
  easy: "difficulty_01_btn_001.png",
  normal: "difficulty_02_btn_001.png",
  hard: "difficulty_03_btn_001.png",
  harder: "difficulty_04_btn_001.png",
  insane: "difficulty_05_btn_001.png",
  "demon-hard": "difficulty_06_btn_001.png",
  "demon-easy": "difficulty_07_btn_001.png",
  "demon-medium": "difficulty_08_btn_001.png",
  "demon-insane": "difficulty_09_btn_001.png",
  "demon-extreme": "difficulty_10_btn_001.png",
  auto: "difficulty_auto_btn_001.png",
};

const FRAMES = [
  ...Object.values(FACE), "GJ_arrow_03_001.png", "GJ_arrow_01_001.png", "GJ_playBtn2_001.png",
  "GJ_downloadsIcon_001.png", "GJ_likesIcon_001.png", "GJ_timeIcon_001.png", "GJ_starsIcon_001.png",
  "gj_findBtn_001.png",
];

// --- the port's own layout, in design units (480 x 320 view, origin centred) ---
const ROWS = 5;
const ROW_H = 40;
const LIST_W = 380;
const LIST_Y = -22;
const LIST_H = ROWS * ROW_H;
const FIELD_Y = 122;
const FIELD_W = 250;
const FIELD_H = 26;
/** the gradient's tint — the blue the game's online screens share */
const BG: readonly [number, number, number] = [0, 102 / 255, 1];

const LAST_QUERY = "gd-online-query";

const compact = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : `${n}`;

export async function startOnlineLevels(renderer: Renderer) {
  const fade = new SceneFade(renderer);
  const sprites = await UiSprites.load(renderer, ["GJ_GameSheet03-hd"]);
  sprites.requireAll(FRAMES);
  const [gradient, panel, font, goldFont] = await Promise.all([
    loadLoose(renderer, `${ASSET}GJ_gradientBG-hd.png`),
    loadLoose(renderer, `${ASSET}square02_001-hd.png`),
    LoadedFont.load(renderer, `${ASSET}bigFont-hd.fnt`, `${ASSET}bigFont-hd.png`),
    LoadedFont.load(renderer, `${ASSET}goldFont-hd.fnt`, `${ASSET}goldFont-hd.png`),
  ]);

  const whiteCanvas = document.createElement("canvas");
  whiteCanvas.width = whiteCanvas.height = 2;
  const wg = whiteCanvas.getContext("2d")!;
  wg.fillStyle = "#fff";
  wg.fillRect(0, 0, 2, 2);
  const white = createTexture(renderer.ctx, whiteCanvas);
  const whiteFrame: SpriteFrame = { x: 0, y: 0, w: 2, h: 2, rotated: false, offsetX: 0, offsetY: 0, sourceW: 2, sourceH: 2 };
  /** a flat black rect at an opacity */
  const rect = (cx: number, cy: number, w: number, h: number, a: number) =>
    renderer.draw(white, 2, 2, whiteFrame, cx, cy, w, h, 0, 0, 0, 0, a);

  // --- state ---
  let query = "";
  try { query = sessionStorage.getItem(LAST_QUERY) ?? ""; } catch { /* private mode */ }
  /** every level fetched for `query` so far, in server order */
  let levels: OnlineLevel[] = [];
  let total = 0;
  let serverPage = 0;
  let exhausted = false;
  /** index of the first row shown */
  let top = 0;
  let status = "";
  let busy = false;
  let request = 0;

  const fetchMore = async () => {
    if (busy || exhausted) return;
    busy = true;
    status = "Loading...";
    const mine = ++request;
    try {
      // nothing typed: the featured list, as the game's own front page shows
      const page: SearchPage = await searchLevels(query, serverPage, query ? 0 : 6);
      if (mine !== request) return;
      levels = levels.concat(page.levels);
      total = Math.max(page.total, levels.length);
      serverPage++;
      if (page.levels.length === 0 || levels.length >= total) { exhausted = true; total = levels.length; }
      status = levels.length ? "" : "No levels found.";
    } catch (e) {
      if (mine !== request) return;
      exhausted = true;
      status = "Could not reach the level server.";
      console.error("online levels:", e);
    } finally {
      if (mine === request) { busy = false; rebuildRows(); }
    }
  };

  const search = (q: string) => {
    query = q.trim();
    try { sessionStorage.setItem(LAST_QUERY, query); } catch { /* private mode */ }
    request++;
    busy = false;
    levels = []; total = 0; serverPage = 0; exhausted = false; top = 0;
    rebuildRows();
    void fetchMore();
  };

  const play = async (level: OnlineLevel) => {
    if (busy || fade.leaving) return;
    busy = true;
    status = `Downloading ${level.name}...`;
    try {
      const custom = await downloadLevel(level.id);
      storeCustomLevel({ ...custom, name: level.name });
      fade.go(() => { location.href = "?custom=1"; });
    } catch (e) {
      status = e instanceof DOMException
        ? "That level is too large for this browser to hold."
        : "Could not download that level.";
      console.error("online level download:", e);
      busy = false;
    }
  };

  // --- controls ---
  const corner = new UiMenu("onlineCorner");
  const back = corner.add(new MenuItem({
    id: "back", frame: sprites.require("GJ_arrow_03_001.png"), sizeMult: 1.6,
    onActivate: () => fade.go(() => { location.href = BASE; }),
  }));
  const nav = new UiMenu("onlineNav");
  const prev = nav.add(new MenuItem({
    id: "prev", frame: sprites.require("GJ_arrow_03_001.png"), sizeMult: 1.6,
    onActivate: () => { top = Math.max(0, top - ROWS); rebuildRows(); },
  }));
  const next = nav.add(new MenuItem({
    id: "next", frame: sprites.require("GJ_arrow_03_001.png"), sizeMult: 1.6,
    onActivate: () => {
      if (top + ROWS >= levels.length && exhausted) return;
      top += ROWS;
      if (top + ROWS > levels.length) void fetchMore();
      rebuildRows();
    },
  }));
  const find = nav.add(new MenuItem({
    id: "find", frame: sprites.require("gj_findBtn_001.png"), spriteScale: 0.8,
    onActivate: () => search(field.value),
  }));
  const rows = new UiMenu("onlineRows");
  const rebuildRows = () => {
    rows.items.length = 0;
    levels.slice(top, top + ROWS).forEach((level, i) => {
      rows.add(new MenuItem({
        id: `play-${level.id}`, frame: sprites.require("GJ_playBtn2_001.png"), spriteScale: 0.42,
        x: LIST_W / 2 - 26, y: LIST_Y + LIST_H / 2 - ROW_H * (i + 0.5),
        onActivate: () => { void play(level); },
      }));
    });
  };

  const viewScale = () => resolveView(renderer.canvas.width, renderer.canvas.height).scale;
  const host = new MenuHost(renderer.canvas, [corner, nav, rows], viewScale);

  // --- the text field: a real <input>, laid over the canvas where the box is drawn ---
  const field = document.createElement("input");
  field.type = "search";
  field.value = query;
  field.placeholder = "Search by name or level ID";
  field.maxLength = 40;
  field.autocapitalize = "off";
  field.spellcheck = false;
  field.setAttribute("aria-label", "Search online levels");
  Object.assign(field.style, {
    position: "fixed", zIndex: "5", border: "0", outline: "0", background: "transparent",
    color: "#fff", textAlign: "center", fontFamily: "'Pusab', 'Arial Rounded MT Bold', Arial, sans-serif",
    fontWeight: "bold", padding: "0", margin: "0",
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(field);
  field.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { search(field.value); field.blur(); }
    if (e.key === "Escape") field.blur();
  });
  const placeField = (scale: number) => {
    const c = renderer.canvas;
    const r = c.getBoundingClientRect();
    const k = (r.width / c.width) * scale; // CSS pixels per design unit
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    field.style.left = `${cx - (FIELD_W / 2) * k}px`;
    field.style.top = `${cy - (FIELD_Y + FIELD_H / 2) * k}px`;
    field.style.width = `${FIELD_W * k}px`;
    field.style.height = `${FIELD_H * k}px`;
    field.style.fontSize = `${12 * k}px`;
  };

  addEventListener("keydown", (e) => {
    if (fade.leaving) return;
    if (e.code === "Escape") { e.preventDefault(); back.onActivate?.(); }
    else if (e.code === "ArrowRight") next.onActivate?.();
    else if (e.code === "ArrowLeft") prev.onActivate?.();
    else if (e.code === "Slash" || e.code === "Enter") { e.preventDefault(); field.focus(); }
  });

  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    renderer.resize();
    const { scale, viewW, viewH } = resolveView(renderer.canvas.width, renderer.canvas.height);
    const s = screenBounds(viewW, viewH);
    placeField(scale);

    const bp = fromGdUi(s.left + 24, s.top - 23, viewW, viewH);
    back.x = bp.x; back.y = bp.y;
    prev.x = -LIST_W / 2 - 22; prev.y = LIST_Y;
    next.x = LIST_W / 2 + 22; next.y = LIST_Y;
    find.x = FIELD_W / 2 + 26; find.y = FIELD_Y;
    host.update(dt);

    renderer.camera = { x: 0, y: 0, scale };
    renderer.begin();
    renderer.draw(gradient.tex, gradient.texW, gradient.texH, gradient.frame,
      0, 0, viewW + 10, viewH + 10, 0, BG[0], BG[1], BG[2], 1);

    // search field and list panel: the game's dark rounded square
    // (the field is shorter than the square's own corners, so it is a flat rect)
    rect(0, FIELD_Y, FIELD_W + 16, FIELD_H + 4, 0.5);
    drawNineSlice(renderer, panel, 0, LIST_Y, LIST_W + 12, LIST_H + 12, { a: 0.5 });

    const shown = levels.slice(top, top + ROWS);
    shown.forEach((level, i) => {
      const y = LIST_Y + LIST_H / 2 - ROW_H * (i + 0.5);
      const x0 = -LIST_W / 2;
      if (i % 2 === 1) rect(0, y, LIST_W, ROW_H, 0.2);
      drawUiSprite(renderer, sprites.require(FACE[level.difficulty]), x0 + 22, y + 3, { scale: 0.62 });
      if (level.stars > 0) {
        drawLabel(renderer, font, `${level.stars}`, x0 + 19, y - 14, 0.28, 1);
        drawUiSprite(renderer, sprites.require("GJ_starsIcon_001.png"), x0 + 26, y - 14, { scale: 0.42 });
      }
      const nameW = font.measure(level.name) * HD * 0.48;
      drawLabel(renderer, font, level.name, x0 + 44, y + 10, nameW > 200 ? 0.48 * 200 / nameW : 0.48, -1);
      drawLabel(renderer, goldFont, `By ${level.author}`, x0 + 44, y - 3, 0.42, -1);
      // length, downloads, likes
      let x = x0 + 44;
      const stat = (icon: string, text: string) => {
        drawUiSprite(renderer, sprites.require(icon), x + 5, y - 14, { scale: 0.42 });
        drawLabel(renderer, font, text, x + 12, y - 14, 0.26, -1);
        x += 16 + font.measure(text) * HD * 0.26 + 8;
      };
      stat("GJ_timeIcon_001.png", LENGTH_NAMES[level.length]);
      stat("GJ_downloadsIcon_001.png", compact(level.downloads));
      stat("GJ_likesIcon_001.png", compact(level.likes));
      const song = level.songId ? level.songName : "";
      if (song) {
        const sw = font.measure(song) * HD * 0.22;
        drawLabel(renderer, font, song, LIST_W / 2 - 52, y - 14, sw > 110 ? 0.22 * 110 / sw : 0.22, 1, "middle", 0.75);
      }
    });
    for (const it of rows.items) it.draw(renderer, rows.x, rows.y);

    if (status) drawLabel(renderer, font, status, 0, levels.length ? LIST_Y - LIST_H / 2 - 16 : LIST_Y, 0.4);
    else if (levels.length) {
      drawLabel(renderer, goldFont, `${top + 1} to ${Math.min(top + ROWS, levels.length)} of ${total}`,
        0, LIST_Y - LIST_H / 2 - 16, 0.5);
    }

    drawUiSprite(renderer, sprites.require("GJ_arrow_03_001.png"), back.x, back.y, { scale: back.scale });
    if (top > 0) drawUiSprite(renderer, sprites.require("GJ_arrow_03_001.png"), prev.x, prev.y, { scale: prev.scale });
    if (top + ROWS < levels.length || !exhausted) {
      drawUiSprite(renderer, sprites.require("GJ_arrow_03_001.png"), next.x, next.y, { scale: next.scale, flipX: true });
    }
    drawUiSprite(renderer, sprites.require("gj_findBtn_001.png"), find.x, find.y, { scale: 0.8 * find.scale });

    fade.draw(dt, scale, viewW, viewH);
    renderer.flush();
    requestAnimationFrame(loop);
  };

  rebuildRows();
  void fetchMore();
  loop();

  (window as unknown as Record<string, unknown>).__online = {
    get info() {
      return { query, status, busy, top, total, levels: levels.map((l) => ({ id: l.id, name: l.name })) };
    },
    search,
  };
}
