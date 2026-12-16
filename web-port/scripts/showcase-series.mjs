// A whole online level in the port against a saved colour series of a video
// of the real game: the rendering yardstick for dense levels.
//
//   node scripts/showcase-series.mjs <online id> <level length> [step=150] [dir]
//   (GRIEF: node scripts/showcase-series.mjs 149992717 56065)
//
// The reference is scripts/showcase/<online id>.json: the mean colour of a
// 4 x 3 grid of the video, one entry every 0.1 s (how it was read is in the
// file's note). This walks the level once with online-at.mjs, capturing every
// `step` units into `dir` (kept, so a run can be looked at afterwards; give
// the same dir again to reuse its captures), reads the same grid from each
// capture and pairs it with the nearest video entry within a window around
// the capture's trigger clock. It prints, per capture: x, clock, the offset of
// the matched video time, the mean difference per cell channel, and both mean
// colours; then a tally.
//
// What the numbers cannot show, so a high figure is a place to look and not a
// verdict:
//  - the walk is not a run: it has no trail and no wave, which the video's
//    left and middle cells carry; past a teleport portal it is somewhere the
//    real run never is (GRIEF from 87.6 %);
//  - the walk's clock drifts from the run's by up to a few tenths of a second,
//    and these levels flash faster than that, hence the window;
//  - the port draws its progress bar where the video has a small number, so
//    the top row's green is left out of the difference.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [id, lengthArg, stepArg = "150", dirArg] = process.argv.slice(2);
const step = Number(stepArg);
const ref = JSON.parse(readFileSync(new URL(`./showcase/${id}.json`, import.meta.url), "utf8"));
const video = ref.frames;
const dir = dirArg ?? mkdtempSync(join(tmpdir(), "showcase-"));
mkdirSync(dir, { recursive: true });
const log = join(dir, "walk.log");

if (!existsSync(log)) {
  const length = Number(lengthArg);
  if (!length) { console.error("give the level's length in units (online-at.mjs prints it)"); process.exit(1); }
  const xs = [];
  for (let x = step; x < length; x += step) xs.push(x);
  const out = execFileSync("node", [new URL("./online-at.mjs", import.meta.url).pathname, id, xs.join(","), join(dir, "f.png")],
    { encoding: "utf8", maxBuffer: 1 << 28 });
  writeFileSync(log, out);
}

const lines = readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
const b = await chromium.launch(); const page = await b.newPage();
const port = [];
for (const l of lines) {
  const x = Math.round(l.x / step) * step;
  const f = join(dir, `f-${x}.png`);
  if (!existsSync(f)) continue;
  const url = "data:image/png;base64," + readFileSync(f).toString("base64");
  const cells = await page.evaluate(async (url) => {
    const im = new Image(); im.src = url; await im.decode();
    const c = document.createElement("canvas"); c.width = 320; c.height = 180;
    const g = c.getContext("2d"); g.drawImage(im, 0, 0, 320, 180);
    const d = g.getImageData(0, 0, 320, 180).data; const cells = [];
    for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 4; gx++) {
      let r = 0, gr = 0, bl = 0, n = 0;
      for (let y = gy * 60; y < gy * 60 + 60; y++) for (let xx = gx * 80; xx < gx * 80 + 80; xx++) {
        const k = (y * 320 + xx) * 4; r += d[k]; gr += d[k + 1]; bl += d[k + 2]; n++;
      }
      cells.push(Math.round(r / n), Math.round(gr / n), Math.round(bl / n));
    }
    return cells;
  }, url);
  port.push({ x, t: l.time, cells });
}
await b.close();

/** mean absolute difference per cell channel, the top row's green left out */
function gridDistance(a, c) {
  let s = 0, n = 0;
  for (let i = 0; i < 36; i++) { if (i < 12 && i % 3 === 1) continue; s += Math.abs(a[i] - c[i]); n++; }
  return s / n;
}
const mean = (a) => { let r = 0, g = 0, bl = 0; for (let i = 0; i < 36; i += 3) { r += a[i]; g += a[i + 1]; bl += a[i + 2]; } return [r / 12 | 0, g / 12 | 0, bl / 12 | 0].join("/"); };

const tally = [0, 0, 0, 0];
for (const p of port) {
  let best = Infinity, bt = 0, bv = null;
  for (const v of video) {
    if (v[0] < p.t - 0.7 || v[0] > p.t + 0.25) continue;
    const d = gridDistance(p.cells, v.slice(1));
    if (d < best) { best = d; bt = v[0]; bv = v.slice(1); }
  }
  if (!bv) continue;
  tally[best < 5 ? 0 : best < 10 ? 1 : best < 15 ? 2 : 3]++;
  console.log(`${p.x}\t${p.t.toFixed(2)}\t${(bt - p.t).toFixed(2)}\t${best.toFixed(1)}\tport ${mean(p.cells)}\tvideo ${mean(bv)}`);
}
console.log(`\n${port.length} captures in ${dir}: ${tally[0]} under 5, ${tally[1]} under 10, ${tally[2]} under 15, ${tally[3]} above`);
process.exit(0);
