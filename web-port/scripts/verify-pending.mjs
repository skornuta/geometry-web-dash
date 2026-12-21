// The outside verifier: for a relay that does not replay runs inside the
// request (VERIFY_INLINE = "0", the free plan's CPU limit), this fetches the
// runs that are waiting, replays each in the game's simulation, and reports
// what it really reached. Run it by hand or on a schedule:
//
//   RELAY=https://<your-relay> ADMIN_KEY=<key> node scripts/verify-pending.mjs [--watch 60]
//
// RELAY and ADMIN_KEY may also sit in web-port/.relay.env (not committed), one NAME=value a line.
//
// Where the level server refuses this machine, levels come through the relay.
// A run whose level cannot be fetched is left waiting, and so is a completion
// on a level this check cannot replay (camera-locked moves, or random triggers
// in a run sent without its seed); a run that cannot be replayed at all is
// thrown away.
import { readFile } from "node:fs/promises";
import { makeGlue } from "../proxy/glue.ts";
import { fetchLevelText } from "../proxy/relay.js";
import { frameSize } from "./headless.mjs";
import { decodeLevelString } from "../src/gd/level.ts";
import { P, propBool } from "../src/gd/props.ts";

try {
  for (const line of (await readFile(new URL("../.relay.env", import.meta.url), "utf8")).split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
} catch { /* no file: the environment has them */ }
const relay = (process.env.RELAY ?? "").replace(/\/+$/, ""), key = process.env.ADMIN_KEY ?? "";
if (!relay || !key) { console.error("set RELAY and ADMIN_KEY"); process.exit(1); }
const admin = { "X-Admin-Key": key, "Content-Type": "application/json" };
let direct = true;
async function levelText(id) {
  if (direct) try { return await fetchLevelText(id); } catch { direct = false; }
  const res = await fetch(`${relay}/level?id=${id}`);
  if (!res.ok) throw new Error(`the relay answered ${res.status}`);
  return res.text();
}
const glue = makeGlue({
  siteUrl: process.env.SITE_URL ?? "https://geometryweb.me", fetchLevelText: levelText, frameSize,
  readMainLevel: (id) => readFile(new URL(`../public/assets/levels/${id}.txt`, import.meta.url), "utf8"),
});

const metas = new Map();
async function levelOf(run, key) {
  if (!metas.has(key)) {
    const meta = await glue.levelMeta(run.kind, run.id);
    if (run.kind === "online") await new Promise((r) => setTimeout(r, 900));
    if (!meta) return null;
    const level = await decodeLevelString(meta.data);
    const moves = level.objects.filter((o) => o.id === 901);
    metas.set(key, {
      meta,
      camera: moves.some((o) => propBool(o.props, P.LOCK_TO_CAMERA_X) || propBool(o.props, P.LOCK_TO_CAMERA_Y)),
      random: level.objects.some((o) => o.id === 1912 || o.id === 2068),
    });
  }
  return metas.get(key);
}

/** settle everything that is waiting; returns how many runs were settled */
async function pass() {
  let settled = 0, skip = 0, last = "";
  metas.clear();
  for (;;) {
    const res = await fetch(`${relay}/admin/pending?skip=${skip}`, { headers: admin });
    if (!res.ok) throw new Error(`the relay answered ${res.status}`);
    const { runs } = await res.json();
    const head = runs.length ? `${runs[0].user}:${runs[0].level}` : "";
    if (!runs.length || head === last) break;
    last = head;
    for (const r of runs) {
      let level = null;
      try { level = await levelOf(r.run, r.level); } catch { /* the level server did not answer */ }
      if (!level) { console.log(`${r.level}: level not available, left waiting`); skip++; continue; }
      const { meta } = level;
      let percent = null, coins = 0;
      try {
        const result = await glue.verify(meta, r.run.events, r.run.steps, undefined, r.run.seed);
        percent = result.percent;
        coins = result.coins;
      } catch (e) {
        console.log(`${r.level}: could not be replayed (${e.message}), thrown away`);
      }
      const claimed = r.run.percent ?? r.claimed;
      if (percent !== null && level.random && r.run.seed === undefined) percent = Math.min(percent, claimed);
      if (percent !== null && percent < 100 && claimed >= 100 && (level.camera || (level.random && r.run.seed === undefined))) {
        console.log(`${r.level} user ${r.user}: a completion this check cannot replay, left waiting`);
        skip++;
        continue;
      }
      const sent = await fetch(`${relay}/admin/verdict`, { method: "POST", headers: admin, body: JSON.stringify({ user: r.user, level: r.level, percent, meta: { stars: meta.stars, rank: meta.rank, name: meta.name }, coins }) });
      if (!sent.ok) throw new Error(`the relay answered ${sent.status}`);
      console.log(`${r.level} user ${r.user}: claimed ${claimed}%, reached ${percent ?? "nothing"}${percent === null ? "" : "%"}`);
      settled++;
    }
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
