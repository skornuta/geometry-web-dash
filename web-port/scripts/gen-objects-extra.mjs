// Generates src/gd/objectsExtra.ts — every object id the game knows that the
// 22 main levels never use, so that downloaded levels draw and collide.
//
// `objects.ts` (gen-objects.mjs) is scoped to the ids the main levels use and
// is refined per id from native dumps of those levels. This table covers the
// rest of `ObjectToolbox` (4092 ids in 2.2081) from three sources:
//
//  - ids OpenGD's Content/Custom/object.json has (the 2.1 set): its type,
//    colour slot, channels, z layer / order and child sprites, exactly as
//    gen-objects.mjs reads them. Frame names follow the game's own table where
//    the two differ (FRAME_FIX below, from ObjectToolbox::init).
//  - the 2.2 ids OpenGD predates: the frame from the game's ObjectToolbox table
//    (scripts/binary/toolbox-extra.txt, run-length packed) and the type, z
//    order and z layer the game's own setup writes for that id
//    (scripts/binary/custom-setup-22.txt — see custom_setup.py: the Windows
//    2.2081 `EnhancedGameObject::customSetup` 0x1a4f70 and the
//    `GameObject::customSetup` 0x190e20 it falls through to, run under
//    emulation for every id, recording the fields they store).
//  - `edit_*` frames are editor icons: invisible in play (EDITOR_ONLY_IDS).
//
// What the setup routine shows about the 2.2 art: the pixel blocks
// (`pixelb_*`), the `gdh_*` tilesets and `smartBlock` are all type 7,
// decoration — levels built from them get their collision from separate
// outline / collision blocks. Only `gdh_spike_01..04` (3034-3037) are hazards.
//
// Usage: node scripts/gen-objects-extra.mjs   (after gen-objects.mjs)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAtlas } from "../src/engine/atlas.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC_URL = "https://raw.githubusercontent.com/Open-GD/OpenGD/main/Content/Custom/object.json";
const DATA = path.join(ROOT, "data", "opengd-object.json");
const OUT = path.join(ROOT, "src", "gd", "objectsExtra.ts");

const SHEETS = [
  ["game", "GJ_GameSheet-hd"], ["game02", "GJ_GameSheet02-hd"], ["game03", "GJ_GameSheet03-hd"],
  ["game04", "GJ_GameSheet04-hd"], ["icons", "GJ_GameSheetIcons-hd"], ["fire", "FireSheet_01-hd"],
  ["particle", "GJ_ParticleSheet-hd"], ["pixel", "PixelSheet_01-hd"],
];

/** GameObjectType -> the port's coarse kind (same table as gen-objects.mjs) */
const KIND_BY_TYPE = {
  0: "solid", 2: "hazard", 3: "portal", 4: "portal", 5: "portal", 6: "portal",
  7: "deco", 8: "pad", 9: "pad", 10: "pad", 11: "orb", 12: "orb", 13: "orb",
  14: "portal", 15: "portal", 16: "portal", 17: "portal", 18: "portal", 19: "portal",
  20: "speed", 21: "solid", 22: "coin", 23: "portal", 24: "portal", 25: "slope",
  26: "portal", 27: "portal", 28: "portal", 29: "orb", 30: "coin", 31: "coin",
  32: "orb", 33: "portal", 34: "pad", 35: "orb", 36: "orb", 37: "orb", 38: "orb",
  39: "solid", 40: "deco", 41: "portal", 43: "orb", 47: "hazard",
};

/**
 * Types the port has no behaviour for yet, drawn but not acted on: the gravity
 * toggle portal (42), the spider pad (44) and the teleport orb (46). Filed as
 * decoration so that touching one does nothing rather than something wrong.
 */
const UNHANDLED_TYPES = new Set([42, 44, 46]);
/**
 * 2063 is the 2.2 checkpoint object. Its type is 20 (Modifier), the type the
 * speed portals share, and the port reads 20 as a speed change — so it is
 * drawn only, until checkpoints placed in a level are implemented.
 */
const DRAW_ONLY_IDS = new Set([2063]);

