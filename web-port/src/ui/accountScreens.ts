// The game's account screens, drawn in its own art:
//
// - `AccountLayer`, the "Account" drop-down (from Options) and `AccountHelpLayer`
//   ("Account Help", from its More button);
// - `AccountLoginLayer` and `AccountRegisterLayer`, the two 400x300 popups;
// - `ProfilePage`, the 440x290 profile window (from the main menu's profile button);
// - the `FLAlertLayer`s they raise.
//
// Every position, size, string and rule here is from the 2.2081 binary unless
// marked APPROXIMATION; the decode, with the RVA of each constant, is quoted
// next to the code that uses it. Coordinates are design units with the screen
// centre at (0, 0) and y up, so the game's (cx + a, cy + b) is (a, b) here.
//
// Buttons the port has nothing behind (messages, friends, comments, the
// account-management page) keep their place and art but are greyed out and
// take no clicks.

import type { Renderer } from "../engine/renderer.ts";
import { LoadedFont } from "../engine/bmfont.ts";
import { createTexture, loadAtlas, type SpriteFrame } from "../engine/atlas.ts";
import { ASSET } from "../assetBase.ts";
import {
  AccountError, cloudLoad, cloudSave, getProfile, login, logout, register, session, type Profile, type ProfileLevel,
} from "../gd/account.ts";
import { mergeCloud, packCloud } from "../gd/cloudSave.ts";
import { easedValue } from "../gd/easing.ts";
import type { IconSheets } from "../gd/iconSheets.ts";
import { iconFrames, type IconMode } from "../gd/icons.ts";
import { LEVELS, starsFor } from "../gd/levels.ts";
import * as save from "../gd/save.ts";
import { HD } from "../gd/sheets.ts";
import { ALERT_LINE_HEIGHT, alertLayout, parseTaggedLine, type TextRun } from "./alertLayer.ts";
import {
  EMAIL_CHARS, LETTERS_DIGITS, LOGIN_NAME_CHARS, PASSWORD_CHARS, TextField, WHITE,
  alignRow, buttonSprite, drawText, limitScale, labelWidth, type Rgb,
} from "./accountWidgets.ts";
import { MenuHost, MenuItem, UiMenu } from "./controls.ts";
import { DROP_DIM_OPACITY, DROP_DURATION, dropDownLayout, initialDropProgress } from "./optionsMenu.ts";
import { drawDropDownPanel, type Loose } from "./optionsOverlay.ts";
import { drawPlayerIcon } from "./playerIcon.ts";
import { contentSize, drawNineSlice, drawUiSprite, loadLooseTexture, type UiSprites } from "./sprites.ts";

/* ------------------------------------------------------------------ art */

const FRAMES = [
  "GJ_closeBtn_001.png", "floorLine_001.png", "GJ_infoIcon_001.png",
  "GJ_starsIcon_001.png", "GJ_moonsIcon_001.png", "GJ_coinsIcon_001.png", "GJ_coinsIcon2_001.png", "GJ_demonIcon_001.png",
  "GJ_commentTop_001.png", "GJ_commentSide_001.png", "gj_globalRankTxt_001.png", "btn_chatHistory_001.png",
  "accountBtn_messages_001.png", "accountBtn_friends_001.png", "accountBtn_requests_001.png", "accountBtn_settings_001.png",
  "GJ_chatBtn_001.png", "GJ_updateBtn_001.png", "GJ_arrow_03_001.png",
  "GJ_table_top_001.png", "GJ_table_bottom_001.png", "GJ_table_side_001.png", "chain_01_001.png",
] as const;

export interface AccountArt {
  renderer: Renderer;
  sprites: UiSprites;
  icons: IconSheets;
  /** bigFont, goldFont, chatFont */
  font: LoadedFont; goldFont: LoadedFont; chatFont: LoadedFont;
  /** GJ_button_01, GJ_button_05, GJ_button_06 */
  button1: Loose; button5: Loose; button6: Loose;
  /** GJ_square01 (the popups), square02_small (the text boxes), square01_001 (FLAlertLayer) */
  square01: Loose; square02small: Loose; alertPanel: Loose;
  circle: Loose;
  white: Loose;
}

function whiteTexel(renderer: Renderer): Loose {
  const c = document.createElement("canvas");
  c.width = c.height = 2;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 2, 2);
  const frame: SpriteFrame = { x: 0, y: 0, w: 2, h: 2, rotated: false, offsetX: 0, offsetY: 0, sourceW: 2, sourceH: 2 };
  return { tex: createTexture(renderer.ctx, c), texW: 2, texH: 2, frame };
}

/** load what the screens need into a scene's sprite set (sheets it already has are not fetched again) */
export async function loadAccountArt(renderer: Renderer, sprites: UiSprites, icons: IconSheets): Promise<AccountArt> {
  for (const [sheet, probe] of [["GJ_GameSheet03-hd", "GJ_closeBtn_001.png"], ["GJ_GameSheet-hd", "floorLine_001.png"]] as const) {
    if (sprites.has(probe)) continue;
    const loaded = await loadAtlas(renderer, `${ASSET}${sheet}.plist`, `${ASSET}${sheet}.png`);
    sprites.add({ name: sheet, ...loaded });
  }
  sprites.requireAll(FRAMES);
  const loose = (n: string) => loadLooseTexture(renderer, `${ASSET}${n}-hd.png`);
  const font = (n: string) => LoadedFont.load(renderer, `${ASSET}${n}-hd.fnt`, `${ASSET}${n}-hd.png`);
  const [big, gold, chat, button1, button5, button6, square01, square02small, alertPanel, circle] = await Promise.all([
    font("bigFont"), font("goldFont"), font("chatFont"),
    loose("GJ_button_01"), loose("GJ_button_05"), loose("GJ_button_06"),
    loose("GJ_square01"), loose("square02_small"), loose("square01_001"), loose("loadingCircle"),
  ]);
  return {
    renderer, sprites, icons, font: big, goldFont: gold, chatFont: chat,
    button1, button5, button6, square01, square02small, alertPanel, circle, white: whiteTexel(renderer),
  };
}

/** a button the port has nothing behind: drawn darker, no clicks (the creator menu's rule) */
const GREY = 0.45;

/* ------------------------------------------------------------- the stack */

