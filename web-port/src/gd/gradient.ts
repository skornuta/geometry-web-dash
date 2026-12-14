// Where a Gradient trigger (2903) puts the four corners of its layer —
// `GJBaseGameLayer::updateGradientLayers` (win 0x21fbe0).
import { propBool, propInt } from "./props.ts";

export interface Pt { x: number; y: number }
export interface GradientCorners { bl: Pt; br: Pt; tl: Pt; tr: Pt }

/**
 * `box` is the layer with nothing set (the view), `anchor` the main object of
 * a group at its live position, or null.
 *
 * Edge mode (0x220427-0x2207e2): keys 203 / 204 / 205 / 206 are objects whose
 * y or x replace the top, bottom, left and right edges of the box.
 *
 * Vertex mode (key 207, `m_vertexMode` +0x75c; 0x2207e3-0x220994): the same
 * four keys are instead the bottom-left, bottom-right, top-left and top-right
 * corners themselves, each defaulting to that corner of the box, and the layer
 * is the quad through them (`CCLayerColor::setVertices`). The colours stay on
 * their corners.
 */
export function gradientCorners(
  props: Map<number, string>, box: { x0: number; y0: number; x1: number; y1: number },
  anchor: (group: number) => Pt | null,
): GradientCorners | null {
  const a = anchor(propInt(props, 203, 0)), b = anchor(propInt(props, 204, 0));
  const c = anchor(propInt(props, 205, 0)), d = anchor(propInt(props, 206, 0));
  let { x0, y0, x1, y1 } = box;
  if (propBool(props, 207)) {
    return {
      bl: a ?? { x: x0, y: y0 }, br: b ?? { x: x1, y: y0 },
      tl: c ?? { x: x0, y: y1 }, tr: d ?? { x: x1, y: y1 },
    };
  }
  if (b) y0 = b.y;
  if (a) y1 = a.y;
  if (c) x0 = c.x;
  if (d) x1 = d.x;
  if (x1 <= x0 || y1 <= y0) return null;
  return { bl: { x: x0, y: y0 }, br: { x: x1, y: y0 }, tl: { x: x0, y: y1 }, tr: { x: x1, y: y1 } };
}
