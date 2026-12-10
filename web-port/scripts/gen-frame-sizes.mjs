// Writes proxy/frame-sizes.json: every object's untrimmed sprite size in world
// units, which is all the collision world needs from the atlases. The Worker
// cannot read the atlases, so it carries this table. Derived from the game's
// files: not committed, regenerate with `npm run gen:frame-sizes`.
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { OBJECT_DEFS } from "../src/gd/objects.ts";
import { frameSize } from "./headless.mjs";

const out = {};
for (const id of OBJECT_DEFS.keys()) {
  const s = frameSize(id);
  if (s) out[id] = [s.w, s.h];
}
const file = join(dirname(fileURLToPath(import.meta.url)), "..", "proxy", "frame-sizes.json");
writeFileSync(file, JSON.stringify(out));
console.log(`${Object.keys(out).length} sizes -> ${file}`);