interface Layer {
  menus: UiMenu[];
  update(dt: number): void;
  draw(viewW: number, viewH: number): void;
  /** Escape, Enter: true if handled */
  key(code: string): boolean;
  dispose(): void;
}

/**
 * The open account screens, top last. A scene creates one, sends it frames
 * (`update`, `draw`) and keys while `active`, and gives its own controls back
 * when `onEmpty` fires.
 */
export class AccountScreens {
  private stack: Layer[] = [];
  private host: MenuHost | null = null;
  /** the Account drop-down, when open: told when the login state changes */
  account: AccountLayer | null = null;

  constructor(readonly art: AccountArt, readonly hooks: { onChange(): void; onEmpty(): void }) {}

  get active(): boolean { return this.stack.length > 0; }

  /** design units to canvas pixels, as every overlay uses */
  readonly viewScale = () => {
    const c = this.art.renderer.canvas;
    return Math.min(c.height / 320, c.width / 480);
  };

  push(l: Layer) {
    this.stack.push(l);
    this.rebuild();
  }

  remove(l: Layer) {
    const i = this.stack.indexOf(l);
    if (i < 0) return;
    this.stack.splice(i, 1);
    l.dispose();
    if (l === this.account) this.account = null;
    if (this.stack.length && this.stack[this.stack.length - 1] instanceof AccountLayer && !this.account) {
      const top = this.stack[this.stack.length - 1] as AccountLayer;
      if (!top.help) this.account = top;
    }
    this.rebuild();
    if (!this.stack.length) this.hooks.onEmpty();
  }

  private rebuild() {
    this.host?.dispose();
    const top = this.stack[this.stack.length - 1];
    this.host = top ? new MenuHost(this.art.renderer.canvas, top.menus, this.viewScale) : null;
  }

  changed() {
    this.account?.refresh(true);
    this.hooks.onChange();
  }

  update(dt: number) {
    this.host?.update(dt);
    for (const l of this.stack) l.update(dt);
  }

  draw(viewW: number, viewH: number) {
    for (const l of this.stack) l.draw(viewW, viewH);
  }

  key(code: string): boolean {
    const top = this.stack[this.stack.length - 1];
    return top ? top.key(code) : false;
  }

  dispose() {
    for (const l of this.stack) l.dispose();
    this.stack = [];
    this.host?.dispose();
    this.host = null;
  }

  openAccount() {
    const l = new AccountLayer(this, false);
    this.push(l);
    this.account = l;
  }
  openAccountHelp() { this.push(new AccountLayer(this, true)); }
  openLogin(name = "") { this.push(new LoginLayer(this, name)); }
  openRegister() { this.push(new RegisterLayer(this)); }
  openProfile(name: string) { this.push(new ProfilePage(this, name)); }

  alert(o: AlertOptions): Alert {
    const a = new Alert(this, o);
    this.push(a);
    return a;
  }
}

/* --------------------------------------------------------------- alerts */

interface AlertOptions {
  title: string; desc: string; width: number;
  btn1: string; btn2?: string;
  /** `updateBGImage` on button 2 (the unlink warnings) */
  btn2Bg?: Loose;
  onBtn1?(): void; onBtn2?(): void;
}

/**
 * `FLAlertLayer` (see alertLayer.ts for the decode of its frame, title, text
 * and button). Two buttons sit side by side; APPROXIMATION: their gap (15) is
 * the one the login popup's row uses, as FLAlertLayer's own is not decoded.
 */
class Alert implements Layer {
  private t = 0;
  private readonly fast = save.settings().fastMenu;
  private readonly menu = new UiMenu("alert");
  readonly menus = [this.menu];
  private readonly lines: TextRun[][];
  private readonly L: ReturnType<typeof alertLayout>;
  private readonly base: { it: MenuItem; x: number; y: number }[] = [];

  constructor(private readonly scr: AccountScreens, private readonly o: AlertOptions) {
    const { goldFont, button1 } = scr.art;
    this.lines = o.desc.split("\n").map(parseTaggedLine);
    this.L = alertLayout(o.width, this.lines.length);
    const close = (then?: () => void) => () => { scr.remove(this); then?.(); };
    const b1 = buttonSprite("alert1", goldFont, button1, o.btn1, { width: 90 }, close(o.onBtn1));
    const items = [b1];
    if (o.btn2) items.push(buttonSprite("alert2", goldFont, o.btn2Bg ?? button1, o.btn2, { width: 90 }, close(o.onBtn2)));
    alignRow(items, 15, 0, this.L.buttonY);
    for (const it of items) { this.menu.add(it); this.base.push({ it, x: it.x, y: it.y }); }
  }

  update(dt: number) { this.t += dt; }

  key(code: string) {
    if (code === "Escape") { this.scr.remove(this); this.o.onBtn1?.(); return true; }
    return false;
  }

  draw(viewW: number, viewH: number) {
    const { renderer, white, alertPanel, goldFont, chatFont } = this.scr.art;
    // FLAlertLayer::show: pop from 0.1 with CCEaseElasticOut(0.6) over 0.5 s, dim to 150 over 0.14 s
    const k = Math.min(1, this.t / 0.5);
    const scale = this.fast ? 1 : 0.1 + 0.9 * easedValue(k, 6, 0.6);
    const dim = (150 / 255) * (this.fast ? 1 : Math.min(1, this.t / 0.14));
    renderer.draw(white.tex, white.texW, white.texH, white.frame, 0, 0, viewW, viewH, 0, 0, 0, 0, dim);
    const L = this.L;
    drawNineSlice(renderer, alertPanel, 0, 0, L.w * scale, L.h * scale);
    drawText(renderer, goldFont, this.o.title, 0, L.titleY * scale, 0.9 * scale, 0.5, 1);
    const n = this.lines.length;
    this.lines.forEach((runs, i) => {
      const y = (L.textY + ((n - 1) / 2 - i) * ALERT_LINE_HEIGHT) * scale;
      const total = runs.reduce((a, r) => a + labelWidth(chatFont, r.text, scale), 0);
      let x = -total / 2;
      for (const r of runs) {
        drawText(renderer, chatFont, r.text, x, y, scale, 0, 0.5, r.color as Rgb);
        x += labelWidth(chatFont, r.text, scale);
      }
    });
    for (const b of this.base) { b.it.x = b.x * scale; b.it.y = b.y * scale; }
    this.menu.draw(renderer);
  }

