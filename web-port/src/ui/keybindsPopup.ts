/**
 * The custom keybinds popup, opened by the "Keys" button on the Options popup.
 *
 * Rebindable gameplay keys arrived in Geometry Dash 2.209; this port is built
 * from 2.2081, which has no such screen to decode. So the *layout* here is the
 * port's own, assembled from the pieces the 2.2081 popups are made of — the
 * `GJ_square01` panel, the bigFont title 16 below its top, the `GJ_closeBtn`
 * corner button and goldFont `ButtonSprite`s — and nothing in it is a decoded
 * measurement. It is marked as such rather than passed off as sourced.
 *
 * Click a key to rebind it: the next key pressed takes the slot (and is taken
 * away from whatever had it), Escape cancels, Delete or Backspace clears.
 */
import type { Renderer } from "../engine/renderer.ts";
import type { LoadedFont } from "../engine/bmfont.ts";
import { HD } from "../gd/sheets.ts";
import * as save from "../gd/save.ts";
import { KEY_ACTIONS, KEY_SLOTS, bindKey, keyName, type KeyAction } from "../gd/keybinds.ts";
import { MenuItem, UiMenu } from "./controls.ts";
import { drawNineSlice, drawUiSprite, type UiSprites } from "./sprites.ts";
import {
  MORE_OPTIONS_CLOSE_INSET, MORE_OPTIONS_CLOSE_SCALE, POPUP_CLOSE_FRAME, POPUP_CLOSE_SIZE_MULT,
  POPUP_DIM_OPACITY, POPUP_H, POPUP_TITLE_INSET, POPUP_TITLE_SCALE, POPUP_W, drawLabel,
} from "./optionsMenu.ts";
import type { Loose } from "./optionsOverlay.ts";

export interface KeybindsPopupDeps {
  renderer: Renderer;
  sprites: UiSprites;
  font: LoadedFont;
  goldFont: LoadedFont;
  panel: Loose;
  button: Loose;
  white: Loose;
  onClose(): void;
}

// --- the port's own layout (design units, popup-centred) ---
const ROW_TOP = 82;
const ROW_STEP = 32;
const LABEL_X = -182;
const LABEL_SCALE = 0.45;
const LABEL_MAX_W = 150;
const KEY_X0 = 14;
const KEY_STEP = 62;
const KEY_W = 54;
const KEY_CAPTION_W = 44;
const HINT_Y = -POPUP_H / 2 + 44;
const HINT_SCALE = 0.3;
const RESET_Y = -POPUP_H / 2 + 22;
const RESET_W = 70;

export class KeybindsPopup {
  readonly menus: UiMenu[] = [];
  private readonly deps: KeybindsPopupDeps;
  private readonly menu = new UiMenu("keybinds");
  private readonly close: MenuItem;
  /** the slot waiting for a key, if any */
  private capture: { action: KeyAction; slot: number } | null = null;
  private readonly onKey = (e: KeyboardEvent) => {
    if (!this.capture) return;
    // before any scene's own handler: this key is an answer, not a command
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    const { action, slot } = this.capture;
    const binds = save.keybinds();
    if (e.code === "Escape" && action !== "pause") { this.capture = null; return; }
    if (e.code === "Delete" || e.code === "Backspace") bindKey(binds, action, slot, null);
    else if (!bindKey(binds, action, slot, e.code)) return; // not bindable: keep waiting
    save.flush();
    this.capture = null;
  };

