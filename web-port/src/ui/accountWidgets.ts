// Building blocks the account screens share: a label with an anchor and a
// colour, `limitLabelWidth`, the game's `ButtonSprite`, and `CCTextInputNode`.
// Positions are design units with the screen centre at (0, 0), y up.

import type { Renderer } from "../engine/renderer.ts";
import type { LoadedFont } from "../engine/bmfont.ts";
import { HD } from "../gd/sheets.ts";
import { drawNineSlice, type LooseTexture } from "./sprites.ts";
import { MenuItem } from "./controls.ts";

export type Rgb = readonly [number, number, number];
export const WHITE: Rgb = [255, 255, 255];

/** a label's natural width at a cocos scale */
export const labelWidth = (font: LoadedFont, text: string, scale: number) => font.measure(text) * HD * scale;

/** `CCLabelBMFont::limitLabelWidth(width, defaultScale, minScale)` */
export function limitScale(font: LoadedFont, text: string, width: number, scale: number, min = 0): number {
  const natural = labelWidth(font, text, 1);
  if (natural * scale <= width || natural <= 0) return scale;
  return Math.max(min, width / natural);
}

/**
 * Draw a one-line label with a cocos anchor: `ax`/`ay` are 0 (left/bottom),
 * 0.5 (centre) or 1 (right/top). The box is the text's width by the font's
 * line height, as `CCLabelBMFont`'s content size is.
 */
export function drawText(
  renderer: Renderer, font: LoadedFont, text: string, x: number, y: number, scale: number,
  ax = 0.5, ay = 0.5, color: Rgb = WHITE, a = 1,
) {
  const sc = HD * scale;
  const w = font.measure(text) * sc, h = font.font.lineHeight * sc;
  const left = x - w * ax;
  const top = y + h * (1 - ay);
  const baseline = top - font.font.base * sc;
  font.draw(renderer, text, left, baseline, sc, color[0] / 255, color[1] / 255, color[2] / 255, a, -1);
}

export interface ButtonSpriteOptions {
  /** the width asked for; 0 lets the caption decide */
  width?: number;
  /** the caption's scale */
  scale?: number;
  /** `absolute`: the background is the width asked for, not the caption's */
  absolute?: boolean;
  /** a fixed background height; 0 takes the caption's */
  height?: number;
}

/**
 * `ButtonSprite::create(caption, width, minWidth, scale, absolute, font, bg, height)`.
 * The background is `(width + 16, caption height + 4)` (`setString` +364..444,
 * the rule the options buttons were checked against); the caption shrinks to
 * the width, never past its scale, and sits 2 above centre (`m_labelOffset`
 * for goldFont). With `absolute` off and no width the background follows the
 * caption. A fixed `height` replaces the caption height (APPROXIMATION: how
 * `height` enters the size is not decoded).
 */
export function buttonSprite(
  id: string, font: LoadedFont, bg: LooseTexture, caption: string, opts: ButtonSpriteOptions, onActivate?: () => void,
  dim = () => false,
): MenuItem {
  const scale = opts.scale ?? 1, width = opts.width ?? 0;
  const natural = labelWidth(font, caption, scale);
  const capScale = width > 0 && natural > width ? scale * (width / natural) : scale;
  const w = (opts.absolute && width > 0 ? width : labelWidth(font, caption, capScale)) + 16;
  const h = opts.height ? opts.height : font.font.lineHeight * HD + 4;
  return new MenuItem({
    id, content: { w, h }, onActivate,
    render: (r, x, y, s) => {
      const t = dim() ? 125 / 255 : 1;
      drawNineSlice(r, bg, x, y, w * s, h * s, { r: t, g: t, b: t });
      drawText(r, font, caption, x, y + 2 * s, capScale * s, 0.5, 0.5, dim() ? [125, 125, 125] : WHITE);
    },
  });
}

/** `GameToolbox::alignItemsHorisontally(items, gap, centre)`: a row of items centred on `cx` */
export function alignRow(items: MenuItem[], gap: number, cx: number, cy: number) {
  const total = items.reduce((n, it) => n + it.contentW, 0) + gap * (items.length - 1);
  let x = cx - total / 2;
  for (const it of items) {
    it.x = x + it.contentW / 2;
    it.y = cy;
    x += it.contentW + gap;
  }
}