  dispose() {}
}

/* --------------------------------------------- AccountLayer / AccountHelpLayer */

/**
 * The "Account" drop-down (`AccountLayer`, customSetup 0x7d710, updatePage
 * 0x7e7b0) and, with `help`, "Account Help" (`AccountHelpLayer`). Both are a
 * `GJDropDownLayer` of height 220 (the settings drop-down's frame), a gold
 * status line, a bigFont text block and three 160-wide buttons.
 */
class AccountLayer implements Layer {
  private t = initialDropProgress(save.settings().fastMenu);
  private readonly menu = new UiMenu("account");
  private readonly back: MenuItem;
  readonly menus = [this.menu];
  private title = "";
  private text = "";
  private textColor: Rgb = WHITE;
  private busy = false;
  /** `m_isLoggedIn`: the state when the screen opened; Save stays grey after a login until it reopens */
  private readonly openedLoggedIn = !!session();
  private saveGrey = false;
  /** the three slots, from the top: (0, 30), (0, -15), (0, -60) — B, B-45, B-90 (f @623164, @62392c, @6239c0) */
  private slots: MenuItem[] = [];
  private spin = 0;

  constructor(private readonly scr: AccountScreens, readonly help: boolean) {
    this.back = new MenuItem({
      id: "back", frame: scr.art.sprites.require("GJ_arrow_03_001.png"), sizeMult: 1.6, onActivate: () => this.close(),
    });
    this.refresh(false);
  }

  /** open the next screen before this one goes, so the stack never empties between them */
  private swap(open: () => void) {
    open();
    this.scr.remove(this);
  }

  private close() {
    // AccountHelpLayer::layerHidden always brings the Account screen back (+0x290)
    if (this.help) this.swap(() => this.scr.openAccount());
    else this.scr.remove(this);
  }

  /** `updatePage(changed)` */
  refresh(changed: boolean) {
    const s = session();
    const { goldFont, button1 } = this.scr.art;
    const B = (caption: string, act?: () => void, grey = () => false) =>
      buttonSprite(caption, goldFont, button1, caption, { width: 160, absolute: true }, act, grey);
    if (changed && !this.openedLoggedIn && s) this.saveGrey = true;
    this.textColor = WHITE;
    if (this.help) {
      // AccountHelpLayer::updatePage: the logged-out text is its own (@53a6e8)
      this.title = s ? `Linked to account: ${s.name}` : "Not logged in";
      this.text = s ? "" : "Create an account to backup\nand sync your data";
      this.slots = [
        B("Refresh Login", () => this.scr.openLogin("")),
        // "Open the account management page?": there is no such page here
        B("Manage Account", undefined, () => true),
        ...(s ? [B("Unlink Account", () => this.unlink())] : []),
      ];
    } else {
      this.title = s ? `Linked to account: ${s.name}` : "Not logged in";
      this.text = s ? "" : "Create an account to back up\nand load your data from the cloud";
      this.slots = s
        ? [
            B("Save", () => { if (!this.saveGrey) this.onBackup(); }, () => this.saveGrey),
            B("Load", () => this.onSync()),
            B("More", () => this.swap(() => this.scr.openAccountHelp())),
          ]
        : [
            B("Log in", () => this.scr.openLogin("")),
            // "Open the account help page?" opens RobTop's site: not this game's accounts
            B("Help", undefined, () => true),
            B("Register", () => this.scr.openRegister()),
          ];
    }
    this.menu.items.length = 0;
    this.menu.add(this.back);
    for (const it of this.slots) if (it.onActivate) this.menu.add(it);
  }

  private say(text: string, color: Rgb) { this.text = text; this.textColor = color; }

  /** `onBackup`: at least 10 stars, then 30 s between saves, then confirm */
  private onBackup() {
    const stars = save.totalStars(starsFor, LEVELS.map((l) => l.n));
    if (stars < 10) {
      this.scr.alert({ title: "Collect more", desc: "You need to <cl>collect</c> atleast <cy>10 stars</c> to enable <cg>saving</c>.", width: 300, btn1: "OK" });
      return;
    }
    const left = cooldown("bak_account");
    if (left > 0) {
      this.scr.alert({ title: "Too Fast", desc: `Please wait ${left} seconds before attempting to back up your account again.`, width: 300, btn1: "OK" });
      return;
    }
    this.scr.alert({
      title: "Save Data", width: 300, btn1: "Cancel", btn2: "Save",
      desc: "Do you want to <cg>save</c> your account data on the <cl>cloud</c>?\n<cy>This will overwrite previously saved data.</c>",
      onBtn2: () => void this.run(async () => {
        startCooldown("bak_account");
        try {
          await cloudSave(packCloud());
          this.say("Backup successful", [0, 255, 0]);
          this.scr.alert({ title: "Save Data", desc: "Your <cg>save data</c> has been <cy>backed up</c>.", width: 300, btn1: "OK" });
        } catch (e) {
          this.say(e instanceof AccountError && e.status === 401
            ? "Login failed. Please login to verify your account."
            : "Backup failed. Please try again later.\nSave size is within limits.", [255, 75, 0]);
        }
      }),
    });
  }

  /** `onSync`: 30 s between loads, then confirm, then merge */
  private onSync() {
    const left = cooldown("sync_account");
    if (left > 0) {
      this.scr.alert({ title: "Too fast", desc: `Please wait ${left} seconds before attempting to sync your account again.`, width: 300, btn1: "OK" });
      return;
    }
    this.scr.alert({
      title: "Load Data", width: 300, btn1: "Cancel", btn2: "Load",
      desc: "Do you want to <cg>download</c> your account data from the <cl>cloud</c>?\n<cy>This will merge current data with the saved data.</c>",
      onBtn2: () => void this.run(async () => {
        startCooldown("sync_account");
        try {
          mergeCloud((await cloudLoad()).data);
          this.say("Sync successful", [0, 255, 0]);
          this.scr.alert({ title: "Load Data", desc: "<cg>Saved data</c> has been <cy>downloaded</c>.", width: 300, btn1: "OK" });
          this.scr.hooks.onChange();
        } catch (e) {
          this.say(e instanceof AccountError && e.status === 401
            ? "Login failed. Please login to verify your account."
            : "Sync failed. Please try again later.", [255, 75, 0]);
        }
      }),
    });
  }

