// Generates `src/gd/beasts.ts` — how the animated monsters (GJBeast01–05)
// are put together from their parts.
//
// Source is the game's own data, from the local Steam install:
//   steam-gd/Resources/objectDefinitions.plist   each monster's default animation
//   steam-gd/Resources/GJBeast0N_AnimDesc.plist  per-frame part transforms
//
// An `AnimatedGameObject` with `usePA` draws its frames as several part
// sprites (`usedTextures`), placed per frame by the AnimDesc. The object table
// (OpenGD) gives each monster only one part — GJBeast01 drew as a lone black
// crest where the game shows the whole head and jaw (Geometrical Dominator
// 50%, 2.2 playthrough YouTube g3_XUbK-PP0).
//
// Usage: node scripts/gen-beasts.mjs
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePlist } from "../src/engine/plist.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const res = join(root, "..", "steam-gd", "Resources");
const read = (name) => parsePlist(readFileSync(join(res, name), "utf8").trimStart());

/** object id -> the monster it is (the id table's main frames) */
const IDS = { 918: "GJBeast01", 1327: "GJBeast02", 1328: "GJBeast03", 1584: "GJBeast04", 2012: "GJBeast05", 919: "BlackSludge" };
/** the sheet each one's frames are in (everything but the black sludge is in FireSheet_01) */
const SHEET = { BlackSludge: "game" };

const pair = (s) => {
  const m = /^\{\s*([-\d.eE]+)\s*,\s*([-\d.eE]+)\s*\}$/.exec(String(s));
  if (!m) throw new Error(`not a pair: ${s}`);
  return [Number(m[1]), Number(m[2])];
};
const round = (n) => Math.round(n * 1e4) / 1e4;

const sheets = {
  fire: readFileSync(join(root, "public", "assets", "FireSheet_01-hd.plist"), "utf8"),
  game: readFileSync(join(root, "public", "assets", "GJ_GameSheet-hd.plist"), "utf8"),
};
const hasFrame = (f, sh = "fire") => sheets[sh].includes(`<key>${f}</key>`);

const defs = read("objectDefinitions.plist");

/**
 * What `AnimatedGameObject::setupChildSprites` (win 0x4a2fd0) hangs on the
 * parts — by part tag (`texture_<i>` in the AnimDesc): the glows (each a
 * follower of its part; `swaps` = the part's delegate swaps the glow's frame
 * with the part's own texture, `displayFrameChanged` win 0x4a50b0; 918 does
 * not pass the part's scale on), the part(s) in the detail colour
 * (`setChildColor` win 0x4a5830: the colour sprite [0x380], and 2012's eye
 * [0x5d8]) and 918's extra `_03` colour child, centred on part 1 above it.
 */
const SETUP = {
  918: { glows: [{ tag: 1, frame: "GJBeast01_01_glow_001.png" }, { tag: 0, frame: "GJBeast01_02_glow_001.png" }],
    followScale: false, detail: [], extra: { tag: 1, frame: "GJBeast01_03_001.png" } },
  1327: { glows: [{ tag: 1, frame: "GJBeast02_01_glow_001.png" }], detail: [0] },
  1328: { glows: [{ tag: 1, frame: "GJBeast03_01_glow_001.png" }], detail: [0] },
  1584: { glows: [{ tag: 1, frame: "GJBeast04_04_glow_001.png", swaps: true }, { tag: 2, frame: "GJBeast04_02_glow_001.png" },
    { tag: 3, frame: "GJBeast04_01_glow_001.png" }], detail: [0] },
  2012: { glows: [{ tag: 0, frame: "GJBeast05_02_glow_001.png", swaps: true }], detail: [1, 2] },
  919: { glows: [], detail: [] },
};

const out = {};
for (const [id, name] of Object.entries(IDS)) {
  const def = defs[name];
  const descFile = `${name}_AnimDesc.plist`;
  if (!def || !existsSync(join(res, descFile))) throw new Error(`no data for ${name}`);
  const desc = read(descFile);
  const tags = Object.keys(desc.usedTextures).length;
  const sh = SHEET[name] ?? "fire";
  const clips = {};
  for (const [anim, meta] of Object.entries(def.animations)) {
    const frames = [];
    for (let k = 1; k <= Number(meta.frames); k++) {
      const f = desc.animationContainer[`${name}_${anim}_${String(k).padStart(3, "0")}.png`];
      if (!f) throw new Error(`${name} ${anim} frame ${k} missing`);
      // a part a frame leaves out is hidden for that frame
      const parts = new Array(tags).fill(null);
      for (const s of Object.values(f)) {
        const [x, y] = pair(s.position);
        const [sx, sy] = pair(s.scale);
        const [flx, fly] = pair(s.flipped);
        if (!hasFrame(s.texture, sh)) throw new Error(`${s.texture} not in the sheet`);
        parts[Number(s.tag)] = {
          frame: s.texture, x: round(x), y: round(y), sx: round(sx), sy: round(sy),
          rot: round(Number(s.rotation)), flipX: flx !== 0, flipY: fly !== 0, z: Number(s.zValue),
        };
      }
      frames.push(parts);
    }
    clips[anim] = { delay: Number(meta.delay), looped: meta.looped === "1", frames };
  }
  const setup = SETUP[id];
  for (const g of setup.glows) if (!hasFrame(g.frame, sh)) throw new Error(`${g.frame} not in the sheet`);
  out[id] = {
    name, anim: def.defaultAnimation, tags, ...(sh !== "fire" ? { sheet: sh } : {}),
    glows: setup.glows.map((g) => ({ tag: g.tag, frame: g.frame, swaps: !!g.swaps })),
    followScale: setup.followScale !== false, detail: setup.detail, extra: setup.extra ?? null, clips,
  };
}

const body = `// GENERATED by scripts/gen-beasts.mjs from the game's objectDefinitions.plist
// and GJBeast0N_AnimDesc.plist — do not edit by hand.

export interface BeastPart {
  frame: string;
  /** world units from the object's centre */
  x: number; y: number;
  sx: number; sy: number;
  /** degrees, clockwise */
  rot: number;
  flipX: boolean; flipY: boolean;
  z: number;
}

export interface BeastClip {
  delay: number;
  looped: boolean;
  /** per frame, the parts by tag (\`null\`: hidden that frame) */
  frames: (BeastPart | null)[][];
}

export interface BeastAnim {
  name: string;
  /** the default animation (\`defaultAnimation\`) */
  anim: string;
  /** how many parts (\`usedTextures\`) */
  tags: number;
  /** the sheet the frames are in, when it is not FireSheet_01 */
  sheet?: "game";
  /** glows, each riding a part; \`swaps\`: its frame follows the part's texture */
  glows: { tag: number; frame: string; swaps: boolean }[];
  /** whether the glows take their part's scale (\`m_propagateScaleChanges\`) */
  followScale: boolean;
  /** the parts drawn in the detail colour */
  detail: number[];
  /** a detail-colour sprite centred on a part, above it */
  extra: { tag: number; frame: string } | null;
  clips: Record<string, BeastClip>;
}

export const BEASTS: ReadonlyMap<number, BeastAnim> = new Map(Object.entries(${JSON.stringify(out)}).map(([k, v]) => [Number(k), v as unknown as BeastAnim]));
`;
writeFileSync(join(root, "src", "gd", "beasts.ts"), body);
console.log(Object.entries(out).map(([id, v]) => `${id} ${v.name} ${v.tags} parts, ${Object.keys(v.clips).join(" ")}`).join("\n"));