  constructor(deps: KeybindsPopupDeps) {
    this.deps = deps;
    const h = deps.goldFont.font.lineHeight * HD + 4;
    KEY_ACTIONS.forEach((a, row) => {
      for (let slot = 0; slot < KEY_SLOTS; slot++) {
        this.menu.add(new MenuItem({
          id: `key-${a.id}-${slot}`,
          content: { w: KEY_W, h },
          x: KEY_X0 + slot * KEY_STEP, y: ROW_TOP - row * ROW_STEP,
          spriteScale: 0.8,
          render: (r, x, y, scale) => {
            const waiting = this.capture?.action === a.id && this.capture.slot === slot;
            const code = save.keybinds()[a.id][slot];
            const text = waiting ? "..." : code ? keyName(code) : "-";
            drawNineSlice(r, deps.button, x, y, KEY_W * scale, h * scale);
            const w = deps.goldFont.measure(text) * HD;
            const fit = w > KEY_CAPTION_W ? KEY_CAPTION_W / w : 1;
            drawLabel(r, deps.goldFont, text, x, y + 2 * scale, fit * scale, 0, "middle",
              code || waiting ? 1 : 0.5);
          },
          onActivate: () => {
            // slots fill left to right: an empty one further along means "the next"
            const used = save.keybinds()[a.id].length;
            this.capture = { action: a.id, slot: Math.min(slot, used) };
          },
        }));
      }
    });
    this.menu.add(new MenuItem({
      id: "keys-reset",
      content: { w: RESET_W + 16, h },
      x: 0, y: RESET_Y, spriteScale: 0.8,
      render: (r, x, y, scale) => {
        drawNineSlice(r, deps.button, x, y, (RESET_W + 16) * scale, h * scale);
        drawLabel(r, deps.goldFont, "Reset", x, y + 2 * scale, scale);
      },
      onActivate: () => { this.capture = null; save.resetKeybinds(); },
    }));
    this.close = this.menu.add(new MenuItem({
      id: "close", frame: deps.sprites.require(POPUP_CLOSE_FRAME),
      spriteScale: MORE_OPTIONS_CLOSE_SCALE, sizeMult: POPUP_CLOSE_SIZE_MULT,
      x: -POPUP_W / 2 + MORE_OPTIONS_CLOSE_INSET, y: POPUP_H / 2 - MORE_OPTIONS_CLOSE_INSET,
      onActivate: deps.onClose,
    }));
    this.menus.push(this.menu);
    addEventListener("keydown", this.onKey, { capture: true });
  }

  /** true while a slot is waiting for its key — Escape then cancels that, not the popup */
  get capturing(): boolean { return this.capture !== null; }

  dispose() {
    this.capture = null;
    removeEventListener("keydown", this.onKey, { capture: true });
  }

  layout(_viewW = 0) { this.menu.setPosition(0, 0); }

  controls(): { id: string; x: number; y: number; w: number; h: number }[] {
    return this.menu.items.map((it) => ({
      id: it.id, x: this.menu.x + it.x, y: this.menu.y + it.y, w: it.contentW, h: it.contentH,
    }));
  }

  draw(viewW: number, viewH: number) {
    const { renderer, font, sprites } = this.deps;
    renderer.draw(this.deps.white.tex, this.deps.white.texW, this.deps.white.texH, this.deps.white.frame,
      0, 0, viewW, viewH, 0, 0, 0, 0, POPUP_DIM_OPACITY);
    drawNineSlice(renderer, this.deps.panel, 0, 0, POPUP_W, POPUP_H);
    drawLabel(renderer, font, "Keys", 0, POPUP_H / 2 - POPUP_TITLE_INSET, POPUP_TITLE_SCALE);
    KEY_ACTIONS.forEach((a, row) => {
      const w = font.measure(a.label) * HD * LABEL_SCALE;
      const s = w > LABEL_MAX_W ? LABEL_SCALE * LABEL_MAX_W / w : LABEL_SCALE;
      drawLabel(renderer, font, a.label, LABEL_X, ROW_TOP - row * ROW_STEP, s, -1);
    });
    const hint = this.capture
      ? "Press a key.  Esc cancels, Delete clears."
      : "Click a key to change it.";
    drawLabel(renderer, font, hint, 0, HINT_Y, HINT_SCALE, 0, "middle", 0.8);
    for (const it of this.menu.items) {
      if (it === this.close) {
        drawUiSprite(renderer, sprites.require(POPUP_CLOSE_FRAME),
          this.menu.x + it.x, this.menu.y + it.y, { scale: MORE_OPTIONS_CLOSE_SCALE * it.scale });
      } else it.draw(renderer, this.menu.x, this.menu.y);
    }
  }
}
