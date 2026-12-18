/**
 * Online levels: search the Geometry Dash level server, browse the results and
 * play one. Three screens in one scene, after the game's own three layers:
 *
 *  - **search** (`LevelSearchLayer`): the text field with its clear / search
 *    buttons, the Quick Search buttons, and the difficulty and length filters;
 *  - **browse** (`LevelBrowserLayer`): the framed, scrolling list of level
 *    cells, ten to a page, with the page arrows and the "1 to 10 of N" counter;
 *  - **info** (`LevelInfoLayer`): one level, with the play button, its stats,
 *    the two progress bars and its song.
 *
 * **What is and is not measured.** The structure, the art (the game's own
 * sprites, nine-slices and fonts), the panel sizes and tints of the search
 * screen, the list's 356 x 220 box, the 90-unit cells and their two row colours
 * are the game's. The exact positions inside each screen were laid out against
 * the real screens by eye, not read out of `LevelSearchLayer::init` /
 * `LevelCell::loadCustomLevelCell` / `LevelInfoLayer::init`; they are marked
 * APPROXIMATION where they stand. Three Quick Search buttons differ on purpose:
 * Followed and Friends need an account, so Featured and Sent stand there.
 *
 * The data is real: `gd/online.ts` talks to the server through the relay
 * (`proxy/`), and a chosen level goes down the same path a dropped `.gmd`
 * does (`?custom=1`).
 */
import { createTexture } from "../engine/atlas.ts";
import { progressRing } from "../ui/pressSpinner.ts";
import type { Renderer } from "../engine/renderer.ts";
import { LoadedFont } from "../engine/bmfont.ts";
import { SceneFade } from "../engine/transition.ts";
import { ASSET, BASE } from "../assetBase.ts";
import { resolveView } from "../gd/camera.ts";
import { storeCustomLevel } from "../gd/gmd.ts";
import { onlineLevelOrbs, orbsAt } from "../gd/currency.ts";
import { isCreator, leaderboard, searchProfiles, session, type BoardPlayer } from "../gd/account.ts";
import { AccountScreens, loadAccountArt, type AccountArt } from "../ui/accountScreens.ts";
import { IconSheets } from "../gd/iconSheets.ts";
import { ICON_COUNTS, iconFrames } from "../gd/icons.ts";
import { drawPlayerIcon } from "../ui/playerIcon.ts";
import { rateBoard, sortBoard, type BoardSort } from "../gd/boardSort.ts";
import { loadDemonTiers, tierLabel } from "../gd/demonTiers.ts";
import { deleteSaved, getSaved, listSaved, saveLevel } from "../gd/savedLevels.ts";
import { HD } from "../gd/sheets.ts";
import {
  ONLINE_LEVELS, LENGTH_NAMES, isClassic, downloadLevel, emptySearch, searchLevels,
  type Difficulty, type OnlineLevel, type SearchRequest,
} from "../gd/online.ts";
import { onlineProgress } from "../gd/onlineProgress.ts";
import { MenuHost, MenuItem, UiMenu, toDesignSpace } from "../ui/controls.ts";
import { UiSprites, drawUiSprite, loadLooseTexture, type LooseTexture, type UiFrame } from "../ui/sprites.ts";
import { wrapLines } from "../ui/endLevelMenu.ts";
import { closeJukebox, jukeboxButton, jukeboxOpen, openJukebox, type JukeEntry } from "../ui/jukeboxPopup.ts";
import { activeNongInfo, levelAudio, sfxKey } from "../gd/jukebox.ts";
import { decodeLevelString } from "../gd/level.ts";

type Rgb = readonly [number, number, number];
const rgb = (r: number, g: number, b: number): Rgb => [r / 255, g / 255, b / 255];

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
/** the coin behind a rated level's face: featured, epic, legendary, mythic */
const RATING_COIN = ["", "GJ_featuredCoin_001.png", "GJ_epicCoin_001.png", "GJ_epicCoin2_001.png", "GJ_epicCoin3_001.png"];

/** the search screen's difficulty row: the server's `diff` value under each face */
const DIFF_FILTERS: readonly { frame: string; diff: number }[] = [
  { frame: FACE.na, diff: -1 }, { frame: FACE.easy, diff: 1 }, { frame: FACE.normal, diff: 2 },
  { frame: FACE.hard, diff: 3 }, { frame: FACE.harder, diff: 4 }, { frame: FACE.insane, diff: 5 },
  { frame: FACE["demon-hard"], diff: -2 }, { frame: FACE.auto, diff: -3 },
];

/** Quick Search: the server's search type behind each button, in the game's rows */
const QUICK: readonly { label: string; icon: string; type: number; row: number; col: number }[] = [
  { label: "Most Downloaded", icon: "GJ_sDownloadIcon_001.png", type: 1, row: 0, col: 0 },
  { label: "Most Liked", icon: "GJ_sLikeIcon_001.png", type: 2, row: 0, col: 1 },
  { label: "Trending", icon: "GJ_sTrendingIcon_001.png", type: 3, row: 1, col: 0 },
  { label: "Recent", icon: "GJ_sRecentIcon_001.png", type: 4, row: 1, col: 1 },
  { label: "Magic", icon: "GJ_sMagicIcon_001.png", type: 7, row: 1, col: 2 },
  { label: "Awarded", icon: "GJ_sStarsIcon_001.png", type: 11, row: 2, col: 0 },
  // the game has Followed and Friends here; both need an account
  { label: "Featured", icon: "GJ_sFollowedIcon_001.png", type: 6, row: 2, col: 1 },
  { label: "Sent", icon: "GJ_sModIcon_001.png", type: 27, row: 2, col: 2 },
];
const TITLES: Record<number, string> = {
  0: "Online Levels", 1: "Most Downloaded", 2: "Most Liked", 3: "Trending", 4: "Recent",
  5: "Online Levels", 6: "Featured", 7: "Magic", 11: "Awarded", 27: "Sent",
};

/** the two-line demon faces LevelInfoLayer uses ("Extreme Demon") */
const FACE_LONG: Partial<Record<string, string>> = {
  "demon-hard": "difficulty_06_btn2_001.png", "demon-easy": "difficulty_07_btn2_001.png",
  "demon-medium": "difficulty_08_btn2_001.png", "demon-insane": "difficulty_09_btn2_001.png",
  "demon-extreme": "difficulty_10_btn2_001.png",
};
const OFFICIAL_ARTISTS = [
  "ForeverBound", "DJVI", "Step", "DJVI", "DJVI", "DJVI", "Waterflame", "Waterflame", "DJVI", "DJVI",
  "Waterflame", "DJ-Nate", "Waterflame", "DJ-Nate", "DJ-Nate", "Waterflame", "Waterflame", "DJ-Nate",
  "Waterflame", "F-777", "MDK", "MDK",
];
/** `CreatorLayer`'s fifteen buttons, row by row from the top left */
const CREATOR = [
  "create", "saved", "highscore", "challenge", "versus",
  "map", "daily", "weekly", "event", "gauntlets",
  "featured", "lists", "paths", "mapPacks", "search",
].map((n) => `GJ_${n}Btn_001.png`);

const FRAMES = [
  ...Object.values(FACE), ...RATING_COIN.filter(Boolean), ...QUICK.map((q) => q.icon),
  ...CREATOR, "GJ_deleteBtn_001.png", "GJ_lock_open_001.png", "secretDoorBtn_open_001.png",
  "GJ_arrow_01_001.png", "GJ_arrow_03_001.png", "GJ_playBtn2_001.png", "GJ_sideArt_001.png",
  "GJ_downloadsIcon_001.png", "GJ_likesIcon_001.png", "GJ_timeIcon_001.png", "GJ_starsIcon_001.png",
  "GJ_moonsIcon_001.png", "GJ_longBtn03_001.png", "GJ_longBtn04_001.png", "GJ_longBtn05_001.png",
  "GJ_longBtn06_001.png", "GJ_longBtn07_001.png", "GJ_table_top_001.png", "GJ_table_bottom_001.png",
  "GJ_table_side_001.png", "GJ_updateBtn_001.png", "GJ_demonIcon_001.png",
  "GJ_checkOff_001.png", "gj_findBtn_001.png", "gj_folderBtn_001.png", "gj_heartOn_001.png", "GJ_infoIcon_001.png", "GJ_trashBtn_001.png", "usercoin_small01_001.png", "currencyOrbIcon_001.png", "GJ_infoBtn_001.png",
  ...Object.values(FACE_LONG) as string[],
];

