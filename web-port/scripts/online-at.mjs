// Capture the port at an x of an online level, with its trigger history.
//
//   node scripts/online-at.mjs <online id> <x> <out.png> [y]
//
// `?x=` skips the triggers before it, so colours and moved groups are wrong
// there. There is no recorded run of an online level to follow, so this walks
// a straight path from the start (noclip, `__play.followTrace`) that passes
// through the centre of every portal, which keeps the gamemode and its ground
// band the level's own; x = percent x `__play.info.levelLength`. It also writes
// every sprite drawn (`<out>.json`, as `port-at.mjs --draws`). The player's
// height between portals is not a real run's, so in free-camera sections the
// view can sit higher or lower than a video of the level. FLAT=1 keeps y fixed.
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
const [id, x, out, y = "15"] = process.argv.slice(2);
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
page.on("pageerror", (e) => console.error("pageerror", String(e)));
await page.goto(`http://localhost:${process.env.GD_PORT ?? 3222}/?levels=1`);
await page.evaluate(async (id) => {
  const on = await import("/src/gd/online.ts"); const g = await import("/src/gd/gmd.ts");
  g.storeCustomLevel({ ...(await on.downloadLevel(id)), name: "L" + id });
}, Number(id));
await page.goto(`http://localhost:${process.env.GD_PORT ?? 3222}/?custom=1&noclip=1&manual=1`);
await page.waitForFunction(() => window.__play);
// the path runs through every portal's centre, so modes and their ground bands are the level's
const portals = await page.evaluate(async () => {
  const O = await import("/src/gd/objects.ts");
  const lev = window.__play.scene.level;
  return lev.objects.filter((o) => { const k = O.OBJECT_DEFS.get(o.id)?.kind; return k === "portal"; })
    .map((o) => [o.x, o.y]).sort((a, b) => a[0] - b[0]);
});
const yAt = (px) => {
  if (!portals.length || process.env.FLAT) return Number(y);
  let i = portals.findIndex((p) => p[0] > px);
  if (i === 0) return portals[0][1];
  if (i < 0) return portals[portals.length - 1][1];
  const [x0, y0] = portals[i - 1], [x1, y1] = portals[i];
  return x1 === x0 ? y1 : y0 + (y1 - y0) * (px - x0) / (x1 - x0);
};
const target = Number(x), dx = 311.58 / 240, CH = 2400;
for (let x0 = 0; x0 < target; x0 += dx * CH) {
  const f = [];
  for (let i = 0; i < CH && x0 + i * dx < target; i++) f.push(x0 + i * dx, yAt(x0 + i * dx), 0);
  const tail = x0 + dx * CH >= target;
  await page.evaluate(async ([f, tail]) => { window.__play.followTrace(f); if (tail) await new Promise((r) => requestAnimationFrame(r)); }, [f, tail]);
}
for (let i = 0; i < 5; i++) await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
const draws = await page.evaluate(async () => { const s = window.__play.scene; s.captureDraws = []; await new Promise((r) => requestAnimationFrame(r)); const d = s.captureDraws; s.captureDraws = undefined; return d; });
writeFileSync(out.replace(/png$/, "json"), JSON.stringify(draws));
await page.screenshot({ path: out });
console.log(JSON.stringify(await page.evaluate(() => ({ x: __play.info.x, y: __play.info.y, view: __play.info.view, dead: __play.info.dead }))));
await b.close();