  /** "Unlink Account": two warnings, then the account and this device's progress are gone */
  private unlink() {
    const s = session();
    if (!s) return;
    const { button5, button6 } = this.scr.art;
    this.scr.alert({
      title: "Unlink Account", width: 300, btn1: "Cancel", btn2: "Unlink", btn2Bg: button5,
      desc: `Are you sure you want to <cg>unlink</c> from the account <cl>${s.name}</c>?\n<cy>Unlinking will delete all data from this device.</c>`,
      onBtn2: () => this.scr.alert({
        title: "Warning", width: 300, btn1: "Cancel", btn2: "DELETE", btn2Bg: button6,
        desc: "This will <cr>delete</c> ALL <cl>save data</c>.\nDo you want to continue?\n<cy>(You cannot undo this action)</c>",
        onBtn2: () => void this.run(async () => {
          await logout();
          // the game's first-load reset: progress, orbs, online bars, sent runs
          for (const k of ["gd-web-save", "gd-web-currency", "gd-web-online-progress", "gd-web-sent", "gd-web-icons-sent"]) {
            try { localStorage.removeItem(k); } catch { /* storage off */ }
          }
          save.resetCache();
          this.scr.changed();
          this.refresh(true);
        }),
      }),
    });
  }

  private async run(job: () => Promise<void>) {
    this.busy = true;
    try { await job(); } finally { this.busy = false; }
  }

  update(dt: number) {
    this.t = Math.min(1, this.t + dt / DROP_DURATION);
    this.spin += dt;
  }

  key(code: string) {
    if (code === "Escape") { this.close(); return true; }
    return false;
  }

  draw(viewW: number, viewH: number) {
    const { renderer, sprites, font, goldFont, white, circle } = this.scr.art;
    const L = dropDownLayout(viewW, viewH, 220, this.t);
    const slide = L.bottom + 115; // the panel's rest position is (cy - 115)
    renderer.draw(white.tex, white.texW, white.texH, white.frame, 0, 0, viewW, viewH, 0, 0, 0, 0, DROP_DIM_OPACITY * this.t);
    drawDropDownPanel(renderer, sprites, font, white, L, this.help ? "Account Help" : "Account");
    // status: goldFont 0.8 at (cx, cy+87) [help: +90]; text: bigFont 0.4, anchor (0.5, 1), 17 [18] below, line height 35
    const titleY = this.help ? 90 : 87;
    drawText(renderer, goldFont, this.title, 0, titleY + slide, 0.8);
    this.text.split("\n").forEach((line, i) => {
      if (line) drawText(renderer, font, line, 0, titleY - (this.help ? 18 : 17) - i * 35 * 0.4 + slide, 0.4, 0.5, 1, this.textColor);
    });
    this.back.x = L.backX;
    this.back.y = L.backY;
    this.slots.forEach((it, i) => {
      it.x = 0;
      it.y = 30 - 45 * i + slide;
      // greyed slots are drawn but are not in the menu, so they take no clicks
      if (!it.onActivate) it.draw(renderer, 0, 0);
    });
    if (this.busy) renderer.draw(circle.tex, circle.texW, circle.texH, circle.frame, 0, slide, 40, 40, -this.spin * 360, 1, 1, 1, 0.9);
    this.menu.draw(renderer);
  }

  dispose() {}
}

const COOLDOWN_KEY = "gd-web-cooldowns";
/** `GameLevelManager::getTimeLeft(key, 30)`: whole seconds still to wait */
function cooldown(key: string): number {
  try {
    const at = JSON.parse(localStorage.getItem(COOLDOWN_KEY) ?? "{}")[key] ?? 0;
    const left = Math.ceil(30 - (Date.now() - at) / 1000);
    return left > 0 && left <= 30 ? left : 0;
  } catch { return 0; }
}
function startCooldown(key: string) {
  try {
    const all = JSON.parse(localStorage.getItem(COOLDOWN_KEY) ?? "{}");
    all[key] = Date.now();
    localStorage.setItem(COOLDOWN_KEY, JSON.stringify(all));
  } catch { /* storage off */ }
}

/* --------------------------------------------------- login and register */

interface Row {
  field: TextField;
  y: number;
  /** the label's default text */
  label: string;
  shown: string;
  color: Rgb;
}

/**
 * The shared frame of `AccountLoginLayer` (init 0x7b910) and
 * `AccountRegisterLayer` (init 0x78aa0): `FLAlertLayer` dim 150, a `GJ_square01`
 * 400x300, the title in bigFont 0.6 at (0, 134), text rows on `square02_small`
 * 300x30 boxes at opacity 100 with a bigFont 0.4 label anchored (0, 0) at
 * (-150, row + 16), and Cancel plus the action button 15 apart at (0, -128).
 */
abstract class FormLayer implements Layer {
  protected readonly menu = new UiMenu("form");
  readonly menus = [this.menu];
  protected rows: Row[] = [];
  protected busy = false;
  private spin = 0;

  constructor(protected readonly scr: AccountScreens, private readonly title: string, action: string) {
    const { goldFont, button1 } = scr.art;
    const cancel = buttonSprite("cancel", goldFont, button1, "Cancel", {}, () => this.close());
    const go = buttonSprite("submit", goldFont, button1, action, {}, () => void this.submit());
    alignRow([cancel, go], 15, 0, -128);
    this.menu.add(cancel);
    this.menu.add(go);
  }

  protected row(y: number, label: string, o: ConstructorParameters<typeof TextField>[0]): Row {
    const r: Row = { y, label, shown: label, color: WHITE, field: null as unknown as TextField };
    r.field = new TextField({ ...o, onSubmit: () => void this.submit(), onBlur: () => this.closed(r) });
    this.rows.push(r);
    return r;
  }

  protected setLabel(r: Row, text: string, red = true) { r.shown = text; r.color = red ? [255, 0, 0] : WHITE; }
  protected resetLabel(r: Row) { this.setLabel(r, r.label, false); }

  /** `textInputClosed`: the live check when a field loses focus */
  protected abstract closed(r: Row): void;
  protected abstract submit(): Promise<void>;

  protected setBusy(on: boolean) {
    this.busy = on;
    for (const r of this.rows) r.field.setEnabled(!on);
  }

  close() {
    for (const r of this.rows) r.field.input.blur();
    this.scr.remove(this);
  }

