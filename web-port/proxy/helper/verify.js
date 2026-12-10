// Vercel function: replays a leaderboard run in the game's simulation. The
// relay's free Cloudflare plan allows 10 ms of CPU a request, and a long level
// takes about a second to replay, so the relay sends the run here instead.
import { makeGlue } from "../glue.ts";
import sizes from "../frame-sizes.json" with { type: "json" };
import { keyOk, readBody } from "./common.js";

const frameSize = (id) => { const s = sizes[id]; return s ? { w: s[0], h: s[1] } : null; };
// the level comes with the run (the relay has already fetched it), so nothing is fetched here
const glue = makeGlue({ siteUrl: "", fetchLevelText: async () => { throw new Error("not used"); }, frameSize });

export default async function handler(req, res) {
  if (req.method !== "POST" || !keyOk(req)) { res.status(403).send("forbidden"); return; }
  let job;
  try { job = JSON.parse(await readBody(req)); } catch { res.status(400).send("bad request"); return; }
  const m = job?.meta;
  if (!m || typeof m.data !== "string" || !Array.isArray(job.events) || !Number.isInteger(job.steps)) { res.status(400).send("bad request"); return; }
  try {
    const r = await glue.verify({ kind: m.kind, id: m.id, name: "", stars: 0, rank: 0, data: m.data, coinsCount: m.coinsCount === true }, job.events, job.steps);
    res.status(200).json(r);
  } catch (e) {
    res.status(422).json({ error: String(e.message ?? e).slice(0, 200) });
  }
}
