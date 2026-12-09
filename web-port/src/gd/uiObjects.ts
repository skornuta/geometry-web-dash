// UI objects (trigger 3613, `UISettingsGameObject`): a group pinned to the
// screen instead of the world. `GJBaseGameLayer::positionUIObjects` (win
// 0x226070) runs once at level setup; each object it takes leaves the level's
// sections (`addUIObject` win 0x225f50), so it is never culled, never faded
// at the screen's edges and never collided with, and sits in a layer over the
// level that the camera does not move.
import type { Level } from "./level.ts";
import { propBool, propInt } from "./props.ts";
import { parseGroups } from "./triggers.ts";

/** half the width and height the editor lays UI out for (win 0x623408, 0x623370) */
const REF_HALF_W = 240, REF_HALF_H = 160;

/**
 * Where each UI object sits on a `winW` x `winH` screen (design points,
 * origin bottom left), by its index in `level.objects`.
 *
 * Per trigger: group key 51 is positioned about the main object of group key
 * 71 (`tryGetMainObject` win 0x224520: the group's parent, key 274, or its
 * only member). Key 385 picks the x anchor — 2 centre, 3 left, 4 right, else
 * whichever side of the centre object the object is on — and key 386 the y
 * anchor (6 centre, 7 bottom, 8 top, else by side); keys 387/388 scale the
 * offset by the screen's size over the reference 480 x 320. When group 51
 * has a parent, only the parent is placed and the rest keep their offset
 * from it.
 */
export function uiPlacement(level: Level, winW: number, winH: number): Map<number, { x: number; y: number }> {
  const out = new Map<number, { x: number; y: number }>();
  const objs = level.objects;
  let groups: number[][] | null = null;
  const membersOf = (g: number) => {
    groups ??= objs.map((o) => parseGroups(o));
    const m: number[] = [];
    for (let i = 0; i < objs.length; i++) if (groups[i].includes(g)) m.push(i);
    return m;
  };
  const parentOf = (g: number, members: number[]) =>
    members.find((i) => (objs[i].props.get(274) ?? "").split(".").includes(String(g)));
  const kx = winW * 0.5 / REF_HALF_W, ky = winH * 0.5 / REF_HALF_H;
  for (const t of objs) {
    if (t.id !== 3613) continue;
    const group = propInt(t.props, 51, 0), centre = propInt(t.props, 71, 0);
    if (!(group > 0) || !(centre > 0)) continue;
    const members = membersOf(group);
    const cm = membersOf(centre);
    const main = parentOf(centre, cm) ?? (cm.length === 1 ? cm[0] : undefined);
    if (main === undefined || !members.length) continue;
    const ref = objs[main];
    const parent = parentOf(group, members);
    const xRefKey = propInt(t.props, 385, 0), yRefKey = propInt(t.props, 386, 0);
    const xRel = propBool(t.props, 387), yRel = propBool(t.props, 388);
    for (const i of parent !== undefined ? [parent] : members) {
      if (out.has(i)) continue;
      const o = objs[i];
      const xRef = xRefKey <= 1 ? (ref.x <= o.x ? 4 : 3) : xRefKey;
      const yRef = yRefKey === 5 || yRefKey === 0 ? (ref.y <= o.y ? 8 : 7) : yRefKey;
      let x = o.x, y = o.y;
      if (xRef === 2) x = (o.x - ref.x) * (xRel ? kx : 1) + winW * 0.5;
      else if (xRef === 3) x = (o.x - (ref.x - REF_HALF_W)) * (xRel ? kx : 1);
      else if (xRef === 4) x = (o.x - (ref.x + REF_HALF_W)) * (xRel ? kx : 1) + winW;
      if (yRef === 6) y = (o.y - ref.y) * (yRel ? ky : 1) + winH * 0.5;
      else if (yRef === 7) y = (o.y - (ref.y - REF_HALF_H)) * (yRel ? ky : 1);
      else if (yRef === 8) y = (o.y - (ref.y + REF_HALF_H)) * (yRel ? ky : 1) + winH;
      out.set(i, { x, y });
      if (i === parent) {
        const dx = x - o.x, dy = y - o.y;
        for (const j of members) {
          if (out.has(j)) continue;
          out.set(j, { x: objs[j].x + dx, y: objs[j].y + dy });
        }
      }
    }
  }
  return out;
}