// ---- the search screen (cocos points on a 320-high view; x from the centre) ----
/** `GJ_gradientBG` tint shared by the game's online layers */
const BG = rgb(0, 102, 255);
const PANEL_W = 365;
const BAR = { y: 290, h: 40, color: rgb(0, 56, 141) };
const FIELD = { x: -71.5, w: 210, h: 30, color: rgb(0, 39, 98) };
const QUICK_PANEL = { y: 200, h: 115, color: rgb(0, 46, 117) };
const DIFF_PANEL = { y: 100, h: 52, color: rgb(0, 36, 91) };
const LEN_PANEL = { y: 50, h: 37, color: rgb(0, 31, 79) };
/** the placeholder's blue, and an unselected filter's grey */
const PLACEHOLDER = rgb(108, 153, 216);
const DIM = rgb(125, 125, 125);

// ---- the list (GJListLayer 356 x 220 of 90-unit LevelCells) ----
const LIST = { w: 356, h: 220, y: 160 };
const CELL_H = 90;
const LIST_BG = rgb(191, 114, 62);
const CELL_ODD = rgb(161, 88, 44);
const CELL_EVEN = rgb(194, 114, 62);
const SONG_PINK = rgb(255, 132, 211);
const SONG_BLUE = rgb(39, 206, 250);
const VIEW_BTN = { x: 311, y: 45, w: 64, h: 28 };
/** the leaderboard's rows (the game's GJScoreCell is 40 high) and its three orders */
const SCORE_H = 40;
const SORTS: { id: BoardSort; tab: string; title: string }[] = [
  { id: "stars", tab: "Stars", title: "Top Stars" },
  { id: "demons", tab: "Demons", title: "Top Demons" },
  { id: "hardest", tab: "Hardest", title: "Hardest Beaten" },
];
/** the difficulty face for a player's hardest level, by the server's word for it */
const HARDEST_FACE: Record<string, Difficulty> = {
  Auto: "auto", Easy: "easy", Normal: "normal", Hard: "hard", Harder: "harder", Insane: "insane",
  "Easy Demon": "demon-easy", "Medium Demon": "demon-medium", "Hard Demon": "demon-hard",
  "Insane Demon": "demon-insane", "Extreme Demon": "demon-extreme",
};

/** a control that does nothing yet. APPROXIMATION: the shade */
const SHADE = { r: 0.5, g: 0.5, b: 0.5 };

const STATE_KEY = "gd-online-state";
const OFFICIAL_SONGS = [
  "Stereo Madness", "Back On Track", "Polargeist", "Dry Out", "Base After Base", "Cant Let Go", "Jumper",
  "Time Machine", "Cycles", "xStep", "Clutterfunk", "Theory of Everything", "Electroman Adventures",
  "Clubstep", "Electrodynamix", "Hexagon Force", "Blast Processing", "Theory of Everything 2",
  "Geometrical Dominator", "Deadlocked", "Fingerdash", "Dash",
];

const compact = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : `${n}`;
const songOf = (l: OnlineLevel) => (l.songId ? l.songName : OFFICIAL_SONGS[l.officialSong] ?? "Stereo Madness");

type View = "creator" | "search" | "browse" | "info" | "scores";

interface Stored { view: View; req: SearchRequest; page: number; scroll: number; level: OnlineLevel | null; text: string; saved?: boolean }