/**
 * 2.1 ids where the game's own ObjectToolbox names a different frame than
 * OpenGD (from the same comparison as scripts/binary/object-corrections.json).
 * The `persp_outline_02` family (561, 570, 588, 597, 606, 615, 633, 1562) is
 * left on OpenGD's name, as the main table leaves it.
 */
const FRAME_FIX = {
  196: "plank_01_small_001.png", 204: "invis_plank_01_small_001.png", 220: "colorSquare_01_small_001.png",
  247: "lightsquare_02_01_001.png", 252: "lightsquare_02_06_001.png", 253: "lightsquare_02_07_001.png",
  261: "lightsquare_03_07_001.png", 275: "lightsquare_05_07_001.png", 463: "d_thorn_03_001.png",
  465: "d_thorn_05_001.png", 489: "block002_05_001.png", 1715: "pit_01_001.png",
  ...Object.fromEntries([1249, 1253, 1254, 1255, ...Array.from({ length: 14 }, (_, i) => 1277 + i)]
    .map((id) => [id, "block009c_base_001.png"])),
};
/** 914 is the start position: the game's table has only an editor icon for it */
const EDITOR_ONLY_21 = [914];

function frameIndex() {
  const index = new Map();
  for (const [key, file] of SHEETS) {
    const xml = fs.readFileSync(path.join(ROOT, "public", "assets", `${file}.plist`), "utf8");
    for (const [name, f] of parseAtlas(xml)) {
      if (!index.has(name)) index.set(name, { sheet: key, w: f.sourceW / 2, h: f.sourceH / 2 });
    }
  }
  return index;
}

/** `1919+3 bush_<01>_001` -> 1919 bush_01_001, 1920 bush_02_001, 1921 bush_03_001 */
function readToolbox() {
  const out = new Map();
  for (const line of fs.readFileSync(path.join(ROOT, "scripts", "binary", "toolbox-extra.txt"), "utf8").split("\n")) {
    if (!line.trim()) continue;
    const [head, name] = line.split(" ");
    const [start, count] = head.split("+").map(Number);
    const m = /<(\d+)>/.exec(name);
    for (let i = 0; i < (count || 1); i++) {
      const frame = m ? name.replace(m[0], String(+m[1] + i).padStart(m[1].length, "0")) : name;
      out.set(start + i, `${frame}.png`);
    }
  }
  return out;
}

/** `2070-2081 t7 z9 l3 f425 f514` -> per-id { type, z, layer, flags } */
function readSetup() {
  const out = new Map();
  for (const line of fs.readFileSync(path.join(ROOT, "scripts", "binary", "custom-setup-22.txt"), "utf8").split("\n")) {
    if (!line.trim()) continue;
    const [head, ...fields] = line.split(" ");
    const [a, b = a] = head.split("-").map(Number);
    const e = { flags: new Set() };
    for (const f of fields) {
      const v = f.slice(f.startsWith("sx") || f.startsWith("sy") ? 2 : f.startsWith("rot") ? 3 : f.startsWith("rf") ? 2 : 1);
      if (f.startsWith("sx")) e.sx = +v;
      else if (f.startsWith("sy")) e.sy = +v;
      else if (f.startsWith("rot")) e.rot = +v;
      else if (f[0] === "t") e.type = v === "-" ? undefined : +v;
      else if (f[0] === "z") e.z = v === "-" ? undefined : +v;
      // the field is a signed int: 4294967295 is -1 (the B3 layer)
      else if (f[0] === "l") e.layer = v === "-" ? undefined : (+v | 0);
      else if (f[0] === "w") e.w = +v;
      else if (f[0] === "h") e.h = +v;
      else if (f[0] === "f") e.flags.add(v);
    }
    for (let id = a; id <= b; id++) out.set(id, e);
  }
  return out;
}

const slot = (c) => (c === "base" || c === "detail" || c === "black" ? c : "none");