/**
 * `CCTextInputNode`: a real `<input>` for the typing (focus, the on-screen
 * keyboard, paste), invisible over the canvas, with the text drawn by the
 * game's own rule: the label in bigFont, shrunk to the field's width and never
 * past `maxLabelScale` 0.8; the placeholder in (120,170,240) at 0.5. A
 * password field shows one `*` per character.
 */
export class TextField {
  readonly input: HTMLInputElement;
  constructor(
    readonly opts: {
      placeholder: string; maxLength: number; allowed: string; password?: boolean;
      /** the input node's size (the box drawn behind it is the caller's) */
      w: number; h: number;
      autocomplete?: string;
      onChange?(): void; onSubmit?(): void; onBlur?(): void;
    },
  ) {
    const el = document.createElement("input");
    el.type = opts.password ? "password" : opts.autocomplete === "email" ? "email" : "text";
    el.maxLength = opts.maxLength;
    el.autocapitalize = "off";
    el.autocomplete = (opts.autocomplete ?? "off") as AutoFill;
    el.spellcheck = false;
    el.setAttribute("aria-label", opts.placeholder);
    Object.assign(el.style, {
      position: "fixed", zIndex: "6", border: "0", outline: "0", background: "transparent",
      color: "transparent", caretColor: "transparent", padding: "0", margin: "0", opacity: "0",
    } satisfies Partial<CSSStyleDeclaration>);
    el.addEventListener("input", () => {
      // the node's own filter: characters outside its set never arrive
      const kept = [...el.value].filter((c) => opts.allowed.includes(c)).join("").slice(0, opts.maxLength);
      if (kept !== el.value) el.value = kept;
      opts.onChange?.();
    });
    el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { el.blur(); opts.onSubmit?.(); }
      if (e.key === "Escape") el.blur();
    });
    el.addEventListener("keyup", (e) => e.stopPropagation());
    el.addEventListener("blur", () => opts.onBlur?.());
    document.body.appendChild(el);
    this.input = el;
  }

  get value(): string { return this.input.value; }
  set value(v: string) { this.input.value = v; }

  /** keep the `<input>` over the field's place on the canvas */
  place(canvas: HTMLCanvasElement, viewScale: number, x: number, y: number) {
    const r = canvas.getBoundingClientRect();
    const k = (r.width / canvas.width) * viewScale; // CSS pixels per design unit
    const { w, h } = this.opts;
    this.input.style.left = `${r.left + r.width / 2 + (x - w / 2) * k}px`;
    this.input.style.top = `${r.top + r.height / 2 - (y + h / 2) * k}px`;
    this.input.style.width = `${w * k}px`;
    this.input.style.height = `${h * k}px`;
    this.input.style.fontSize = `${Math.max(16, 12 * k)}px`; // 16px+: iOS does not zoom on focus
  }

  setEnabled(on: boolean) { this.input.disabled = !on; }

  draw(renderer: Renderer, font: LoadedFont, x: number, y: number, s = 1) {
    const v = this.input.value;
    if (!v) {
      drawText(renderer, font, this.opts.placeholder, x, y, 0.5 * s, 0.5, 0.5, [120, 170, 240]);
      return;
    }
    const shown = this.opts.password ? "*".repeat(v.length) : v;
    drawText(renderer, font, shown, x, y, limitScale(font, shown, this.opts.w * s, 0.8 * s), 0.5, 0.5);
  }

  dispose() { this.input.remove(); }
}

/** the character sets the game's fields accept (`AccountLoginLayer` / `AccountRegisterLayer`) */
export const LETTERS_DIGITS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
export const LOGIN_NAME_CHARS = ` ${LETTERS_DIGITS}`;
export const PASSWORD_CHARS = ` ${LETTERS_DIGITS}-_.~!*'();:@+$,/?#[]&`;
export const EMAIL_CHARS = ` ${LETTERS_DIGITS}-_@.`;