  update(dt: number) { this.spin += dt; }

  key(code: string) {
    if (code === "Escape") { this.close(); return true; }
    if (code === "Enter") { void this.submit(); return true; }
    return false;
  }

  draw(viewW: number, viewH: number) {
    const { renderer, white, square01, square02small, font, circle } = this.scr.art;
    renderer.draw(white.tex, white.texW, white.texH, white.frame, 0, 0, viewW, viewH, 0, 0, 0, 0, 150 / 255);
    drawNineSlice(renderer, square01, 0, 0, 400, 300);
    drawText(renderer, font, this.title, 0, 134, 0.6);
    const scale = this.scr.viewScale();
    for (const r of this.rows) {
      drawNineSlice(renderer, square02small, 0, r.y, 300, 30, { a: 100 / 255 });
      drawText(renderer, font, r.shown, -150, r.y + 16, 0.4, 0, 0, r.color);
      r.field.draw(renderer, font, 0, r.y);
      r.field.place(renderer.canvas, scale, 0, r.y);
    }
    this.drawExtra();
    this.menu.draw(renderer);
    if (this.busy) renderer.draw(circle.tex, circle.texW, circle.texH, circle.frame, 0, 0, 40, 40, -this.spin * 360, 1, 1, 1, 0.9);
  }

  protected drawExtra() {}

  dispose() { for (const r of this.rows) r.field.dispose(); }
}

const MIN3 = "Too short. Minimum 3 characters";
const MIN6 = "Too short. Minimum 6 characters";

class LoginLayer extends FormLayer {
  private readonly user: Row;
  private readonly pass: Row;
  private readonly forgotUser: MenuItem;

  constructor(scr: AccountScreens, name: string) {
    super(scr, "Login", "Login");
    // username: 16 characters, letters, digits and space (@531eb0); password: 20, the 84-character set (@539030)
    this.user = this.row(80, "Username:", { placeholder: "Username", maxLength: 16, allowed: LOGIN_NAME_CHARS, w: 300, h: 30, autocomplete: "username" });
    this.pass = this.row(30, "Password:", { placeholder: "Password", maxLength: 20, allowed: PASSWORD_CHARS, password: true, w: 300, h: 30, autocomplete: "current-password" });
    if (name) this.user.field.value = name;
    // "Forgot Username" / "Forgot Password": GJ_button_05, width 120, scale 0.8, absolute, height 25,
    // stacked 15 apart around (0, -45), Forgot Password at the bottom
    const { goldFont, button5 } = scr.art;
    const f = (caption: string, act?: () => void, grey = () => false) =>
      buttonSprite(caption, goldFont, button5, caption, { width: 120, scale: 0.8, absolute: true, height: 25 }, act, grey);
    // the game opens RobTop's lost-account pages; this site sends no e-mail, so
    // both are greyed out (a player who is locked out asks the site's owner)
    const forgotPass = f("Forgot Password", undefined, () => true);
    this.forgotUser = f("Forgot Username", undefined, () => true);
    const total = forgotPass.contentH + this.forgotUser.contentH + 15;
    forgotPass.x = this.forgotUser.x = 0;
    forgotPass.y = -45 - total / 2 + forgotPass.contentH / 2;
    this.forgotUser.y = forgotPass.y + forgotPass.contentH / 2 + 15 + this.forgotUser.contentH / 2;
    this.forgotPass = forgotPass;
  }

  private forgotPass!: MenuItem;

  protected drawExtra() {
    this.forgotUser.draw(this.scr.art.renderer, 0, 0);
    this.forgotPass.draw(this.scr.art.renderer, 0, 0);
  }

  protected closed(r: Row) {
    this.resetLabel(r);
    if (r === this.user && r.field.value.length < 3) this.setLabel(r, MIN3);
    if (r === this.pass && r.field.value.length < 6) this.setLabel(r, MIN6);
  }

  protected async submit() {
    if (this.busy) return;
    this.resetLabel(this.user);
    this.resetLabel(this.pass);
    for (const r of this.rows) r.field.input.blur();
    const name = this.user.field.value.trim(), password = this.pass.field.value;
    if (name.length < 3) { this.setLabel(this.user, MIN3); return; }
    if (password.length < 6) { this.setLabel(this.pass, MIN6); return; }
    this.setBusy(true);
    try {
      const s = await login(name, password);
      this.setBusy(false);
      this.scr.changed();
      this.scr.alert({
        title: "Login Success", width: 320, btn1: "OK",
        desc: `Thank you for logging in.\nYou have now linked your account:\n<cg>${s.name}</c>`,
        onBtn1: () => this.close(),
      });
    } catch (e) {
      this.setBusy(false);
      // `updateLabel(err)`
      if (e instanceof AccountError && e.code === -12) {
        this.setLabel(this.user, "Account has been disabled");
        this.setLabel(this.pass, "Contact RobTop Support for more info");
      } else this.setLabel(this.user, "Login failed");
    }
  }
}

/** `AccountRegisterLayer::validEmail` (0x7b6c0) */
export function validEmail(e: string): boolean {
  if (!/^[A-Za-z]/.test(e)) return false;
  const at = e.lastIndexOf("@"), dot = e.lastIndexOf(".");
  return at >= 0 && dot >= 0 && at <= dot && dot < e.length - 1;
}

class RegisterLayer extends FormLayer {
  private readonly user: Row;
  private readonly pass: Row;
  private readonly confirm: Row;
  private readonly email: Row;
  private readonly verify: Row;

  constructor(scr: AccountScreens) {
    super(scr, "Register Account", "Submit");
    // rows 45 apart from (0, 90); the inputs are 280 wide in 300 boxes; the name allows no space (@5390a8)
    this.user = this.row(90, "Username: (shown to other players)", { placeholder: "Username", maxLength: 15, allowed: LETTERS_DIGITS, w: 280, h: 30, autocomplete: "username" });
    this.pass = this.row(45, "Password:", { placeholder: "Password", maxLength: 20, allowed: PASSWORD_CHARS, password: true, w: 280, h: 30, autocomplete: "new-password" });
    this.confirm = this.row(0, "Confirm Password:", { placeholder: "Confirm Password", maxLength: 20, allowed: PASSWORD_CHARS, password: true, w: 280, h: 30, autocomplete: "new-password" });
    this.email = this.row(-45, "Email:", { placeholder: "Email", maxLength: 50, allowed: EMAIL_CHARS, w: 280, h: 30, autocomplete: "email" });
    this.verify = this.row(-90, "Verify Email:", { placeholder: "Verify Email", maxLength: 50, allowed: EMAIL_CHARS, w: 280, h: 30, autocomplete: "email" });
  }

