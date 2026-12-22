// Step the port on a real run's inputs and compare the player's node rotation
// with the recording's `p1.r` (degrees, the game's `getRotation()`), frame by
// frame, per gamemode.
//
//   node scripts/rotation-compare.mjs            # every macro, per-mode table
//   node scripts/rotation-compare.mjs 14 --list=20   # first 20 misses of a level
//   node scripts/rotation-compare.mjs 14 --csv=out.csv
//   node scripts/rotation-compare.mjs --runs         # the first frame of every run of misses, per level
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadWorld } from "./headless.mjs";
import { createSim, simPress, simStep, STEP } from "../src/game/sim.ts";
import { SPEEDS } from "../src/gd/physics.ts";

const MACROS = new URL("../../macros-main/", import.meta.url).pathname;
const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const a = args.find((s) => s.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : dflt;
};
const only = args.find((a) => !a.startsWith("--"));
const TOL = parseFloat(flag("tol", "0.5"));
const LIST = parseInt(flag("list", "0"), 10);
const csvOut = flag("csv", null);
const RUNS = args.includes("--runs");

/** the two angles' distance on the circle, degrees */
export const angleGap = (a, b) => {
  const d = (((a - b) % 360) + 540) % 360 - 180;
  return Math.abs(d);
};

export async function compareRotation(levelId, macro, { csv = null, list = 0, runs = false } = {}) {
  const { level, world } = await loadWorld(levelId);
  const fixes = macro.frameFixes;
  const lastFrame = fixes[fixes.length - 1].frame;
  const byFrame = new Map(fixes.map((f) => [f.frame, f.p1]));
  const held = new Uint8Array(lastFrame + 2), press = new Uint8Array(lastFrame + 2);
  const ins = macro.inputs.filter((i) => i.btn === 1 && !i["2p"]).sort((a, b) => a.frame - b.frame);
  for (let f = 1, cur = 0, i = 0; f <= lastFrame; f++) {
    while (i < ins.length && ins[i].frame + 1 <= f) {
      if (ins[i].down) { if (!cur) press[f] = 1; cur = 1; } else cur = 0;
      i++;
    }
    held[f] = cur;
  }
  const s = createSim(0, SPEEDS[1], level);
  /** mode -> { n, ok, max } */
  const modes = {};
  const rows = csv ? ["frame,mode,x,y,vy,onGround,flags,rot,r,gap"] : null;
  let listed = 0, run = null;
  const endRun = () => { if (run) console.log(`${run.line} (${run.n} frames)`); run = null; };
  if (press[1]) simPress(s, world);
  for (let f = 1; f <= lastFrame; f++) {
    simStep(s, world, STEP, !!held[f]);
    if (f < lastFrame && press[f + 1]) simPress(s, world);
    if (s.dead || s.ended) break;
    const g = byFrame.get(f);
    if (!g) continue;
    const p = s.player;
    // off the recording's path the rotation says nothing
    if (Math.abs(p.y + 90 - g.y) > 1 || Math.abs(p.x - g.x) > 8) { endRun(); continue; }
    const gap = angleGap(p.rotation, g.r ?? 0);
    const key = p.dash ? "dash" : p.mode;
    const m = (modes[key] ??= { n: 0, ok: 0, max: 0, sum: 0 });
    m.n++; m.sum += gap;
    const line = () => `  f${f} ${key} x=${p.x.toFixed(1)} y=${(p.y + 90).toFixed(1)} vy=${p.yVel.toFixed(1)} ground=${p.onGround ? 1 : 0}${p.gravityFlipped ? " F" : ""}${p.mini ? " mini" : ""} port=${p.rotation.toFixed(3)} real=${(g.r ?? 0).toFixed(3)}`;
    if (gap <= TOL) { m.ok++; endRun(); } else {
      if (runs) { if (run) run.n++; else run = { line: line(), n: 1 }; }
      if (listed < list) { listed++; console.log(line()); }
    }
    if (gap > m.max) m.max = gap;
    if (rows) rows.push(`${f},${key},${p.x.toFixed(3)},${(p.y + 90).toFixed(3)},${p.yVel.toFixed(3)},${p.onGround ? 1 : 0},${p.gravityFlipped ? "F" : ""}${p.mini ? "m" : ""}${p.reversed ? "R" : ""}${p.sideways ? "S" : ""},${p.rotation.toFixed(4)},${(g.r ?? 0).toFixed(4)},${gap.toFixed(4)}`);
  }
  endRun();
  if (rows) writeFileSync(csv, rows.join("\n"));
  return modes;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const total = {};
  for (const f of readdirSync(MACROS).filter((n) => n.endsWith(".json")).sort()) {
    const macro = JSON.parse(readFileSync(join(MACROS, f), "utf8"));
    if (only && String(macro.level.id) !== only) continue;
    const modes = await compareRotation(macro.level.id, macro, { csv: only ? csvOut : null, list: only ? LIST : 0, runs: RUNS });
    console.log(`L${String(macro.level.id).padStart(2)} ${macro.level.name.padEnd(24)} ` + Object.entries(modes)
      .map(([k, m]) => `${k} ${(100 * m.ok / m.n).toFixed(1)}%`).join("  "));
    for (const [k, m] of Object.entries(modes)) {
      const t = (total[k] ??= { n: 0, ok: 0, max: 0, sum: 0 });
      t.n += m.n; t.ok += m.ok; t.sum += m.sum; t.max = Math.max(t.max, m.max);
    }
  }
  console.log(`\nwithin ${TOL} degrees of the recording's r:`);
  for (const [k, t] of Object.entries(total)) {
    console.log(`  ${k.padEnd(7)} ${String(t.ok).padStart(7)}/${String(t.n).padEnd(7)} ${(100 * t.ok / t.n).toFixed(2)}%  mean gap ${(t.sum / t.n).toFixed(3)}  max ${t.max.toFixed(1)}`);
  }
}
