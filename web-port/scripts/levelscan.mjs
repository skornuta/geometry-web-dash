// Runs every level end to end with noclip under a throttled CPU and reports
// page errors, console errors and the slowest stretch of each level (the
// scene loop's own time per frame, `info.loopMs`).
//
//   node scripts/levelscan.mjs [levels=1-22] [throttle=4]
import { chromium } from "playwright";

const [lvArg, thrArg] = process.argv.slice(2);
const levels = [];
for (const part of (lvArg ?? "1-22").split(",")) { const [a, b] = part.split("-").map(Number); for (let l = a; l <= (b ?? a); l++) levels.push(l); }
const throttle = parseFloat(thrArg ?? "4");
const port = process.env.GD_PORT ?? "3222";
const browser = await chromium.launch({ args: ["--use-angle=metal"] });
for (const lvl of levels) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${String(e.message).slice(0, 160)}`));
  page.on("console", (m) => { if (m.type() === "error" && !/WebSocket|favicon/.test(m.text())) errors.push(`console: ${m.text().slice(0, 160)}`); });
  page.on("requestfailed", (r) => { if (!/gdproxy|ws:/.test(r.url())) errors.push(`request failed: ${r.url().split("/").slice(-2).join("/")}`); });
  page.on("response", (r) => { if (r.status() >= 400) errors.push(`${r.status()}: ${r.url().split("/").slice(-2).join("/")}`); });
  try {
    await page.goto(`http://localhost:${port}/?level=${lvl}&noclip=1`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => window.__play !== undefined, null, { timeout: 120000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    const r = await page.evaluate(async () => {
      const P = window.__play; const spots = []; let lastX = -1, still = 0; const t0 = performance.now();
      while (performance.now() - t0 < 240000) {
        await new Promise((res) => setTimeout(res, 500));
        const i = P.info; spots.push({ x: Math.round(i.x), pct: i.percent, ms: i.loopMs?.p95 ?? i.loopMs });
        if (i.percent >= 100 || P.state.ended) break;
        if (Math.abs(i.x - lastX) < 1) { if (++still > 6) { spots.push({ stuck: true, x: Math.round(i.x) }); break; } } else still = 0;
        lastX = i.x;
      }
      return { spots, end: P.info.percent, heap: performance.memory?.usedJSHeapSize ?? 0 };
    });
    const timed = r.spots.filter((s) => typeof s.ms === "number").sort((a, b) => b.ms - a.ms);
    const med = timed.length ? timed[Math.floor(timed.length / 2)].ms : 0;
    console.log(`L${String(lvl).padStart(2)}  reached ${Number(r.end).toFixed(0)}%  loop p95: median ${med.toFixed(1)} ms, worst ${timed.slice(0, 3).map((s) => `${s.ms.toFixed(1)} ms @x${s.x}`).join(", ")}  heap ${(r.heap / 1048576).toFixed(0)} MB${r.spots.some((s) => s.stuck) ? "  STUCK" : ""}`);
  } catch (e) { errors.push(`scan: ${String(e.message).split("\n")[0].slice(0, 160)}`); }
  for (const e of [...new Set(errors)].slice(0, 8)) console.log(`      ! ${e}`);
  await page.close();
}
await browser.close();