export async function startOnlineLevels(renderer: Renderer) {
  const fade = new SceneFade(renderer);
  const sprites = await UiSprites.load(renderer, ["GJ_GameSheet03-hd", "GJ_GameSheet04-hd"]);
  sprites.requireAll(FRAMES);
  const F = (name: string): UiFrame => sprites.require(name);
  const tex = (name: string) => loadLooseTexture(renderer, `${ASSET}${name}-hd.png`);
  const [gradient, square, squareSmall, button, bar, circle, brown, alertPanel, font, goldFont, chatFont] = await Promise.all([
    tex("GJ_gradientBG"), tex("square02b_001"), tex("square02b_small"), tex("GJ_button_01"),
    tex("GJ_progressBar_001"), tex("loadingCircle"), tex("GJ_square01"), tex("square01_001"),
    LoadedFont.load(renderer, `${ASSET}bigFont-hd.fnt`, `${ASSET}bigFont-hd.png`),
    LoadedFont.load(renderer, `${ASSET}goldFont-hd.fnt`, `${ASSET}goldFont-hd.png`),
    LoadedFont.load(renderer, `${ASSET}chatFont-hd.fnt`, `${ASSET}chatFont-hd.png`),
  ]);

  // ---- drawing helpers (design space: origin at the screen centre, y up) ----
  const white = square; // any texture; `flat` samples one opaque texel of it
  const flat = (cx: number, cy: number, w: number, h: number, c: Rgb, a = 1) =>
    renderer.draw(white.tex, white.texW, white.texH,
      { x: white.texW / 2, y: white.texH / 2, w: 1, h: 1, rotated: false, offsetX: 0, offsetY: 0, sourceW: 1, sourceH: 1 },
      cx, cy, w, h, 0, c[0], c[1], c[2], a);
  /** `CCScale9Sprite` with thirds for caps, the caps shrunk to fit a box smaller than two of them */
  const nine = (t: LooseTexture, cx: number, cy: number, w: number, h: number, c: Rgb = [1, 1, 1], a = 1) => {
    const bw = Math.min((t.texW * HD) / 3, w / 2), bh = Math.min((t.texH * HD) / 3, h / 2);
    const cols = [bw, w - bw * 2, bw], rows = [bh, h - bh * 2, bh];
    let x = cx - w / 2;
    for (let i = 0; i < 3; i++) {
      let y = cy + h / 2;
      for (let j = 0; j < 3; j++) {
        if (cols[i] > 0 && rows[j] > 0) {
          renderer.draw(t.tex, t.texW, t.texH, {
            x: (t.texW * i) / 3, y: (t.texH * j) / 3, w: t.texW / 3, h: t.texH / 3,
            rotated: false, offsetX: 0, offsetY: 0, sourceW: t.texW / 3, sourceH: t.texH / 3,
          }, x + cols[i] / 2, y - rows[j] / 2, cols[i], rows[j], 0, c[0], c[1], c[2], a);
        }
        y -= rows[j];
      }
      x += cols[i];
    }
  };
  const widthOf = (f: LoadedFont, text: string, scale: number) => f.measure(text) * HD * scale;
  /** a cocos label: `scale` is the node scale, the anchor is the line box's middle */
  const label = (
    f: LoadedFont, text: string, x: number, y: number, scale: number,
    align: -1 | 0 | 1 = 0, c: Rgb = [1, 1, 1], a = 1, maxW = 0,
  ) => {
    if (maxW > 0) { const w = widthOf(f, text, scale); if (w > maxW) scale *= maxW / w; }
    const sc = HD * scale;
    f.draw(renderer, text, x, y - (f.font.base - f.font.lineHeight / 2) * sc, sc, c[0], c[1], c[2], a, align);
  };
  /** `ButtonSprite`: the green nine-slice with a caption */
  const textButton = (text: string, x: number, y: number, w: number, h: number, scale: number, k = 1) => {
    nine(button, x, y, w * k, h * k);
    label(font, text, x, y + 1 * k, scale * k, 0, [1, 1, 1], 1, (w - 10) * k);
  };

  // ---- state ----
  let view: View = "creator";
  let req: SearchRequest = emptySearch();
  /** the search screen's own filter choices (a search copies them into `req`) */
  const filters = { diffs: new Set<number>(), lengths: new Set<number>(), star: false };
  let page = 0;
  let levels: OnlineLevel[] = [];
  let total = 0;
  let status = "";
  let crown: CrownTex | null = null;
  /** the play button's height on a level's page, and the loading ring drawn on it */
  const PLAY_Y = 211, PLAY_RING = 84, DOWNLOADING = "Downloading...";
  let ring: ReturnType<typeof progressRing> | null = null;
  /** a level's download is about this many bytes for each of its objects (measured on large levels) */
  const BYTES_PER_OBJECT = 10;
  let busy = false;
  let request = 0;
  let scroll = 0; // how far the list is scrolled down from its top, in units
  let level: OnlineLevel | null = null;
  let spin = 0;
  /** the level page's info popup (the description) is open */
  let popup = false;
  const setPopup = (on: boolean) => { popup = on; layout = ""; };
  // Jukebox (`gd/jukebox.ts`): the disc on the corner of the song panel opens
  // it. The song id is the custom song's, or minus the official track's number.
  const jukeSong = (l: OnlineLevel) => l.songId || -(l.officialSong >= 0 && l.officialSong < 22 ? l.officialSong + 1 : 1);
  /** the song chosen in the open level's place, for the panel's labels */
  let nong: { name: string; artist: string; mb: number } | null = null, nongFor = 0;
  const readNong = () => {
    const l = level;
    if (!l) return;
    nongFor = l.id;
    void activeNongInfo(jukeSong(l)).then((n) => { if (level === l) nong = n; });
  };
  const levelSounds = new Map<number, Promise<JukeEntry[]>>();
  const jukeBtn = jukeboxButton(() => {
    const l = level;
    if (!l) return;
    // the level's other songs and sounds come from its own data (kept a visit, by level id)
    let rest = levelSounds.get(l.id);
    if (!rest) {
      const kept = l.version ? getSaved(l.id).catch(() => undefined) : Promise.resolve(undefined);
      levelSounds.set(l.id, rest = kept.then((k) => k && k.level.version === l.version ? k.custom : downloadLevel(l.id)).then(async (d) => {
        const lv = await decodeLevelString(d.data);
        const used = levelAudio(lv.objects);
        return [
          ...used.songs.map((id) => ({ song: id, name: d.songNames?.[id]?.name || `Song ${id}`, artist: d.songNames?.[id]?.artist ?? "" })),
          ...used.sfx.map((id) => ({ song: sfxKey(id), name: `Sound ${id}`, artist: "" })),
        ];
      }));
      rest.catch(() => { levelSounds.delete(l.id); });
    }
    openJukebox([{ song: jukeSong(l), name: songOf(l), artist: l.songId ? l.songArtist : OFFICIAL_ARTISTS[l.officialSong] ?? "" }],
      readNong, l.id, rest);
  });
  /** the panel is 298 x 87 about (0, 45.5 up from the bottom); the disc sits on its top left corner */
  const placeJuke = (scale: number, viewH: number) => {
    const c = renderer.canvas, r = c.getBoundingClientRect();
    const k = (r.width / c.width) * scale;
    jukeBtn.style.left = `${r.left + r.width / 2 - 145 * k}px`;
    jukeBtn.style.top = `${r.top + r.height / 2 - (45.5 + 40 - viewH / 2) * k}px`;
    jukeBtn.style.width = jukeBtn.style.height = `${Math.max(26, 24 * k)}px`;
  };

  const persist = () => {
    const s: Stored = { view, req, page, scroll, level, text: field.value, saved: savedMode };
    try { sessionStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch { /* private mode */ }
  };

  /** the leaderboard: every player the server lists, in the order chosen */
  let players: BoardPlayer[] = [];
  let boardSort: BoardSort = "stars";
  const maxScroll = () => Math.max(0, (view === "scores" ? players.length * SCORE_H : levels.length * CELL_H) - LIST.h);
  /** the list being browsed is the Saved Levels, not a search */
  let savedMode = false;
  /** ids with a saved copy, for the level page's Delete button */
  const savedIds = new Set<number>();
  void listSaved().then((list) => { for (const s of list) savedIds.add(s.id); layout = ""; }).catch(() => {});
  const load = async () => {
    const mine = ++request;
    busy = true; status = ""; levels = []; scroll = 0;
    try {
      if (savedMode) {
        // Saved Levels: read from this browser, the level server is not asked
        const list = await listSaved();
        if (mine !== request) return;
        levels = list.map((s) => s.level).filter(isClassic);
        savedIds.clear();
        for (const s of list) savedIds.add(s.id);
        total = levels.length;
        status = levels.length ? "" : list.length ? "Platformers are not supported yet" : "No saved levels yet";
        return;
      }
      const res = await searchLevels(req, page);
      if (mine !== request) return;
      levels = res.levels.filter(isClassic);
      total = Math.max(res.total, page * 10 + levels.length);
      status = levels.length ? "" : res.levels.length ? "Platformers are not supported yet" : "Nothing found";
    } catch (e) {
      if (mine !== request) return;
      status = "Could not reach the level server";
      console.error("online levels:", e);
    } finally {
      if (mine === request) { busy = false; persist(); }
    }
  };

  const show = (v: View) => {
    view = v;
    stopFinding();
    field.style.display = v === "search" ? "block" : "none";
    if (v !== "search") field.blur();
    layout = "";
    persist();
  };
  const loadScores = async () => {
    const mine = ++request;
    busy = true; status = ""; players = []; scroll = 0;
    try {
      const res = await leaderboard();
      if (mine !== request) return;
      players = sortBoard(res.players, boardSort);
      status = players.length ? "" : "Nobody is on the board yet";
      // demons of one difficulty are told apart by their ladder tier, once it is known
      void loadDemonTiers().then((tiers) => {
        if (mine !== request || !tiers.size) return;
        players = sortBoard(rateBoard(res.players, tiers), boardSort);
      });
    } catch {
      if (mine === request) status = "Could not load the leaderboard";
    } finally {
      if (mine === request) busy = false;
    }
  };
  const startScores = () => { show("scores"); void loadScores(); };
  const setBoardSort = (to: BoardSort) => {
    if (to === boardSort) return;
    boardSort = to;
    players = sortBoard(players, to);
    scroll = 0;
    layout = "";
  };
  const startSaved = () => {
    savedMode = true;
    page = 0;
    show("browse");
    void load();
  };
  const removeSaved = async () => {
    if (!level || busy) return;
    const id = level.id;
    await deleteSaved(id).catch(() => {});
    savedIds.delete(id);
    if (savedMode) { show("browse"); void load(); } else layout = "";
  };
  const startSearch = (type: number, query: string) => {
    savedMode = false;
    req = {
      type, query: query.trim(),
      diffs: [...filters.diffs], lengths: [...filters.lengths], star: filters.star,
    };
    page = 0;
    show("browse");
    void load();
  };
  const turnPage = (d: number) => {
    if (busy || savedMode) return;
    const next = page + d;
    if (next < 0 || (d > 0 && (page + 1) * 10 >= total)) return;
    page = next;
    void load();
  };
  const play = async () => {
    if (!level || busy || fade.leaving) return;
    busy = true;
    status = DOWNLOADING;
    // the ring around the play button: circling until the first bytes come, then
    // filling by the size the answer declares, or by the level's object count
    const vh = resolveView(renderer.canvas.width, renderer.canvas.height).viewH;
    ring?.remove();
    ring = progressRing(renderer.canvas, { fx: 0.5, fy: 1 - PLAY_Y / vh, fs: PLAY_RING / vh });
    const guess = level.objects * BYTES_PER_OBJECT;
    try {
      let custom;
      try {
        // The copy kept on this device is the level, as long as its creator has
        // not updated it since: no download at all then.
        const have = savedMode || level.version ? await getSaved(level.id).catch(() => undefined) : undefined;
        if (savedMode && !have) throw new Error("Saved level unavailable");
        custom = have && (savedMode || have.level.version === level.version) ? have.custom : await downloadLevel(level.id, (got, total) => {
          const of = total || guess;
          ring?.set(of ? Math.min(0.97, got / of) : null);
        });
        // every level opened to play goes into Saved Levels
        await saveLevel(level, custom).then(() => { savedIds.add(level!.id); }).catch((e) => console.error("saved levels:", e));
      } catch (e) {
        // the level server cannot be reached: play the saved copy, if there is one
        const kept = await getSaved(level.id).catch(() => undefined);
        if (!kept) throw e;
        custom = kept.custom;
      }
      storeCustomLevel({ ...custom, name: level.name, stars: level.stars });
      persist();
      // full, then circling while the screen fades; the level's page keeps a ring in the same place
      ring.set(1);
      ring.handOn();
      setTimeout(() => ring?.set(null), 200);
      fade.go(() => { location.href = "?custom=1"; });
    } catch (e) {
      status = e instanceof DOMException ? "That level is too large for this browser" : "Download failed";
      console.error("online level download:", e);
      busy = false;
      ring?.remove(); ring = null;
    }
  };
  const goBack = () => {
    if (fade.leaving) return;
    if (view === "info" && popup) setPopup(false);
    else if (view === "info") { status = ""; busy = false; request++; ring?.remove(); ring = null; show("browse"); }
    else if (view === "browse" && ONLINE_LEVELS) { request++; busy = false; status = ""; show(savedMode ? "creator" : "search"); }
    else if (view === "search") show("creator");
    else if (view === "scores") { request++; busy = false; status = ""; show("creator"); }
    else fade.go(() => { location.href = BASE; });
  };

  // ---- the text field: a real <input> (focus, IME, the on-screen keyboard), drawn by the canvas ----
  const field = document.createElement("input");
  field.type = "text";
  field.maxLength = 40;
  field.autocapitalize = "off";
  field.autocomplete = "off";
  field.spellcheck = false;
  field.enterKeyHint = "search";
  field.setAttribute("aria-label", "Search online levels by name, user or level ID");
  Object.assign(field.style, {
    position: "fixed", zIndex: "5", border: "0", outline: "0", background: "transparent",
    color: "transparent", caretColor: "transparent", padding: "0", margin: "0", opacity: "0",
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(field);
  field.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (finding) {
      if (e.key === "Enter") void findPlayer(field.value);
      else if (e.key === "Escape") stopFinding();
      return;
    }
    if (e.key === "Enter") { startSearch(0, field.value); }
    if (e.key === "Escape") field.blur();
  });
  field.addEventListener("input", () => { if (!finding) persist(); });
  const placeField = (scale: number, viewH: number) => {
    const c = renderer.canvas;
    const r = c.getBoundingClientRect();
    const k = (r.width / c.width) * scale; // CSS pixels per design unit
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    field.style.left = `${cx + (FIELD.x - FIELD.w / 2) * k}px`;
    field.style.top = `${cy - (BAR.y - viewH / 2 + FIELD.h / 2) * k}px`;
    field.style.width = `${FIELD.w * k}px`;
    field.style.height = `${FIELD.h * k}px`;
    field.style.fontSize = `${Math.max(16, 12 * k)}px`; // 16px+: iOS does not zoom the page on focus
  };

  // ---- controls: one menu, rebuilt for the screen being shown ----
  const menu = new UiMenu("online");
  const viewScale = () => resolveView(renderer.canvas.width, renderer.canvas.height).scale;
  let host = new MenuHost(renderer.canvas, [menu], viewScale);
  let layout = "";

  // ---- a player's profile, over the leaderboard: the main menu's own window (ui/accountScreens.ts) ----
  const iconSheets = new IconSheets(renderer, sprites);
  /** cubes whose sheet has been asked for, so a row asks once */
  const cubesAsked = new Set<number>();
  const validCube = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= ICON_COUNTS.cube ? n : 1);
  let screens: AccountScreens | null = null;
  let screensArt: Promise<AccountArt> | null = null;
  const openProfile = async (name: string) => {
    screensArt ??= loadAccountArt(renderer, sprites, iconSheets);
    const art = await screensArt;
    if (!screens) {
      screens = new AccountScreens(art, {
        onChange: () => {},
        onEmpty: () => { screens?.dispose(); screens = null; host = new MenuHost(renderer.canvas, [menu], viewScale); },
      });
      host.dispose();
    }
    screens.openProfile(name);
  };
  /** the leaderboard's "find a player": typing a name, then the closest match's profile */
  let finding = false, typedBefore = "";
  const stopFinding = () => {
    if (!finding) return;
    finding = false;
    field.value = typedBefore;
    field.style.display = "none";
    field.blur();
  };
  const startFinding = () => {
    if (finding) { stopFinding(); return; }
    typedBefore = field.value;
    field.value = "";
    finding = true;
    field.style.display = "block";
    field.focus();
  };
  const findPlayer = async (typed: string) => {
    const q = typed.trim();
    stopFinding();
    if (!q) return;
    try {
      const { names } = await searchProfiles(q);
      if (names.length) { void openProfile(names[0]); return; }
      const said = status = "No player by that name";
      setTimeout(() => { if (status === said) status = ""; }, 2500);
    } catch {
      // a server without the search still opens an exact name
      void openProfile(q);
    }
  };
  const sprite = (id: string, frame: string, x: number, y: number, onActivate: () => void, opts: { scale?: number; flipX?: boolean; sizeMult?: number } = {}) =>
    menu.add(new MenuItem({
      id, frame: F(frame), x, y, spriteScale: opts.scale ?? 1, sizeMult: opts.sizeMult ?? 1.2, onActivate,
      render: (r, px, py, s) => drawUiSprite(r, F(frame), px, py, { scale: s, flipX: opts.flipX }),
    }));
  const creatorX = (i: number) => ((i % 5) - 2) * 96, creatorY = (i: number) => (1 - Math.floor(i / 5)) * 95 - 2;
  /** the creator buttons that open something: Saved, Scores, Featured, Search */
  const CREATOR_LIVE = new Set([1, 2, 10, 14]);
  const drawCreator = (viewW: number, viewH: number) => {
    drawCorners(viewW, viewH);
    const dim = { scale: 0.8, r: 0.45, g: 0.45, b: 0.45 }; // APPROXIMATION: the shade
    CREATOR.forEach((frame, i) => {
      if (!CREATOR_LIVE.has(i)) drawUiSprite(renderer, F(frame), creatorX(i), creatorY(i), dim);
    });
    drawUiSprite(renderer, F("GJ_lock_open_001.png"), viewW / 2 - 18, viewH / 2 - 20, dim);
    drawUiSprite(renderer, F("secretDoorBtn_open_001.png"), viewW / 2 - 20, -viewH / 2 + 22, dim);
  };
  const build = (viewW: number, viewH: number) => {
    menu.items.length = 0;
    const L = -viewW / 2, R = viewW / 2, T = viewH / 2, Y = (y: number) => y - viewH / 2;
    if (view === "info" && popup) {
      menu.add(new MenuItem({
        id: "ok", content: { w: 56, h: 30 }, x: 0, y: -popupH() / 2 + 28,
        onActivate: () => setPopup(false),
        render: (_r, px, py, s) => textButton("OK", px, py, 56, 30, 0.7, s),
      }));
      return;
    }
    sprite("back", "GJ_arrow_01_001.png", L + 25, T - 22, goBack, { sizeMult: 1.6 });
    if (view === "creator") {
      // APPROXIMATION: the grid's pitch and the corner buttons' places are
      // measured off a capture of the game's CreatorLayer; the buttons are
      // drawn at 0.8 as there
      const open: Record<number, () => void> = {
        1: startSaved,
        2: startScores,
        10: () => startSearch(6, ""),
        14: () => show("search"),
      };
      // only the buttons that do something are controls; `drawCreator` draws
      // the rest greyed out, the way the game shows Versus and The Map
      CREATOR.forEach((frame, i) => {
        if (open[i]) sprite(`creator-${i}`, frame, creatorX(i), creatorY(i), open[i], { scale: 0.8 });
      });
    } else if (view === "search") {
      // APPROXIMATION: the three bar buttons' spacing
      const bx = FIELD.x + FIELD.w / 2 + 4 + 19.75;
      sprite("find", "GJ_longBtn06_001.png", bx, Y(BAR.y), () => startSearch(0, field.value));
      sprite("user", "GJ_longBtn05_001.png", bx + 42.5, Y(BAR.y), () => startSearch(0, field.value));
      sprite("clear", "GJ_longBtn07_001.png", bx + 85, Y(BAR.y), () => { field.value = ""; persist(); });
      // the user button: the typed text as a creator's name is what a text search already matches
      for (const q of QUICK) {
        const wide = q.row === 0;
        const frame = wide ? "GJ_longBtn03_001.png" : "GJ_longBtn04_001.png";
        const x = wide ? (q.col - 0.5) * 173.5 : (q.col - 1) * 117.5;
        const y = Y(QUICK_PANEL.y + 35 - q.row * 35);
        menu.add(new MenuItem({
          id: `quick-${q.type}`, frame: F(frame), x, y,
          onActivate: () => startSearch(q.type, ""),
          render: (r, px, py, s) => {
            drawUiSprite(r, F(frame), px, py, { scale: s });
            const w = (wide ? 168.5 : 112.5) * s;
            label(font, q.label, px - 9 * s, py + 1.5 * s, 0.45 * s, 0, [1, 1, 1], 1, w - 42 * s);
            drawUiSprite(r, F(q.icon), px + w / 2 - 15 * s, py + 0.5 * s, { scale: s });
          },
        }));
      }
      DIFF_FILTERS.forEach((d, i) => {
        menu.add(new MenuItem({
          id: `diff-${d.diff}`, frame: F(d.frame), x: (i - 3.5) * 43, y: Y(DIFF_PANEL.y), spriteScale: 0.8,
          onActivate: () => { if (!filters.diffs.delete(d.diff)) filters.diffs.add(d.diff); },
          render: (r, px, py, s) => {
            const c = filters.diffs.has(d.diff) ? [1, 1, 1] : DIM;
            drawUiSprite(r, F(d.frame), px, py, { scale: s, r: c[0], g: c[1], b: c[2] });
          },
        }));
      });
      LENGTH_NAMES.slice(0, 5).forEach((name, i) => {
        menu.add(new MenuItem({
          id: `len-${i}`, content: { w: 44, h: 26 }, x: (i - 2.5) * 58, y: Y(LEN_PANEL.y),
          onActivate: () => { if (!filters.lengths.delete(i)) filters.lengths.add(i); },
          render: (_r, px, py, s) => label(font, name, px, py, 0.5 * s, 0, filters.lengths.has(i) ? [1, 1, 1] : DIM, 1, 44 * s),
        }));
      });
      menu.add(new MenuItem({
        id: "star", frame: F("GJ_starsIcon_001.png"), x: 2.5 * 58, y: Y(LEN_PANEL.y),
        onActivate: () => { filters.star = !filters.star; },
        render: (r, px, py, s) => {
          const c = filters.star ? [1, 1, 1] : DIM;
          drawUiSprite(r, F("GJ_starsIcon_001.png"), px, py, { scale: s, r: c[0], g: c[1], b: c[2] });
        },
      }));
    } else if (view === "browse") {
      sprite("prev", "GJ_arrow_03_001.png", L + 24, Y(LIST.y), () => turnPage(-1), { sizeMult: 1.6 });
      sprite("next", "GJ_arrow_03_001.png", R - 24, Y(LIST.y), () => turnPage(1), { flipX: true, sizeMult: 1.6 });
      sprite("refresh", "GJ_updateBtn_001.png", R - 26, Y(26), () => { if (!busy) void load(); });
    } else if (view === "scores") {
      // the order tabs, down the left of the table where the game has Top 100 /
      // Friends / Global / Creators. APPROXIMATION: their size and place
      SORTS.forEach((t, i) => {
        menu.add(new MenuItem({
          id: `sort-${t.id}`, content: { w: 52, h: 26 }, x: Math.max(L + 30, -LIST.w / 2 - 36), y: Y(LIST.y + 34 - i * 34),
          onActivate: () => setBoardSort(t.id),
          render: (_r, px, py, k) => {
            const on = boardSort === t.id, c: Rgb = on ? [1, 1, 1] : DIM;
            nine(button, px, py, 52 * k, 26 * k, c);
            label(font, t.tab, px, py + 1 * k, 0.4 * k, 0, c, 1, 44 * k);
          },
        }));
      });
      sprite("refresh", "GJ_updateBtn_001.png", R - 26, Y(26), () => { if (!busy) void loadScores(); });
      // find a player by name (not the game's: its board has no search)
      sprite("findPlayer", "GJ_longBtn06_001.png", R - 26, Y(64), startFinding, { scale: 0.8 });
    } else {
      sprite("play", "GJ_playBtn2_001.png", 0, Y(211), () => { void play(); });
      sprite("info", "GJ_infoBtn_001.png", R - 30.5, Y(190.5), () => setPopup(true));
      // the X at the top of the right-hand column deletes the saved copy.
      // APPROXIMATION: its place is measured off a capture of the game (one
      // 49.8-unit step above the info button); the game asks before deleting
      if (level && savedIds.has(level.id)) sprite("delete", "GJ_deleteBtn_001.png", R - 30.5, Y(290), () => { void removeSaved(); });
    }
  };

  // ---- the list: drag / wheel to scroll, tap a cell's View button (or the cell) to open it ----
  const listRect = (viewH: number) => ({ x0: -LIST.w / 2, y0: LIST.y - viewH / 2 - LIST.h / 2, w: LIST.w, h: LIST.h });
  let drag: { id: number; y: number; scroll: number; moved: boolean } | null = null;
  const inList = (p: { x: number; y: number }) => {
    const r = listRect(resolveView(renderer.canvas.width, renderer.canvas.height).viewH);
    return p.x >= r.x0 && p.x <= r.x0 + r.w && p.y >= r.y0 && p.y <= r.y0 + r.h;
  };
  renderer.canvas.addEventListener("pointerdown", (e) => {
    if (screens || (view !== "browse" && view !== "scores") || e.button !== 0 || drag || host.touch.selectedItem) return;
    const p = toDesignSpace(renderer.canvas, e.clientX, e.clientY, viewScale());
    if (!inList(p)) return;
    drag = { id: e.pointerId, y: p.y, scroll, moved: false };
    renderer.canvas.setPointerCapture(e.pointerId);
  });
  renderer.canvas.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const p = toDesignSpace(renderer.canvas, e.clientX, e.clientY, viewScale());
    if (Math.abs(p.y - drag.y) > 4) drag.moved = true;
    if (drag.moved) scroll = Math.max(0, Math.min(maxScroll(), drag.scroll + (p.y - drag.y)));
  });
  const endDrag = (e: PointerEvent, tap: boolean) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!tap || d.moved || busy || screens || (view !== "browse" && view !== "scores")) return;
    const p = toDesignSpace(renderer.canvas, e.clientX, e.clientY, viewScale());
    if (!inList(p)) return;
    const r = listRect(resolveView(renderer.canvas.width, renderer.canvas.height).viewH);
    if (view === "scores") {
      // a tap on a player's row opens their profile
      const who = players[Math.floor((r.y0 + r.h + scroll - p.y) / SCORE_H)];
      if (who) void openProfile(who.name);
      return;
    }
    const i = Math.floor((r.y0 + r.h + scroll - p.y) / CELL_H);
    if (levels[i]) { level = levels[i]; status = ""; show("info"); }
  };
  renderer.canvas.addEventListener("pointerup", (e) => endDrag(e, true));
  renderer.canvas.addEventListener("pointercancel", (e) => endDrag(e, false));
  renderer.canvas.addEventListener("wheel", (e) => {
    if (screens || (view !== "browse" && view !== "scores")) return;
    e.preventDefault();
    scroll = Math.max(0, Math.min(maxScroll(), scroll + e.deltaY * (e.deltaMode === 1 ? 30 : 0.6)));
  }, { passive: false });

  addEventListener("keydown", (e) => {
    if (jukeboxOpen()) { if (e.code === "Escape") closeJukebox(); return; }
    if (fade.leaving) return;
    if (screens) { if (screens.key(e.code)) e.preventDefault(); return; }
    if (e.code === "Escape") { e.preventDefault(); goBack(); return; }
    if (view === "search") {
      if (e.code === "Enter") { e.preventDefault(); startSearch(0, field.value); }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) field.focus(); // typing anywhere goes to the field
    } else if (view === "browse") {
      if (e.code === "ArrowRight") turnPage(1);
      else if (e.code === "ArrowLeft") turnPage(-1);
      else if (e.code === "ArrowDown") scroll = Math.min(maxScroll(), scroll + CELL_H);
      else if (e.code === "ArrowUp") scroll = Math.max(0, scroll - CELL_H);
    } else if (view === "scores") {
      if (e.code === "ArrowDown") scroll = Math.min(maxScroll(), scroll + SCORE_H);
      else if (e.code === "ArrowUp") scroll = Math.max(0, scroll - SCORE_H);
      else if (e.code === "ArrowRight" || e.code === "ArrowLeft") {
        const i = SORTS.findIndex((t) => t.id === boardSort) + (e.code === "ArrowRight" ? 1 : SORTS.length - 1);
        setBoardSort(SORTS[i % SORTS.length].id);
      }
    } else if (view === "info" && (e.code === "Enter" || e.code === "Space")) { e.preventDefault(); void play(); }
  });

  // ---- the screens ----
  const drawCorners = (viewW: number, viewH: number) => {
    const art = F("GJ_sideArt_001.png");
    drawUiSprite(renderer, art, -viewW / 2 + 35.75, -viewH / 2 + 35.25);
    drawUiSprite(renderer, art, viewW / 2 - 35.75, -viewH / 2 + 35.25, { flipX: true });
  };
  const drawFace = (l: OnlineLevel, x: number, y: number, scale: number) => {
    if (l.rating > 0) drawUiSprite(renderer, F(RATING_COIN[Math.min(4, l.rating)]), x, y + 1 * scale, { scale });
    drawUiSprite(renderer, F(FACE[l.difficulty]), x, y, { scale });
  };
  const drawStars = (l: OnlineLevel, x: number, y: number, scale: number) => {
    if (l.stars <= 0) return;
    const icon = l.length === 5 ? "GJ_moonsIcon_001.png" : "GJ_starsIcon_001.png";
    const w = widthOf(font, `${l.stars}`, 0.4 * scale);
    label(font, `${l.stars}`, x - 5 * scale, y, 0.4 * scale, 0);
    drawUiSprite(renderer, F(icon), x + w / 2 + 3 * scale, y, { scale: 0.6 * scale });
  };

  const drawSearch = (viewW: number, viewH: number, now: number) => {
    const Y = (y: number) => y - viewH / 2;
    drawCorners(viewW, viewH);
    nine(square, 0, Y(BAR.y), PANEL_W, BAR.h, BAR.color);
    nine(squareSmall, FIELD.x, Y(BAR.y), FIELD.w, FIELD.h, FIELD.color);
    const typed = field.value;
    const focused = document.activeElement === field;
    if (typed) label(font, typed, FIELD.x, Y(BAR.y) + 1, 0.6, 0, [1, 1, 1], 1, FIELD.w - 16);
    else if (!focused) label(font, "Enter a level, user or id", FIELD.x, Y(BAR.y) + 1, 0.6, 0, PLACEHOLDER, 1, FIELD.w - 16);
    if (focused && Math.floor(now / 500) % 2 === 0) {
      // where the field's own cursor is (arrow keys, Home and End, a click move it)
      const full = widthOf(font, typed, 0.6), w = Math.min(FIELD.w - 16, full);
      const at = Math.min(typed.length, field.selectionEnd ?? typed.length);
      const before = at >= typed.length ? w + 2 : full > 0 ? widthOf(font, typed.slice(0, at), 0.6) * (w / full) : 0;
      flat(FIELD.x - w / 2 + before, Y(BAR.y), 1.5, 16, [1, 1, 1]);
    }
    label(font, "Quick Search", 0, Y(QUICK_PANEL.y + QUICK_PANEL.h / 2 + 6.5), 0.5);
    nine(square, 0, Y(QUICK_PANEL.y), PANEL_W, QUICK_PANEL.h, QUICK_PANEL.color);
    label(font, "Filters", 0, Y(DIFF_PANEL.y + DIFF_PANEL.h / 2 + 8), 0.5);
    nine(square, 0, Y(DIFF_PANEL.y), PANEL_W, DIFF_PANEL.h, DIFF_PANEL.color);
    nine(square, 0, Y(LEN_PANEL.y), PANEL_W, LEN_PANEL.h, LEN_PANEL.color);
  };

  const drawCell = (l: OnlineLevel, x0: number, y0: number, odd: boolean) => {
    // x0, y0: the cell's bottom-left corner. LevelCell, 90 high. APPROXIMATION:
    // the places are measured off a capture of the game's Saved Levels list
    // (1919 x 1079, 3.373 px a unit), not read from `LevelCell::loadFromLevel`.
    flat(x0 + LIST.w / 2, y0 + CELL_H / 2, LIST.w, CELL_H, odd ? CELL_ODD : CELL_EVEN);
    const coins = Math.min(3, l.coins);
    // the face rides higher the more sits under it: stars, then coins
    const faceY = l.stars > 0 ? (coins ? 64 : 56) : coins ? 54 : 46;
    drawFace(l, x0 + 23, y0 + faceY, 1);
    drawStars(l, x0 + 23, y0 + (coins ? 29 : 19), 1);
    for (let c = 0; c < coins; c++) {
      // the coins sit under the stars; grey here, as the uncollected ones are
      drawUiSprite(renderer, F("usercoin_small01_001.png"), x0 + 23 + (c - (coins - 1) / 2) * 12.5, y0 + 14,
        { scale: 0.9, r: 0.62, g: 0.62, b: 0.62 });
    }
    const prog = onlineProgress(l.id);
    const nameW = Math.min(170, widthOf(font, l.name, 0.8));
    label(font, l.name, x0 + 48, y0 + 73, 0.8, -1, [1, 1, 1], 1, 170);
    // the best normal-mode percentage, beside the name
    if (prog.normal > 0) label(goldFont, `${prog.normal}%`, x0 + 48 + nameW + 12, y0 + 73, 0.5, -1);
    label(goldFont, `By ${l.author}`, x0 + 50, y0 + 51.5, 0.6, -1, [1, 1, 1], 1, 190);
    label(font, songOf(l), x0 + 50, y0 + 32, 0.45, -1, l.songId ? SONG_PINK : SONG_BLUE, 1, 190);
    let x = x0 + 50;
    const stat = (icon: string, text: string) => {
      drawUiSprite(renderer, F(icon), x + 6, y0 + 14, { scale: 0.55 });
      label(font, text, x + 16, y0 + 14.5, 0.4, -1);
      x += 16 + widthOf(font, text, 0.4) + 11;
    };
    stat("GJ_timeIcon_001.png", LENGTH_NAMES[l.length]);
    stat("GJ_downloadsIcon_001.png", compact(l.downloads));
    stat("GJ_likesIcon_001.png", compact(l.likes));
    const orbBase = onlineLevelOrbs(l.stars), orbs = orbsAt(orbBase, 100);
    if (orbs) stat("currencyOrbIcon_001.png", `${orbsAt(orbBase, prog.normal)}/${orbs}`);
    // the select box of the saved list: nothing here acts on a selection yet, so it is shaded
    if (savedMode) drawUiSprite(renderer, F("GJ_checkOff_001.png"), x0 + 261, y0 + 45.5, { scale: 0.6, ...SHADE });
    textButton("View", x0 + VIEW_BTN.x, y0 + VIEW_BTN.y, VIEW_BTN.w, VIEW_BTN.h, 0.6);
  };

  /**
   * The Saved Levels screen's own controls, shaded: search, folder, favourites,
   * info, and the delete bar under the list. None of them does anything here
   * yet. APPROXIMATION: their places, off the same capture.
   */
  const drawSavedExtras = (viewW: number, viewH: number) => {
    const L = -viewW / 2, R = viewW / 2, Y = (y: number) => y - viewH / 2;
    drawUiSprite(renderer, F("gj_findBtn_001.png"), L + 24, Y(252), SHADE);
    drawUiSprite(renderer, F("gj_folderBtn_001.png"), R - 24, Y(247), SHADE);
    label(font, "0", R - 24, Y(246), 0.5, 0, [0.6, 0.6, 0.6]);
    drawUiSprite(renderer, F("gj_heartOn_001.png"), L + 27, Y(77), SHADE);
    drawUiSprite(renderer, F("GJ_infoIcon_001.png"), L + 30, Y(30), SHADE);
    drawUiSprite(renderer, F("GJ_trashBtn_001.png"), -145, Y(43), { scale: 0.6, ...SHADE });
    drawUiSprite(renderer, F("GJ_checkOff_001.png"), -119, Y(43), { scale: 0.55, ...SHADE });
    label(font, "All", -108, Y(42.5), 0.45, -1, [0.6, 0.6, 0.6]);
  };

  const drawBrowse = (viewW: number, viewH: number, scale: number) => {
    const Y = (y: number) => y - viewH / 2;
    drawCorners(viewW, viewH);
    const r = listRect(viewH);
    flat(0, Y(LIST.y), LIST.w, LIST.h, LIST_BG);
    // the cells, clipped to the list box
    renderer.flush();
    const gl = renderer.ctx, c = renderer.canvas;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.round(c.width / 2 + r.x0 * scale), Math.round(c.height / 2 + r.y0 * scale),
      Math.round(r.w * scale), Math.round(r.h * scale));
    levels.forEach((l, i) => {
      const y0 = r.y0 + r.h + scroll - (i + 1) * CELL_H;
      if (y0 > r.y0 + r.h || y0 + CELL_H < r.y0) return;
      drawCell(l, r.x0, y0, i % 2 === 0);
    });
    renderer.flush();
    gl.disable(gl.SCISSOR_TEST);
    // GJListLayer's frame. APPROXIMATION: how far the four pieces overlap the box.
    const side = F("GJ_table_side_001.png");
    drawUiSprite(renderer, side, r.x0 - 7, Y(LIST.y), { scaleY: LIST.h / 64 });
    drawUiSprite(renderer, side, r.x0 + r.w + 7, Y(LIST.y), { scaleY: LIST.h / 64, flipX: true });
    drawUiSprite(renderer, F("GJ_table_bottom_001.png"), 0, r.y0 - 8);
    drawUiSprite(renderer, F("GJ_table_top_001.png"), 0, r.y0 + r.h + 14);
    label(font, savedMode ? "Saved Levels" : TITLES[req.type] ?? "Online Levels", 0, r.y0 + r.h + 21, 0.8, 0, [1, 1, 1], 1, 280);
    if (savedMode) drawSavedExtras(viewW, viewH);
    if (levels.length) {
      const count = savedMode ? `${levels.length} saved` : `Page ${page + 1} of ${Math.ceil(total / 10)}`;
      label(goldFont, count, viewW / 2 - 7, viewH / 2 - 12, 0.6, 1);
    }
    for (const it of menu.items) {
      if (it.id === "prev" && page === 0) it.scale = 0;
      else if (it.id === "next" && (page + 1) * 10 >= total) it.scale = 0;
      else if ((it.id === "prev" || it.id === "next") && it.scale === 0) it.scale = 1;
    }
  };

  /**
   * The leaderboard, in the game's LeaderboardsLayer frame: the same list table
   * as the level browser with one 40-unit row a player. APPROXIMATION: the
   * row's own layout (GJScoreCell is not decoded) - place, name in the gold
   * font, then stars, demons and the hardest level beaten with its face.
   */
  const drawScores = (viewW: number, viewH: number, scale: number) => {
    const Y = (y: number) => y - viewH / 2;
    drawCorners(viewW, viewH);
    const r = listRect(viewH);
    flat(0, Y(LIST.y), LIST.w, LIST.h, LIST_BG);
    renderer.flush();
    const gl = renderer.ctx, c = renderer.canvas;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.round(c.width / 2 + r.x0 * scale), Math.round(c.height / 2 + r.y0 * scale),
      Math.round(r.w * scale), Math.round(r.h * scale));
    const me = session()?.name;
    const GOLD: Rgb = rgb(255, 210, 74), MINE: Rgb = rgb(110, 255, 110);
    players.forEach((p, i) => {
      const y0 = r.y0 + r.h + scroll - (i + 1) * SCORE_H;
      if (y0 > r.y0 + r.h || y0 + SCORE_H < r.y0) return;
      const x0 = r.x0, mid = y0 + SCORE_H / 2;
      flat(x0 + LIST.w / 2, mid, LIST.w, SCORE_H, i % 2 === 0 ? CELL_ODD : CELL_EVEN);
      label(font, `${i + 1}`, x0 + 22, mid + 0.5, 0.55, 0, i < 3 ? GOLD : [1, 1, 1], 1, 34);
      // the player's cube in their colours, before the name (not the game's row; the default kit until one is sent)
      const cube = validCube(p.icon?.cube);
      if (sprites.has(iconFrames("cube", cube).main)) {
        drawPlayerIcon(renderer, sprites, "cube", cube, x0 + 56, mid, 0.85,
          { col1: p.icon?.col1 ?? 0, col2: p.icon?.col2 ?? 3, glow: p.icon?.glow ?? false });
      } else if (!cubesAsked.has(cube)) {
        cubesAsked.add(cube);
        void iconSheets.load("cube", cube).catch(() => {});
      }
      if (p.name === me) label(font, p.name, x0 + 76, mid + 8.5, 0.5, -1, MINE, 1, 130);
      else label(goldFont, p.name, x0 + 76, mid + 8.5, 0.7, -1, [1, 1, 1], 1, 130);
      // the site's maker wears a crown after the name
      if (isCreator(p.name)) {
        const w = Math.min(130, p.name === me ? widthOf(font, p.name, 0.5) : widthOf(goldFont, p.name, 0.7));
        const cr = crown ??= crownTexture(renderer);
        renderer.draw(cr.tex, cr.texW, cr.texH, cr.frame, x0 + 76 + w + 11, mid + 9.5, 16, 12.5, 0, 1, 1, 1, 1);
      }
      let x = x0 + 76;
      const stat = (icon: string, n: number, lit: boolean) => {
        const text = `${n}`;
        label(font, text, x, mid - 9.5, 0.4, -1, lit ? [1, 1, 1] : rgb(225, 225, 225));
        x += widthOf(font, text, 0.4) + 9;
        drawUiSprite(renderer, F(icon), x, mid - 10, { scale: 0.5 });
        x += 16;
      };
      stat("GJ_starsIcon_001.png", p.stars, boardSort === "stars");
      stat("GJ_demonIcon_001.png", p.demons, boardSort === "demons");
      // the hardest level beaten: its face and its name, on the right
      const face = HARDEST_FACE[p.hardestRank];
      if (face) drawUiSprite(renderer, F(FACE[face]), x0 + LIST.w - 22, mid + 1, { scale: 0.55 });
      if (p.hardest) {
        label(font, p.hardest, x0 + LIST.w - 42, mid + 6, 0.4, 1, [1, 1, 1], 1, 120);
        if (p.hardestRank) label(font, p.hardestTier ? `${p.hardestRank} - ${tierLabel(p.hardestTier)}` : p.hardestRank,
          x0 + LIST.w - 42, mid - 8, 0.3, 1, rgb(255, 200, 120), 1, 120);
      }
    });
    renderer.flush();
    gl.disable(gl.SCISSOR_TEST);
    const side = F("GJ_table_side_001.png");
    drawUiSprite(renderer, side, r.x0 - 7, Y(LIST.y), { scaleY: LIST.h / 64 });
    drawUiSprite(renderer, side, r.x0 + r.w + 7, Y(LIST.y), { scaleY: LIST.h / 64, flipX: true });
    drawUiSprite(renderer, F("GJ_table_bottom_001.png"), 0, r.y0 - 8);
    drawUiSprite(renderer, F("GJ_table_top_001.png"), 0, r.y0 + r.h + 14);
    label(font, SORTS.find((t) => t.id === boardSort)!.title, 0, r.y0 + r.h + 21, 0.8, 0, [1, 1, 1], 1, 280);
    if (players.length) label(goldFont, `${players.length} players`, viewW / 2 - 7, viewH / 2 - 12, 0.6, 1);
    if (!session()) label(goldFont, "Log in from Options to take part", 0, r.y0 - 31, 0.5);
  };

  const drawInfo = (viewW: number, viewH: number, l: OnlineLevel) => {
    // LevelInfoLayer. APPROXIMATION: positions and scales, measured off a 2.2 screenshot
    const Y = (y: number) => y - viewH / 2;
    drawCorners(viewW, viewH);
    label(font, l.name, 0, Y(300.5), 0.8, 0, [1, 1, 1], 1, 300);
    label(goldFont, `By ${l.author}`, 0, Y(275.5), 0.7, 0, [1, 1, 1], 1, 200);

    const demon = FACE_LONG[l.difficulty];
    const fy = l.stars > 0 ? 231.5 : 222;
    if (l.rating > 0) drawUiSprite(renderer, F(RATING_COIN[Math.min(4, l.rating)]), -100, Y(fy + (demon ? 3 : 1)));
    drawUiSprite(renderer, F(demon ?? FACE[l.difficulty]), -100, Y(fy));
    drawStars(l, -100, Y(demon ? 191.5 : 200), 1);
    for (let c = 0; c < Math.min(3, l.coins); c++) {
      drawUiSprite(renderer, F("usercoin_small01_001.png"), -100 + (c - (Math.min(3, l.coins) - 1) / 2) * 12,
        Y((demon ? 191.5 : 200) - (l.stars > 0 ? 14 : 0)), { scale: 0.9 });
    }

    const prog = onlineProgress(l.id);
    const orbBase = onlineLevelOrbs(l.stars), orbs = orbsAt(orbBase, 100);
    const rows: [string, string][] = [
      ["GJ_downloadsIcon_001.png", `${l.downloads}`],
      ["GJ_likesIcon_001.png", `${l.likes}`],
      ["GJ_timeIcon_001.png", LENGTH_NAMES[l.length]],
    ];
    if (orbs) rows.push(["currencyOrbIcon_001.png", `${orbsAt(orbBase, prog.normal)}/${orbs}`]);
    rows.forEach(([icon, text], i) => {
      const y = Y(249 - i * 28.2);
      drawUiSprite(renderer, F(icon), 92, y);
      label(font, text, 113, y + 0.5, 0.4, -1, [1, 1, 1], 1, 80);
    });

    // GJ_progressBar: a black bar with the coloured one inside it
    const progress = (title: string, pct: number, y: number, c: Rgb) => {
      const w = 238, h = 14, iw = w - 3, ih = h - 3;
      label(font, title, 0, Y(y + 14.5), 0.4);
      renderer.draw(bar.tex, bar.texW, bar.texH, bar.frame, 0, Y(y), w, h, 0, 0, 0, 0, 1);
      if (pct > 0) {
        const fw = iw * pct / 100, fx = bar.texW * pct / 100;
        renderer.draw(bar.tex, bar.texW, bar.texH,
          { x: 0, y: 0, w: fx, h: bar.texH, rotated: false, offsetX: 0, offsetY: 0, sourceW: fx, sourceH: bar.texH },
          -iw / 2 + fw / 2, Y(y), fw, ih, 0, c[0], c[1], c[2], 1);
      }
      label(font, `${pct}%`, 0, Y(y) + 0.5, 0.35);
    };
    progress("Normal Mode", prog.normal, 136, rgb(0, 255, 0));
    progress("Practice Mode", prog.practice, 104, rgb(0, 255, 255));

    // CustomSongWidget: the brown GJ_square01 panel
    nine(brown, 0, Y(45.5), 298, 87);
    // (a Jukebox song takes the panel's name, artist and id line, as the mod's does)
    const mine = nongFor === l.id ? nong : null;
    label(font, mine ? mine.name : songOf(l), -139, Y(73), 0.55, -1, [1, 1, 1], 1, 270);
    const artist = mine ? mine.artist : l.songId ? l.songArtist : OFFICIAL_ARTISTS[l.officialSong] ?? "";
    if (artist) label(goldFont, `By: ${artist}`, -139, Y(48), 0.65, -1, [1, 1, 1], 1, 200);
    const idLine = mine ? `SongID: ${l.songId ? "" : "(R) "}NONG  Size: ${mine.mb.toFixed(2)}MB` : l.songId
      ? `SongID: ${l.songId}` + (l.songSize ? `  Size: ${l.songSize.toFixed(2)}MB` : "")
      : "Geometry Dash soundtrack";
    label(font, idLine, 0, Y(13), 0.35, 0, [1, 1, 1], 1, 270);
  };

  // The info button's popup. APPROXIMATION: the game opens InfoLayer (description
  // plus comments); this is an FLAlertLayer-style panel with the description only.
  const POPUP_W = 340;
  const descLines = () => wrapLines(chatFont, level?.description || "(No description provided)", POPUP_W - 50);
  const popupH = () => Math.max(150, descLines().length * 18 + 118);
  const drawPopup = (viewW: number, viewH: number, l: OnlineLevel) => {
    const h = popupH(), lines = descLines();
    flat(0, 0, viewW + 10, viewH + 10, [0, 0, 0], 150 / 255);
    nine(alertPanel, 0, 0, POPUP_W, h);
    label(goldFont, l.name, 0, h / 2 - 26, 0.9, 0, [1, 1, 1], 1, POPUP_W - 40);
    label(goldFont, `By ${l.author}   ID: ${l.id}`, 0, h / 2 - 48, 0.5, 0, [1, 1, 1], 1, POPUP_W - 40);
    lines.forEach((t, i) => label(chatFont, t, 0, ((lines.length - 1) / 2 - i) * 18 - 4, 1));
  };

  // ---- come back where the player left (after playing a level, or a reload) ----
  if (!ONLINE_LEVELS) startSaved();
  else try {
    const s = JSON.parse(sessionStorage.getItem(STATE_KEY) ?? "null") as Stored | null;
    if (s && s.req && typeof s.page === "number") {
      field.value = s.text ?? "";
      req = { ...emptySearch(), ...s.req };
      req.lengths = req.lengths.filter(n => n !== 5);
      for (const d of req.diffs) filters.diffs.add(d);
      for (const n of req.lengths) filters.lengths.add(n);
      filters.star = req.star;
      page = s.page;
      level = s.level && isClassic(s.level) ? s.level : null;
      savedMode = !!s.saved;
      if (s.view === "browse" || s.view === "info") {
        const keep = s.scroll ?? 0;
        void load().then(() => { scroll = Math.min(maxScroll(), keep); });
      }
      view = s.view === "info" && level ? "info" : s.view === "search" || s.view === "creator" ? s.view
        : s.view === "scores" ? "creator" : "browse";
    }
  } catch { /* unreadable state: start at the search screen */ }
  field.style.display = view === "search" ? "block" : "none";

  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    renderer.resize();
    const { scale, viewW, viewH } = resolveView(renderer.canvas.width, renderer.canvas.height);
    const key = `${view}:${viewW}:${viewH}`;
    if (key !== layout) { layout = key; build(viewW, viewH); }
    if (view === "search" || finding) placeField(scale, viewH);
    if (screens) screens.update(dt); else host.update(dt);
    spin += dt;

    renderer.camera = { x: 0, y: 0, scale };
    renderer.begin();
    renderer.draw(gradient.tex, gradient.texW, gradient.texH, gradient.frame,
      0, 0, viewW + 10, viewH + 10, 0, BG[0], BG[1], BG[2], 1);
    if (view === "creator") drawCreator(viewW, viewH);
    else if (view === "search") drawSearch(viewW, viewH, now);
    else if (view === "browse") drawBrowse(viewW, viewH, scale);
    else if (view === "scores") drawScores(viewW, viewH, scale);
    else if (level) { drawInfo(viewW, viewH, level); if (popup) drawPopup(viewW, viewH, level); }
    for (const it of menu.items) if (it.scale > 0) it.draw(renderer, menu.x, menu.y);

    if (busy && view !== "info") renderer.draw(circle.tex, circle.texW, circle.texH, circle.frame, 0, 0, 40, 40, -spin * 360, 1, 1, 1, 0.9);
    if (status && status !== DOWNLOADING) {
      if (view === "info") {
        // what went wrong, on a dark plate so it reads over the page
        const y = 160 - viewH / 2 - 15, w = Math.min(viewW - 40, widthOf(font, status, 0.55) + 36);
        nine(squareSmall, 0, y, w + 14, 42, [0, 0, 0], 0.97);
        label(font, status, 0, y, 0.55, 0, [1, 0.42, 0.36], 1, w - 20);
      } else label(font, status, 0, busy ? -34 : 0, 0.5);
    }

    if (finding) {
      // what is being typed, on a dark plate over the top of the table
      const text = `Find player: ${field.value}${Math.floor(now / 400) % 2 ? "_" : " "}`;
      const y = viewH / 2 - 22, w = Math.min(viewW - 40, Math.max(200, widthOf(font, text, 0.5) + 30));
      nine(squareSmall, 0, y, w + 14, 34, [0, 0, 0], 0.97);
      label(font, text, 0, y, 0.5, 0, [1, 1, 1], 1, w - 16);
    }
    screens?.draw(viewW, viewH);
    fade.draw(dt, scale, viewW, viewH);
    renderer.flush();
    // Jukebox's button, by the level page's song panel
    const jukeOn = view === "info" && !!level && !popup && !fade.leaving;
    jukeBtn.style.display = jukeOn ? "block" : "none";
    if (jukeOn) {
      placeJuke(scale, viewH);
      if (nongFor !== level!.id) { nong = null; readNong(); }
    }
    requestAnimationFrame(loop);
  };
  loop();

  (window as unknown as Record<string, unknown>).__online = {
    get info() {
      return {
        view, query: req.query, type: req.type, status, busy, page, total, scroll,
        level: level ? { id: level.id, name: level.name } : null,
        levels: levels.map((l) => ({ id: l.id, name: l.name })),
        items: menu.items.map((i) => ({ id: i.id, x: i.x, y: i.y })),
        boardSort, players: players.map((p) => p.name),
      };
    },
    search: (q: string, type = 0) => startSearch(type, q),
    /** browser tooling: show these players on the leaderboard */
    showBoard: (list: BoardPlayer[]) => { request++; busy = false; status = ""; players = sortBoard(list, boardSort); show("scores"); },
    get popup() { return popup; },
    open: (i: number) => { if (levels[i]) { level = levels[i]; show("info"); } },
  };
}

