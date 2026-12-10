// Vercel function: asks the level server for the relay, which runs on
// Cloudflare and is refused there. Only the relay may call it (HELPER_KEY).
import { BRIDGE_ENDPOINTS } from "../bridge.js";
import { post } from "../relay.js";
import { keyOk, readBody } from "./common.js";

export default async function handler(req, res) {
  if (req.method !== "POST" || !keyOk(req)) { res.status(403).send("forbidden"); return; }
  let job;
  try { job = JSON.parse(await readBody(req)); } catch { res.status(400).send("bad request"); return; }
  if (!BRIDGE_ENDPOINTS.has(job?.endpoint) || typeof job.fields !== "object") { res.status(400).send("bad request"); return; }
  const fields = {};
  for (const [k, v] of Object.entries(job.fields)) if (typeof v === "string" && v.length <= 80) fields[k] = v;
  try {
    const body = await post(job.endpoint, fields);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.status(200).send(body);
  } catch (e) {
    res.status(502).send(String(e.message ?? e).slice(0, 300));
  }
}
