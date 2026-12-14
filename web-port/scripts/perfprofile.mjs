// CPU profile of real gameplay under a throttled CPU, to stand in for a slow
// laptop: loads a level with noclip, lets the normal loop run from `x`, and
// prints frame times, heap size and the functions with the most self time.
//
//   node scripts/perfprofile.mjs <level|custom:<onlineId>> <x,...> [seconds] [throttle]
import { chromium } from "playwright";

const [lvl, xsArg, secsArg, thrArg] = process.argv.slice(2);
const secs = parseFloat(secsArg ?? "6"), throttle = parseFloat(thrArg ?? "4");
const port = process.env.GD_PORT ?? "3222";
const browser = await chromium.launch({ headless: process.env.HEADED !== "1", args: ["--use-angle=metal", "--enable-precise-memory-info"] });
for (const x of xsArg.split(",")) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  let q = `level=${lvl}`;
  if (lvl.startsWith("custom:")) {
    await page.goto(`http://localhost:${port}/?levels=1`, { waitUntil: "networkidle" });
    await page.evaluate(async (id) => {
      const on = await import("/src/gd/online.ts"), g = await import("/src/gd/gmd.ts");
      g.storeCustomLevel({ ...(await on.downloadLevel(id)), name: "probe" });
    }, parseInt(lvl.slice(7)));
    q = "custom=1";
  }
  const t0 = Date.now();
  await page.goto(`http://localhost:${port}/?${q}&x=${x}&noclip=1`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__play !== undefined, null, { timeout: 120000 });
  const loadMs = Date.now() - t0;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  await page.waitForTimeout(1500);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
  await cdp.send("Profiler.start");
  const r = await page.evaluate(async (secs) => {
    const deltas = []; let last = performance.now(); const end = last + secs * 1000; const x0 = window.__play.info.x;
    while (performance.now() < end) { await new Promise((res) => requestAnimationFrame(res)); const now = performance.now(); deltas.push(now - last); last = now; }
    deltas.sort((a, b) => a - b);
    const qq = (f) => deltas[Math.min(deltas.length - 1, Math.floor(f * deltas.length))];
    return { frames: deltas.length, p50: qq(0.5), p95: qq(0.95), max: deltas[deltas.length - 1], heap: performance.memory?.usedJSHeapSize ?? 0,
      x0, x1: window.__play.info.x, sprites: window.__play.scene?.sprites?.length ?? window.__play.scene?.level?.objects?.length ?? 0 };
  }, secs);
  const { profile } = await cdp.send("Profiler.stop");
  const self = new Map(); const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  let total = 0;
  profile.samples.forEach((id, i) => { const n = byId.get(id); const f = n.callFrame; const k = `${f.functionName || "(anon)"} ${f.url.split("/").slice(-2).join("/").split("?")[0]}:${f.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + dt[i]); total += dt[i]; });
  console.log(`\n${lvl} x=${x}→${r.x1.toFixed(0)} (throttle ${throttle}x, load ${loadMs} ms): ${(r.frames / secs).toFixed(0)} fps, p50 ${r.p50.toFixed(1)} ms, p95 ${r.p95.toFixed(1)} ms, max ${r.max.toFixed(1)} ms, heap ${(r.heap / 1048576).toFixed(0)} MB, objects ${r.sprites}`);
  for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(`  ${(v / total * 100).toFixed(1).padStart(5)}%  ${k}`);
  if (process.env.LINES) {
    // the busiest source lines, read back from what the dev server served
    const ticks = new Map();
    for (const n of profile.nodes) for (const t of n.positionTicks ?? []) {
      const k = `${n.callFrame.url}#${t.line}`; ticks.set(k, (ticks.get(k) ?? 0) + t.ticks);
    }
    const all = [...ticks.values()].reduce((a, b) => a + b, 0);
    const src = new Map();
    for (const [k, v] of [...ticks.entries()].sort((a, b) => b[1] - a[1]).slice(0, parseInt(process.env.LINES) || 30)) {
      const [url, line] = k.split("#");
      if (!src.has(url)) src.set(url, url.startsWith("http") ? (await (await fetch(url)).text()).split("\n") : []);
      console.log(`  ${(v / all * 100).toFixed(1).padStart(5)}%  ${url.split("/").pop().split("?")[0]}:${line}  ${(src.get(url)[line - 1] ?? "").trim().slice(0, 110)}`);
    }
  }
  await page.close();
}
await browser.close();
