// A player icon as the game's `SimplePlayer` draws it: the layered sprite
// (glow, main in colour 1, detail in colour 2, extra and dome uncoloured), or
// for the robot and spider the seven skeletal parts in their `idle` pose.
// Shared by the garage and the profile page.

import type { Renderer } from "../engine/renderer.ts";
import { BACK_LIMB_TINT, ROBOT_ANIM, SPIDER_ANIM } from "../gd/anim.ts";
import { particleColors } from "../gd/effects.ts";
import { PLAYER_COLORS, iconFrames, playerColor, playerGlow, type IconMode } from "../gd/icons.ts";
import { drawUiSprite, type UiFrame, type UiSprites } from "./sprites.ts";

const kitColor = (i: number) => PLAYER_COLORS[Math.max(0, Math.min(PLAYER_COLORS.length - 1, i | 0))];

export interface IconColors { col1: number; col2: number; glow: boolean; glowCol?: number }
type Rgb = { r: number; g: number; b: number };

/**
 * Robot and spider are **seven skeletal parts**, not one sprite: the game
 * builds them through `GJRobotSprite` / `GJSpiderSprite`. The pose is the
 * game's own `idle` frame out of `objectDefinitions.plist` (generated into
 * `anim.ts`).
 */
function drawLimbed(
  renderer: Renderer, sprites: UiSprites, m: "robot" | "spider", idx: number, x: number, y: number,
  scale: number, a: number, c1: Rgb, c2: Rgb, glow: ReturnType<typeof playerGlow> | null,
): boolean {
  const parts = (m === "robot" ? ROBOT_ANIM : SPIDER_ANIM).idle?.frames[0];
  if (!parts) return false;
  const dark = BACK_LIMB_TINT[m];
  const placed = parts.map((part) => {
    const put = (name: string | undefined, r: number, g: number, b: number) => {
      if (!name || !sprites.has(name)) return;
      drawUiSprite(renderer, sprites.require(name),
        x + part.x * scale, y + part.y * scale,
        { scale: scale * part.sx, rotation: (-part.r * Math.PI) / 180, r, g, b, a });
    };
    return { part, n: iconFrames(m, idx, part.l), put };
  });
  // one glow node behind the whole body (`GJRobotSprite::m_glowSprite`)
  if (glow?.visible) for (const { n, put } of placed) put(n.glow, glow.r, glow.g, glow.b);
  for (const { part, n, put } of placed) {
    const t = part.b ? dark : 1;
    // colour 2 behind each part's body, as on the cube
    put(n.detail, c2.r * t, c2.g * t, c2.b * t);
    put(n.main, c1.r * t, c1.g * t, c1.b * t);
    put(n.extra, t, t, t);
  }
  return true;
}

/**
 * Draw one icon. `colors` is a kit (the player's colours and glow), or an
 * explicit pair of RGB colours with no glow, as the garage grid uses.
 */
export function drawPlayerIcon(
  renderer: Renderer, sprites: UiSprites, m: IconMode, idx: number, x: number, y: number, scale: number,
  colors: IconColors | readonly [readonly [number, number, number], readonly [number, number, number]], a = 1,
) {
  const n = iconFrames(m, idx);
  const pair = Array.isArray(colors) ? colors as readonly [readonly [number, number, number], readonly [number, number, number]] : null;
  const kit = pair ? null : colors as IconColors;
  const c1 = pair ? { r: pair[0][0] / 255, g: pair[0][1] / 255, b: pair[0][2] / 255 } : playerColor(kit!.col1);
  const c2 = pair ? { r: pair[1][0] / 255, g: pair[1][1] / 255, b: pair[1][2] / 255 } : playerColor(kit!.col2);
  const put = (name: string | undefined, r: number, g: number, b: number) => {
    if (!name || !sprites.has(name)) return;
    const f: UiFrame = sprites.require(name);
    drawUiSprite(renderer, f, x, y, { scale, r, g, b, a });
  };
  // the glow is `SimplePlayer::updateColors`': the same colour and rule as the
  // player's (`playerGlow`); explicit colours (the grid's grey icons) have none
  const glow = kit ? playerGlow(kit.glow, kitColor(kit.col1), particleColors(kitColor(kit.col1), kitColor(kit.col2)).b,
    kit.glowCol === undefined ? undefined : kitColor(kit.glowCol)) : null;
  if ((m === "robot" || m === "spider") && drawLimbed(renderer, sprites, m, idx, x, y, scale, a, c1, c2, glow)) return;
  if (glow?.visible) put(n.glow, glow.r, glow.g, glow.b);
  // colour 2 sits behind the body, and the UFO dome behind that (`SimplePlayer::init`,
  // win 0x279490: the second layer is the first layer's child at z -1, the dome at -2)
  put(n.dome, 1, 1, 1);
  put(n.detail, c2.r, c2.g, c2.b);
  put(n.main, c1.r, c1.g, c1.b);
  put(n.extra, 1, 1, 1);
}