  protected closed(r: Row) {
    // the two e-mail fields share tag 4: resetting either resets both
    if (r === this.email || r === this.verify) { this.resetLabel(this.email); this.resetLabel(this.verify); } else this.resetLabel(r);
    const v = r.field.value;
    if (r === this.user && v.length >= 1 && v.length <= 2) this.setLabel(r, MIN3);
    if ((r === this.email || r === this.verify) && v && !validEmail(v)) this.setLabel(this.email, "Email is invalid");
    if (r === this.pass || r === this.confirm) {
      const p = this.pass.field.value, c = this.confirm.field.value;
      if (p && p.length < 6) this.setLabel(this.pass, MIN6);
      if (p && c && p !== c) this.setLabel(this.confirm, "Passwords do not match");
    }
  }

  protected async submit() {
    if (this.busy) return;
    for (const r of this.rows) { this.resetLabel(r); r.field.input.blur(); }
    const name = this.user.field.value, pass = this.pass.field.value;
    const email = this.email.field.value.trim();
    if (name.length < 3) return this.setLabel(this.user, MIN3);
    if (pass.length < 6) return this.setLabel(this.pass, MIN6);
    if (pass !== this.confirm.field.value) return this.setLabel(this.confirm, "Passwords do not match");
    if (!validEmail(email)) return this.setLabel(this.email, "Email is invalid");
    if (email !== this.verify.field.value.trim()) return this.setLabel(this.verify, "Emails do not match");
    this.setBusy(true);
    try {
      await register(name, email, pass);
      this.setBusy(false);
      // APPROXIMATION: the game's text goes on to say a confirmation e-mail was
      // sent; this site sends none, so only its first line is shown
      this.scr.alert({ title: "Created", desc: "Thank you for registering.", width: 320, btn1: "OK", onBtn1: () => this.close() });
    } catch (e) {
      this.setBusy(false);
      // `updateLabel(err)`, the jump table over the server's error numbers
      const code = e instanceof AccountError ? e.code : undefined;
      const byCode: Record<number, [Row, string]> = {
        [-2]: [this.user, "Username is already in use"],
        [-3]: [this.email, "Email is already in use"],
        [-4]: [this.user, "Username is invalid"],
        [-5]: [this.pass, "Password is invalid"],
        [-6]: [this.email, "Email is invalid"],
      };
      const [r, msg] = (code !== undefined && byCode[code]) || [this.user, "Something went wrong."];
      this.setLabel(r, msg);
    }
  }
}

/* ------------------------------------------------------------ ProfilePage */

/** the rank icon for a place (`loadPageFromUserInfo` 0x3c195e; thresholds as compiled) */
export function rankIcon(rank: number): string {
  if (rank <= 1) return "rankIcon_1_001.png";
  const steps: [number, string][] = [[10, "top10"], [50, "top50"], [100, "top100"], [200, "top200"], [500, "top500"],
    [1000, "top1000"], [5000, "top2500"], [10000, "top5000"], [50000, "top10000"]];
  for (const [max, name] of steps) if (rank <= max) return `rankIcon_${name}_001.png`;
  return "rankIcon_all_001.png";
}

/** `GameToolbox::pointsToString`. APPROXIMATION: plain digits; its abbreviation rule is not decoded */
const points = (n: number) => String(Math.max(0, Math.floor(n)));

const ICON_ROW: { mode: IconMode; key: keyof NonNullable<Profile["icons"]> }[] = [
  { mode: "cube", key: "cube" }, { mode: "ship", key: "ship" }, { mode: "ball", key: "ball" }, { mode: "ufo", key: "ufo" },
  { mode: "wave", key: "wave" }, { mode: "robot", key: "robot" }, { mode: "spider", key: "spider" }, { mode: "swing", key: "swing" },
];
/** x - cx of the eight icons: i*42.6 - 149.1 + (i < 5 ? 3 : -3) - 1, swing +2 more (0x3c08d8) */
export const ICON_ROW_X = [-147.1, -104.5, -61.9, -19.3, 23.3, 59.9, 102.5, 147.1];

/**
 * `ProfilePage` for the logged-in player (`init` 0x3be840, `loadPageFromUserInfo`
 * 0x3bfe80). Everything is laid out around the window's centre and scaled with
 * it as it pops in.
 */
/** the box the beaten levels are listed in (the comment list's: 340x100 from y -103) and a row's height */
const BEATEN_BOX = { left: -170, bottom: -103, w: 340, h: 100 };
const BEATEN_ROW = 20;

class ProfilePage implements Layer {
  private t = 0;
  private readonly fast = save.settings().fastMenu;
  private readonly menu = new UiMenu("profile");
  readonly menus = [this.menu];
  private profile: Profile | null = null;
  private failed = false;
  private loading = false;
  private spin = 0;
  /** the ship slot shows the jetpack after a tap (`toggleShip`) */
  private jetpack = false;
  private lastUpdate = 0;
  private readonly close: MenuItem;
  private readonly refreshBtn: MenuItem;
  private readonly shipBtn: MenuItem;
  private readonly base = new Map<MenuItem, { x: number; y: number }>();
  /** how far the list of beaten levels is scrolled, in design units */
  private scroll = 0;
  private readonly onWheel = (e: WheelEvent) => {
    if (!this.profile?.levels?.length) return;
    e.preventDefault();
    this.scrollBy(e.deltaY * (e.deltaMode === 1 ? 30 : 0.6));
  };