function convertChildren(children, parent, frames, depth = 0) {
  const out = [];
  for (const c of children ?? []) {
    const f = frames.get(c.texture_name);
    if (!f) continue;
    out.push({
      frame: c.texture_name, sheet: f.sheet,
      dx: +(c.x - parent.w / 2 + (0.5 - (c.anchor_x ?? 0.5)) * f.w * (c.scale_x ?? 1)).toFixed(3),
      dy: +(c.y - parent.h / 2 + (0.5 - (c.anchor_y ?? 0.5)) * f.h * (c.scale_y ?? 1)).toFixed(3),
      z: c.z ?? 0, color: slot(c.color_channel),
      r: c.r ?? 255, g: c.g ?? 255, b: c.b ?? 255,
      flipX: !!c.flip_x, flipY: !!c.flip_y, rot: c.rot ?? 0,
      scaleX: c.scale_x ?? 1, scaleY: c.scale_y ?? 1,
      children: depth < 2 ? convertChildren(c.children, f, frames, depth + 1) : [],
    });
  }
  return out.sort((a, b) => a.z - b.z);
}

if (!fs.existsSync(DATA)) {
  fs.mkdirSync(path.dirname(DATA), { recursive: true });
  const res = await fetch(SRC_URL);
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  fs.writeFileSync(DATA, Buffer.from(await res.arrayBuffer()));
}
const opengd = JSON.parse(fs.readFileSync(DATA, "utf8"));
const frames = frameIndex();
const toolbox = readToolbox();
const setup = readSetup();

