// The outside verifier: for a relay that does not replay runs inside the
// request (VERIFY_INLINE = "0", the free plan's CPU limit), this fetches the
// runs that are waiting, replays each in the game's simulation, and reports
// what it really reached. Run it by hand or on a schedule:
//
//   RELAY=https://<your-relay> ADMIN_KEY=<key> node scripts/verify-pending.mjs
//
// A run whose level can no longer be fetched is left waiting; a run that
// cannot be replayed at all is thrown away.
import { readFile } from "node:fs/promises";
import { makeGlue } from "../proxy/glue.ts";
import { fetchLevelText } from "../proxy/relay.js";
import { frameSize } from "./headless.mjs";

const relay = (process.env.RELAY ?? "").replace(/\/+$/, ""), key = process.env.ADMIN_KEY ?? "";
if (!relay || !key) { console.error("set RELAY and ADMIN_KEY"); process.exit(1); }
const admin = { "X-Admin-Key": key, "Content-Type": "application/json" };
const glue = makeGlue({
  siteUrl: process.env.SITE_URL ?? "https://geometryweb.me", fetchLevelText, frameSize,
  readMainLevel: (id) => readFile(new URL(`../public/assets/levels/${id}.txt`, import.meta.url), "utf8"),
});

let settled = 0;
for (;;) {
  const res = await fetch(`${relay}/admin/pending`, { headers: admin });
  if (!res.ok) { console.error(`the relay answered ${res.status}`); process.exit(1); }
  const { runs } = await res.json();
  if (!runs.length) break;
  let progress = 0;
  for (const r of runs) {
    let percent = null;
    try {
      const meta = await glue.levelMeta(r.run.kind, r.run.id);
      if (!meta) { console.log(`${r.level}: level not available, left waiting`); continue; }
      percent = (await glue.verify(meta, r.run.events, r.run.steps)).percent;
    } catch (e) {
      console.log(`${r.level}: could not be replayed (${e.message}), thrown away`);
    }
    await fetch(`${relay}/admin/verdict`, { method: "POST", headers: admin, body: JSON.stringify({ user: r.user, level: r.level, percent }) });
    console.log(`${r.level} user ${r.user}: claimed ${r.claimed}%, reached ${percent ?? "nothing"}${percent === null ? "" : "%"}`);
    settled++; progress++;
  }
  if (!progress) break; // only runs whose levels cannot be fetched are left
}
console.log(`${settled} run${settled === 1 ? "" : "s"} settled`);