  constructor(private readonly scr: AccountScreens, private readonly name: string) {
    const S = scr.art.sprites;
    scr.art.renderer.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    // close: the menu at (cx-210, cy+135), sizeMult 1.6
    this.close = this.place(new MenuItem({ id: "close", frame: S.require("GJ_closeBtn_001.png"), sizeMult: 1.6, onActivate: () => scr.remove(this) }), -210, 135);
    // refresh: (cx-210, cy-134), sizeMult 1.5; a 5 s cooldown ("upd_profile")
    this.refreshBtn = this.place(new MenuItem({
      id: "refresh", frame: S.require("GJ_updateBtn_001.png"), sizeMult: 1.5,
      onActivate: () => { if (Date.now() - this.lastUpdate >= 5000) void this.load(); },
    }), -210, -134);
    // the ship is a button: 30x30, toggling the jetpack
    this.shipBtn = this.place(new MenuItem({
      id: "ship", content: { w: 30, h: 30 }, onActivate: () => { this.jetpack = !this.jetpack; },
      render: (r, x, y, s) => this.drawIcon(r, this.jetpack ? "jetpack" : "ship", x, y, s * (this.jetpack ? 0.9 : 0.95)),
    }), ICON_ROW_X[1], 40);
    this.menu.add(this.close);
    void this.load();
  }

  private place(it: MenuItem, x: number, y: number): MenuItem {
    this.base.set(it, { x, y });
    return it;
  }

  private async load() {
    this.loading = true;
    this.failed = false;
    this.lastUpdate = Date.now();
    this.menu.items.length = 0;
    this.menu.add(this.close);
    try {
      this.profile = await getProfile(this.name);
      const icons = this.profile.icons;
      void this.scr.art.icons.loadAll([
        ...ICON_ROW.map(({ mode, key }) => [mode, icons?.[key] ?? 1] as [IconMode, number]),
        ["jetpack", icons?.jetpack ?? 1],
      ]).catch(() => {});
      this.menu.add(this.shipBtn);
    } catch {
      this.failed = true;
    }
    this.loading = false;
    this.menu.add(this.refreshBtn);
  }

  private kit() {
    const i = this.profile?.icons;
    return { col1: i?.col1 ?? 0, col2: i?.col2 ?? 3, glow: i?.glow ?? false };
  }

  private drawIcon(r: Renderer, mode: IconMode, x: number, y: number, s: number) {
    const i = this.profile?.icons;
    const idx = mode === "jetpack" ? i?.jetpack ?? 1 : i?.[mode as keyof NonNullable<Profile["icons"]>] as number ?? 1;
    // drawn once its sheet is in (2.2 keeps each icon in its own sheet)
    if (!this.scr.art.sprites.has(iconFrames(mode, idx).main)) return;
    drawPlayerIcon(r, this.scr.art.sprites, mode, idx, x, y, s, this.kit());
  }

  update(dt: number) {
    this.t += dt;
    this.spin += dt;
  }

  private scrollBy(d: number) {
    const n = this.profile?.levels?.length ?? 0;
    this.scroll = Math.max(0, Math.min(Math.max(0, n * BEATEN_ROW - BEATEN_BOX.h), this.scroll + d));
  }

  key(code: string) {
    if (code === "Escape") { this.scr.remove(this); return true; }
    if (code === "ArrowDown") { this.scrollBy(BEATEN_ROW); return true; }
    if (code === "ArrowUp") { this.scrollBy(-BEATEN_ROW); return true; }
    return false;
  }

