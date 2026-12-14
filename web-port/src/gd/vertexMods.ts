// Sprite vertex modifiers: how the game cuts a square block texture into a
// slope's shape. RobTop's `CCSprite` has one modifier per top corner
// (`setTlVertexMod` / `setTrVertexMod`, libcocos2d +0x234 / +0x238); in
// `setTextureRect` (dll 0x8d031-0x8d17a) a corner with modifier m sits at
// `bottom + (1 - m) * height` with its texture coordinate moved the same way,
// so 1 folds the corner onto the bottom edge (a triangle) and 0.5 halves that
// side. `GameObject::setupCustomSprites` (win 0x1aef00, calls at
// 0x1ba3ab-0x1bb89d) sets them for the 41 slope fill pieces below - on the
// object's own sprite, on its colour sprite (+0x380), or on the children it
// adds at x -15 / +15 (and their colour twins).
//
// Transcribed from those call sites by walking the function's id switch.
// UNSURE: 1789-1792 pass two tests the walk could not resolve (0x1bac49,
// 0x1bacbe, 0x1baf1c); their rows take the fall-through side.
//
// The two-piece objects do not draw a sprite of their own: the same code calls
// `setDontDraw(true)` on the object (0x1ba616 for 1794-1810, and the matching
// call of each other family) and on the colour sprite it adds (0x1ba8d7), so
// only the cut children show (`HIDES_OWN_SPRITE`).
export interface VertexMod {
  /** which sprite of the object: its own, its colour sprite, a child or a colour child at `dx` */
  kind: "self" | "color" | "child" | "colorChild";
  dx: number;
  tl: number; tr: number;
}
export const VERTEX_MODS: ReadonlyMap<number, readonly VertexMod[]> = new Map([
  [1769, [{ kind: "self", dx: 0, tl: 1, tr: 0 }]],
  [1770, [{ kind: "self", dx: 0, tl: 0, tr: 1 }]],
  [1771, [{ kind: "self", dx: 0, tl: 0, tr: 1 }]],
  [1772, [{ kind: "self", dx: 0, tl: 1, tr: 0 }]],
  [1773, [{ kind: "child", dx: -15, tl: 1, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 0 }, { kind: "colorChild", dx: 15, tl: 0.45, tr: 0 }]],
  [1774, [{ kind: "child", dx: -15, tl: 1, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 0 }, { kind: "colorChild", dx: 15, tl: 0.3, tr: 0 }]],
  [1775, [{ kind: "child", dx: -15, tl: 0, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 1 }, { kind: "colorChild", dx: -15, tl: 0, tr: 0.5 }]],
  [1776, [{ kind: "child", dx: -15, tl: 0, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 1 }]],
  [1777, [{ kind: "self", dx: 0, tl: 0, tr: 0.95 }]],
  [1778, [{ kind: "self", dx: 0, tl: 0.85, tr: 0 }]],
  [1779, [{ kind: "self", dx: 0, tl: 1, tr: -0.15 }]],
  [1780, [{ kind: "self", dx: 0, tl: 0.05, tr: 1 }]],
  [1781, [{ kind: "self", dx: 0, tl: 0, tr: 1 }, { kind: "color", dx: 0, tl: 0, tr: 1 }]],
  [1782, [{ kind: "self", dx: 0, tl: 1, tr: 0 }, { kind: "color", dx: 0, tl: 1, tr: 0 }]],
  [1783, [{ kind: "self", dx: 0, tl: 1, tr: 0 }, { kind: "color", dx: 0, tl: 1, tr: 0 }]],
  [1784, [{ kind: "self", dx: 0, tl: 0, tr: 1 }, { kind: "color", dx: 0, tl: 0, tr: 1 }]],
  [1785, [{ kind: "child", dx: -15, tl: 0.9, tr: 0.45 }, { kind: "child", dx: 15, tl: 0.45, tr: 0 }]],
  [1786, [{ kind: "child", dx: -15, tl: 1, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.6, tr: 0.1 }]],
  [1787, [{ kind: "child", dx: -15, tl: 0.05, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 0.9 }]],
  [1788, [{ kind: "child", dx: -15, tl: 0, tr: 0.4 }, { kind: "child", dx: 15, tl: 0.5, tr: 1 }]],
  [1789, [{ kind: "child", dx: -15, tl: 1, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 0 }, { kind: "colorChild", dx: -15, tl: 1, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.5, tr: 0.1 }]],
  [1790, [{ kind: "child", dx: -15, tl: 1, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 0 }, { kind: "colorChild", dx: -15, tl: 1, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.5, tr: 0.1 }]],
  [1791, [{ kind: "child", dx: -15, tl: 0, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 1 }, { kind: "colorChild", dx: -15, tl: 0.1, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.77, tr: 1 }]],
  [1792, [{ kind: "child", dx: -15, tl: 0, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 1 }, { kind: "colorChild", dx: -15, tl: 0.1, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.77, tr: 1 }]],
  [1793, [{ kind: "self", dx: 0, tl: 1, tr: 0 }, { kind: "color", dx: 0, tl: 1, tr: 0 }]],
  [1794, [{ kind: "child", dx: -15, tl: 1, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 0 }, { kind: "colorChild", dx: -15, tl: 1, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.5, tr: 0.1 }]],
  [1795, [{ kind: "self", dx: 0, tl: 1, tr: 0 }, { kind: "color", dx: 0, tl: 1, tr: 0 }]],
  [1796, [{ kind: "child", dx: -15, tl: 1, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 0 }, { kind: "colorChild", dx: 15, tl: 0.5, tr: 0.2 }]],
  [1797, [{ kind: "self", dx: 0, tl: 1, tr: 0 }, { kind: "color", dx: 0, tl: 1, tr: 0 }]],
  [1799, [{ kind: "self", dx: 0, tl: 1, tr: 0 }, { kind: "color", dx: 0, tl: 1, tr: 0 }]],
  [1800, [{ kind: "child", dx: -15, tl: 1, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 0 }, { kind: "colorChild", dx: -15, tl: 1, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.5, tr: 0 }]],
  [1801, [{ kind: "self", dx: 0, tl: 1, tr: 0 }, { kind: "color", dx: 0, tl: 1, tr: 0 }]],
  [1802, [{ kind: "child", dx: -15, tl: 1, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 0 }, { kind: "colorChild", dx: -15, tl: 1, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.5, tr: 0 }]],
  [1803, [{ kind: "self", dx: 0, tl: 0, tr: 1 }, { kind: "color", dx: 0, tl: 0, tr: 1 }]],
  [1804, [{ kind: "child", dx: -15, tl: 0, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 1 }, { kind: "colorChild", dx: -15, tl: 0, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.5, tr: 1 }]],
  [1805, [{ kind: "self", dx: 0, tl: 0, tr: 1 }, { kind: "color", dx: 0, tl: 0, tr: 1 }]],
  [1806, [{ kind: "child", dx: -15, tl: 0, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 1 }, { kind: "colorChild", dx: -15, tl: 0, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.5, tr: 1 }]],
  [1807, [{ kind: "self", dx: 0, tl: 0, tr: 1 }, { kind: "color", dx: 0, tl: 0.1, tr: 1 }]],
  [1808, [{ kind: "child", dx: -15, tl: 0, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.6, tr: 1 }, { kind: "colorChild", dx: -15, tl: 0, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.8, tr: 1 }]],
  [1809, [{ kind: "self", dx: 0, tl: 0, tr: 1 }, { kind: "color", dx: 0, tl: 0, tr: 1 }]],
  [1810, [{ kind: "child", dx: -15, tl: 0, tr: 0.5 }, { kind: "child", dx: 15, tl: 0.5, tr: 1 }, { kind: "colorChild", dx: -15, tl: 0, tr: 0.5 }, { kind: "colorChild", dx: 15, tl: 0.5, tr: 1 }]],
]);

/**
 * Objects whose own sprite, and own colour sprite, the game marks not to be
 * drawn. 1758-1763 are the slope glow strips: `setDontDraw(true)` at 0x1bb8af /
 * 0x1bb9a9, before the gradient child is added - their own frame is a slope
 * outline that never shows.
 *
 * The same walk finds the call for 351 ids in all (saws, rings, perspective
 * blocks...). Only the ones whose own frame is that outline placeholder are
 * listed: for the others this table's own frame is the art the game draws
 * through a child.
 */
export const HIDES_OWN_SPRITE: ReadonlySet<number> = new Set([1758, 1759, 1760, 1761, 1762, 1763, 1773, 1774, 1775, 1776, 1785, 1786, 1787, 1788, 1789, 1790, 1791, 1792, 1794, 1796, 1800, 1802, 1804, 1806, 1808, 1810]);