// what the main table already has, so nothing here shadows it
const mainSrc = fs.readFileSync(path.join(ROOT, "src", "gd", "objects.ts"), "utf8");
const have = new Set([...mainSrc.matchAll(/^  \[(\d+), \{/gm)].map((m) => +m[1]));
const haveEditorOnly = new Set(/EDITOR_ONLY_IDS[^[]*\[([^\]]*)\]/.exec(mainSrc)[1].split(",").map((s) => +s.trim()));

const full = [];     // 2.1 ids: whole ObjectDef literals
const plain = [];    // 2.2 ids: [id, frame, sheet, type, zLayer, zOrder, primaryCh, colourFrame?]
const editorOnly = [];
const hitboxes = []; // [id, w, h] for the 2.2 ids whose setup states a box
let unresolved = 0;

for (const id of Object.keys(opengd).map(Number).sort((a, b) => a - b)) {
  if (have.has(id) || haveEditorOnly.has(id)) continue;
  if (EDITOR_ONLY_21.includes(id)) { editorOnly.push(id); continue; }
  const o = opengd[id];
  const name = FRAME_FIX[id] && frames.get(FRAME_FIX[id]) ? FRAME_FIX[id] : o.texture_name;
  // an editor icon here too means invisible in play (34, a start position)
  if (name.startsWith("edit_")) { editorOnly.push(id); continue; }
  const f = frames.get(name);
  if (!f) { unresolved++; continue; }
  const kids = convertChildren(o.children, f, frames);
  full.push(`  [${id}, { frame: ${JSON.stringify(name)}, sheet: "${f.sheet}", type: ${o.object_type}`
    + `, kind: "${KIND_BY_TYPE[o.object_type] ?? "deco"}", color: "${slot(o.color_channel)}"`
    + `, primaryCh: ${o.default_primary_channel ?? -1}, secondaryCh: ${o.default_secondary_channel ?? -1}`
    + `, zLayer: ${o.default_z_layer ?? 1}, zOrder: ${o.default_z_order ?? 0}`
    + `${kids.length ? `, children: ${JSON.stringify(kids)}` : ""} }],`);
}

for (const [id, frame] of [...toolbox].sort((a, b) => a[0] - b[0])) {
  if (have.has(id) || haveEditorOnly.has(id) || opengd[id]) continue;
  if (frame.startsWith("edit_")) { editorOnly.push(id); continue; }
  const f = frames.get(frame);
  if (!f) { unresolved++; continue; }
  const s = setup.get(id) ?? { flags: new Set() };
  // An id whose setup stores no type is not decoration by that fact (plain
  // blocks store none either), but the ones left here are the pickup items
  // (hearts, keys, potions, the pixel items) and loose coins, whose classes set
  // their type elsewhere. They are drawn and not collided with; 1911 is the
  // one real block (`plank_01_small`).
  let type = s.type ?? (id === 1911 ? 0 : 7);
  if (UNHANDLED_TYPES.has(type) || DRAW_ONLY_IDS.has(id)) type = 7;
  // 0x514 marks the 2.2 pixel-art class: main channel 1, detail 2 when the
  // art ships a `_color` overlay, which the game draws in front (gen-objects.mjs)
  const pixel = s.flags.has("514");
  const colorName = frame.replace(/_001\.png$/, "_color_001.png");
  const color = pixel && colorName !== frame && frames.get(colorName) ? colorName : "";
  plain.push([id, frame, f.sheet, type, s.layer ?? (type === 7 ? 1 : 5), s.z ?? 0, pixel ? 1 : 1004, color]);
  // the box the setup states: an explicit content size and/or a scale of it
  if (type !== 7 && (s.w || s.sx)) {
    const w = (s.w ?? f.w) * (s.sx ?? 1), h = (s.h ?? s.w ?? f.h) * (s.sy ?? 1);
    hitboxes.push([id, +w.toFixed(3), +h.toFixed(3)]);
  }
}

const out = `// GENERATED by scripts/gen-objects-extra.mjs — do not edit by hand.
// The object ids the 22 main levels never use, added to OBJECT_DEFS so that
// downloaded levels draw and collide: ${full.length} ids of the 2.1 set from OpenGD's
// object.json (GPL-3.0), ${plain.length} 2.2 ids from the game's own ObjectToolbox table
// and setup routine, ${editorOnly.length} more invisible editor-only ids.
import { OBJECT_DEFS, EDITOR_ONLY_IDS, INVISIBLE_GAMEPLAY_BLOCKS, type ObjectDef, type ObjectKind, type SheetName } from "./objects.ts";
import { HITBOXES, HITBOX_RADII } from "./hitboxes.ts";

const KIND: Record<number, ObjectKind> = ${JSON.stringify(KIND_BY_TYPE)};

const FULL: [number, ObjectDef][] = [
${full.join("\n")}
];

/** id, frame, sheet, type, z layer, z order, main channel, colour overlay frame */
const PLAIN: [number, string, SheetName, number, number, number, number, string][] = [
${plain.map((p) => `  ${JSON.stringify(p)},`).join("\n")}
];

for (const [id, def] of FULL) if (!OBJECT_DEFS.has(id)) OBJECT_DEFS.set(id, def);
for (const [id, frame, sheet, type, zLayer, zOrder, primaryCh, color] of PLAIN) {
  if (OBJECT_DEFS.has(id)) continue;
  OBJECT_DEFS.set(id, {
    frame, sheet, type, kind: KIND[type] ?? "deco", color: "base",
    primaryCh, secondaryCh: color ? 2 : -1, zLayer, zOrder,
    children: color ? [{
      frame: color, sheet, dx: 0, dy: 0, z: 100, color: "detail", r: 255, g: 255, b: 255,
      flipX: false, flipY: false, rot: 0, scaleX: 1, scaleY: 1, children: [],
    }] : undefined,
  });
}
for (const id of [${editorOnly.join(", ")}]) (EDITOR_ONLY_IDS as Set<number>).add(id);
/** boxes the game's setup states for the 2.2 gameplay ids (content size x its scale) */
for (const [id, w, h] of ${JSON.stringify(hitboxes)} as [number, number, number][]) {
  if (!HITBOXES.has(id)) HITBOXES.set(id, { w, h });
}
/**
 * 3610 / 3611, 2.2's damage zones: hazards with no art in play. `customSetup`
 * makes both type 2; 3610 keeps its 30x30 content box, 3611 gets radius 15.
 */
for (const [id, frame] of [[3610, "edit_eDamageSquare_001.png"], [3611, "edit_eDamageCircle_001.png"]] as [number, string][]) {
  OBJECT_DEFS.set(id, {
    frame, sheet: "game", type: 2, kind: "hazard", color: "none", primaryCh: -1, secondaryCh: -1, zLayer: 5, zOrder: 10,
  });
  (INVISIBLE_GAMEPLAY_BLOCKS as Set<number>).add(id);
  HITBOXES.set(id, { w: 30, h: 30 });
}
HITBOX_RADII.set(3611, 15);
`;
fs.writeFileSync(OUT, out);
console.log(`wrote ${path.relative(ROOT, OUT)}: ${full.length} from OpenGD, ${plain.length} from the toolbox, `
  + `${editorOnly.length} editor-only, ${hitboxes.length} boxes, ${unresolved} with frames in no loaded sheet`);