  /**
   * The levels the player has beaten, in the box the game keeps for comments
   * (the port has none). Not the game's: one 20-unit row a level, hardest
   * first - the name, then its difficulty and stars on the right.
   */
  private drawBeaten(levels: readonly ProfileLevel[], s: number) {
    const { renderer, white, sprites, font, goldFont } = this.scr.art;
    const B = BEATEN_BOX;
    if (!levels.length) { drawText(renderer, goldFont, "No levels beaten yet", 0, -53 * s, 0.5 * s); return; }
    renderer.flush();
    const gl = renderer.ctx, c = renderer.canvas, k = this.scr.viewScale();
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.round(c.width / 2 + B.left * s * k), Math.round(c.height / 2 + B.bottom * s * k), Math.round(B.w * s * k), Math.round(B.h * s * k));
    const star = sprites.require("GJ_starsIcon_001.png");
    levels.forEach((l, i) => {
      const top = B.bottom + B.h + this.scroll - i * BEATEN_ROW, mid = top - BEATEN_ROW / 2;
      if (top < B.bottom || top - BEATEN_ROW > B.bottom + B.h) return;
      const shade = i % 2 === 0 ? 161 / 255 : 194 / 255;
      renderer.draw(white.tex, white.texW, white.texH, white.frame, (B.left + B.w / 2) * s, mid * s, B.w * s, BEATEN_ROW * s, 0,
        shade, shade * 0.55, shade * 0.3, 1);
      const name = l.name || (l.key.startsWith("m") ? `Level ${l.key.slice(1)}` : `#${l.key.slice(1)}`);
      drawText(renderer, font, name, (B.left + 8) * s, mid * s, limitScale(font, name, 170, 0.45) * s, 0, 0.5);
      const right = B.left + B.w - 8;
      if (l.stars > 0) {
        drawUiSprite(renderer, star, (right - 6) * s, mid * s, { scale: 0.5 * s });
        drawText(renderer, font, String(l.stars), (right - 15) * s, mid * s, 0.4 * s, 1, 0.5);
      }
      if (l.difficulty) drawText(renderer, goldFont, l.difficulty, (right - 38) * s, mid * s, limitScale(goldFont, l.difficulty, 90, 0.45) * s, 1, 0.5);
    });
    renderer.flush();
    gl.disable(gl.SCISSOR_TEST);
  }

  /** a `GJCommentListLayer` box (0x291dd0): the colour, its top and bottom edges, the two sides */
  private listBox(left: number, bottom: number, W: number, H: number, s: number) {
    const { renderer, white } = this.scr.art;
    renderer.draw(white.tex, white.texW, white.texH, white.frame, (left + W / 2) * s, (bottom + H / 2) * s, W * s, H * s, 0, 191 / 255, 114 / 255, 62 / 255, 1);
    this.listEdges(left, bottom, W, H, s);
  }

  private listEdges(left: number, bottom: number, W: number, H: number, s: number) {
    const { renderer, sprites } = this.scr.art;
    const top = sprites.require("GJ_commentTop_001.png"), side = sprites.require("GJ_commentSide_001.png");
    drawUiSprite(renderer, top, (left + W / 2) * s, (bottom + 4) * s, { scale: s, flipY: true });
    drawUiSprite(renderer, top, (left + W / 2) * s, (bottom + H - 4) * s, { scale: s });
    const sz = contentSize(side.frame);
    const sy = (H - 5) / sz.h;
    drawUiSprite(renderer, side, (left - 7 + sz.w / 2) * s, (bottom + sz.h * sy / 2) * s, { scale: s, scaleY: sy });
    drawUiSprite(renderer, side, (left + W + 7 - sz.w / 2) * s, (bottom + sz.h * sy / 2) * s, { scale: s, scaleY: sy, flipX: true });
  }

  draw(viewW: number, viewH: number) {
    const { renderer, white, square01, sprites, font, goldFont, chatFont, circle } = this.scr.art;
    // ProfilePage::show: CCEaseElasticOut(CCScaleTo(0.3, 1), 1.6) from 0.1; the dim fades to 150 over 0.14 s
    const s = this.fast ? 1 : 0.1 + 0.9 * easedValue(Math.min(1, this.t / 0.3), 6, 1.6);
    const dim = (150 / 255) * (this.fast ? 1 : Math.min(1, this.t / 0.14));
    renderer.draw(white.tex, white.texW, white.texH, white.frame, 0, 0, viewW, viewH, 0, 0, 0, 0, dim);
    drawNineSlice(renderer, square01, 0, 0, 440 * s, 290 * s);
    const spr = (name: string, x: number, y: number, k = 1, grey = false) =>
      drawUiSprite(renderer, sprites.require(name), x * s, y * s, { scale: k * s, ...(grey ? { r: GREY, g: GREY, b: GREY } : {}) });

    // the name: bigFont at (0, 125), limited to 160 at 0.8; the line under it at (0, 104), 0.8 wide, opacity 100, additive
    const nameScale = limitScale(font, this.name, 160, 0.8);
    drawText(renderer, font, this.name, 0, 125 * s, nameScale * s);
    const line = sprites.require("floorLine_001.png");
    const lsz = contentSize(line.frame);
    renderer.draw(line.sheet.tex, line.sheet.texW, line.sheet.texH, line.frame, 0, 104 * s, lsz.w * 0.8 * s, lsz.h * s, 0, 1, 1, 1, 100 / 255, "additive");
    // the grey "i": scale 0.45, right of the name (its info popup is not decoded)
    const nw = labelWidth(font, this.name, nameScale), nh = font.font.lineHeight * HD * nameScale;
    spr("GJ_infoIcon_001.png", nw / 2 + 8, 125 + nh / 2 - 5, 0.45, true);

    // the icon box: 340x45 around (0, 40); the comment list: 340x100 from y -103
    this.listBox(-170, 17.5, 340, 45, s);
    this.listBox(-170, -103, 340, 100, s);
    // comment history (cx-198, cy) and the comment button (cx+210, cy-134): comments are not built here
    spr("btn_chatHistory_001.png", -198, 0, 1, true);
    spr("GJ_chatBtn_001.png", 210, -134, 1, true);
    // own profile's bottom row: messages, friends, requests, settings, 30 apart around (0, -135)
    const bottom = ["accountBtn_messages_001.png", "accountBtn_friends_001.png", "accountBtn_requests_001.png", "accountBtn_settings_001.png"];
    const widths = bottom.map((n) => contentSize(sprites.require(n).frame).w);
    let bx = -(widths.reduce((a, b) => a + b, 0) + 30 * (bottom.length - 1)) / 2;
    bottom.forEach((n, i) => { spr(n, bx + widths[i] / 2, -135, 1, true); bx += widths[i] + 30; });

    const p = this.profile;
    if (p) {
      // the stats row (0x3c00b3): stars, moons, secret coins, user coins, demons
      const stats: [number, string][] = [[p.stars, "GJ_starsIcon_001.png"], [p.moons, "GJ_moonsIcon_001.png"],
        [p.coins, "GJ_coinsIcon_001.png"], [p.userCoins, "GJ_coinsIcon2_001.png"], [p.demons, "GJ_demonIcon_001.png"]];
      const placed: { text: string; ls: number; x: number; icon: string; ix: number }[] = [];
      let cursor = 0, rowW = 0;
      stats.forEach(([v, icon], k) => {
        const text = points(v);
        const ls = limitScale(font, text, 60, 0.6);
        const lw = labelWidth(font, text, ls);
        const ix = cursor + lw + 14;
        placed.push({ text, ls, x: cursor, icon, ix });
        cursor = ix + 20;
        rowW += lw + 14 + (k === 0 ? 10 : 20);
      });
      const fit = rowW > 420 ? 420 / rowW : 1;
      rowW = Math.min(rowW, 420);
      const ox = -rowW / 2;
      for (const it of placed) {
        drawText(renderer, font, it.text, (ox + it.x * fit) * s, 85 * s, it.ls * fit * s, 0, 0.5);
        spr(it.icon, ox + it.ix * fit, 85, 0.9 * fit);
      }

      // the icon row: eight icons at y 40, 0.95 (swing 0.9); the ship is the menu button above
      ICON_ROW.forEach(({ mode }, i) => {
        if (mode === "ship") return;
        this.drawIcon(renderer, mode, ICON_ROW_X[i] * s, 40 * s, (mode === "swing" ? 0.9 : 0.95) * s);
      });

      // the global rank, when there is one: icon at (cx-164, cy+123), caption +(40, 6), number +(40, -6) chatFont 0.6
      if (p.rank > 0) {
        spr(rankIcon(p.rank), -164, 123);
        spr("gj_globalRankTxt_001.png", -124, 129);
        drawText(renderer, chatFont, String(p.rank), -124 * s, 117 * s, 0.6 * s);
      }
      // what they have beaten, in the lower box (redrawn over by the box's own edges)
      if (p.levels) {
        this.drawBeaten(p.levels, s);
        this.listEdges(-170, -103, 340, 100, s);
      }
    } else if (this.failed) {
      drawText(renderer, goldFont, "Something went wrong...", 0, -53 * s, 0.6 * s);
    }
    if (this.loading) renderer.draw(circle.tex, circle.texW, circle.texH, circle.frame, 0, -53 * s, 40 * s, 40 * s, -this.spin * 360, 1, 1, 1, 0.9);

    for (const [it, b] of this.base) { it.x = b.x * s; it.y = b.y * s; }
    this.menu.draw(renderer);
  }

  dispose() { this.scr.art.renderer.canvas.removeEventListener("wheel", this.onWheel); }
}

