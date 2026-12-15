// Mean colour of a screenshot on a 4 x 3 grid (r/g/b, 0..255), to set beside
// the same grid read from a video frame of the real game.
//
//   node scripts/grid-of.mjs <png> [<png> ...]
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const b = await chromium.launch(); const page = await b.newPage();
for (const f of process.argv.slice(2)) {
  const url = "data:image/png;base64," + readFileSync(f).toString("base64");
  const out = await page.evaluate(async (url) => {
    const im = new Image(); im.src = url; await im.decode();
    const c = document.createElement("canvas"); c.width = 160; c.height = 90;
    const x = c.getContext("2d"); x.drawImage(im, 0, 0, 160, 90);
    const d = x.getImageData(0, 0, 160, 90).data; const rows = [];
    for (let gy = 0; gy < 3; gy++) {
      const row = [];
      for (let gx = 0; gx < 4; gx++) {
        let r = 0, g = 0, bl = 0, n = 0;
        for (let y = gy * 26 + 8; y < gy * 26 + 34 && y < 86; y++) for (let xx = gx * 40; xx < gx * 40 + 40; xx++) { const k = (y * 160 + xx) * 4; r += d[k]; g += d[k + 1]; bl += d[k + 2]; n++; }
        row.push([r / n | 0, g / n | 0, bl / n | 0].join("/"));
      }
      rows.push(row.join("  "));
    }
    return rows.join("\n");
  }, url);
  console.log(f.split("/").pop() + "\n" + out + "\n");
}
await b.close(); process.exit(0);
