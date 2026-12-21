// The outside verifier: for a relay that does not replay runs inside the
// request (VERIFY_INLINE = "0", the free plan's CPU limit), this fetches the
// runs that are waiting, replays each in the game's simulation, and reports
// what it really reached. Run it by hand or on a schedule:
//
//   RELAY=https://<your-relay> ADMIN_KEY=<key> node scripts/verify-pending.mjs [--watch 60]
//
// RELAY and ADMIN_KEY may also sit in web-port/.relay.env (not committed), one NAME=value a line.
//
// A run whose level can no longer be fetched is left waiting; a run that
// cannot be replayed at all is thrown away.
import { readFile } from "node:fs/promises";
import { makeGlue } from "../proxy/glue.ts";
import { fetchLevelText } from "../proxy/relay.js";
import { frameSize } from "./headless.mjs";

try {
  for (const line of (await readFile(new URL("../.relay.env", import.meta.url), "utf8")).split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
} catch { /* no file: the environment has them */ }
const relay = (process.env.RELAY ?? "").replace(/\/+$/, ""), key = process.env.ADMIN_KEY ?? "";
if (!relay || !key) { console.error("set RELAY and ADMIN_KEY"); process.exit(1); }
const admin = { "X-Admin-Key": key, "Content-Type": "application/json" };
const glue = makeGlue({
  siteUrl: process.env.SITE_URL ?? "https://geometryweb.me", fetchLevelText, frameSize,
  readMainLevel: (id) => readFile(new URL(`../public/assets/levels/${id}.txt`, import.meta.url), "utf8"),
});

/** settle everything that is waiting; returns how many runs were settled */
async function pass() {
  let settled = 0;
  for (;;) {
    const res = await fetch(`${relay}/admin/pending`, { headers: admin });
    if (!res.ok) throw new Error(`the relay answered ${res.status}`);
    const { runs } = await res.json();
    if (!runs.length) break;
    let progress = 0;
    for (const r of runs) {
      let percent = null, found = null, coins = 0;
      try {
        const meta = await glue.levelMeta(r.run.kind, r.run.id);
        if (!meta) { console.log(`${r.level}: level not available, left waiting`); continue; }
        found = { stars: meta.stars, rank: meta.rank, name: meta.name };
        const result = await glue.verify(meta, r.run.events, r.run.steps, undefined, r.run.seed);
        percent = result.percent;
        coins = result.coins;
      } catch (e) {
        console.log(`${r.level}: could not be replayed (${e.message}), thrown away`);
      }
      await fetch(`${relay}/admin/verdict`, { method: "POST", headers: admin, body: JSON.stringify({ user: r.user, level: r.level, percent, meta: found, coins }) });
      console.log(`${r.level} user ${r.user}: claimed ${r.claimed}%, reached ${percent ?? "nothing"}${percent === null ? "" : "%"}`);
      settled++; progress++;
    }
    if (!progress) break; // only runs whose levels cannot be fetched are left
  }
  return settled;
}

// `--watch [seconds]`: keep checking (every 60 s unless told otherwise) until stopped
const w = process.argv.indexOf("--watch");
if (w < 0) {
  const n = await pass();
  console.log(`${n} run${n === 1 ? "" : "s"} settled`);
} else {
  const every = Math.max(10, Number(process.argv[w + 1]) || 60);
  console.log(`checking every ${every} s; Ctrl+C to stop`);
  for (;;) {
    try { const n = await pass(); if (n) console.log(`${n} settled`); }
    catch (e) { console.error(e.message); }
    await new Promise((r) => setTimeout(r, every * 1000));
  }
}