/** a small gold crown, drawn here (not from the game's sheets) */
type CrownTex = { tex: WebGLTexture; texW: number; texH: number; frame: Parameters<Renderer["draw"]>[3] };
function crownTexture(renderer: Renderer): CrownTex {
  const W = 64, H = 50, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  g.lineJoin = "round"; g.lineWidth = 5; g.strokeStyle = "#3a2200";
  const body = new Path2D("M6 44 L4 14 L20 26 L32 6 L44 26 L60 14 L58 44 Z");
  const grad = g.createLinearGradient(0, 6, 0, 44);
  grad.addColorStop(0, "#fff17a"); grad.addColorStop(1, "#f2a300");
  g.stroke(body); g.fillStyle = grad; g.fill(body);
  g.fillStyle = "#c97700"; g.fillRect(8, 36, 48, 5);
  for (const [x, y, col] of [[32, 27, "#e0222a"], [17, 31, "#2f8dff"], [47, 31, "#2f8dff"]] as const) {
    g.beginPath(); g.arc(x, y, 3.6, 0, Math.PI * 2); g.fillStyle = col; g.fill();
  }
  return {
    tex: createTexture(renderer.ctx, c), texW: W, texH: H,
    frame: { x: 0, y: 0, w: W, h: H, rotated: false, offsetX: 0, offsetY: 0, sourceW: W, sourceH: H },
  };
}
