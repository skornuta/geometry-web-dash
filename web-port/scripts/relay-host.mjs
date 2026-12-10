// Keeps the live site's online levels and leaderboard working from this
// machine. The level server refuses requests from Cloudflare, where the relay
// runs, so this holds a connection open to the relay and asks the level server
// on its behalf (proxy/bridge.js); it also runs the checker that replays
// waiting leaderboard runs (verify-pending.mjs).
//
//   node scripts/relay-host.mjs        (reads RELAY and ADMIN_KEY from .relay.env)
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { answerParts, BRIDGE_ENDPOINTS } from "../proxy/bridge.js";
import { post } from "../proxy/relay.js";

try {
  for (const line of (await readFile(new URL("../.relay.env", import.meta.url), "utf8")).split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
} catch { /* no file: the environment has them */ }
const relay = (process.env.RELAY ?? "").replace(/\/+$/, ""), key = process.env.ADMIN_KEY ?? "";
if (!relay || !key) { console.error("set RELAY and ADMIN_KEY (scripts/deploy-relay.sh writes them to .relay.env)"); process.exit(1); }

const stamp = () => new Date().toTimeString().slice(0, 8);
let served = 0;

function connect() {
  const ws = new WebSocket(`${relay.replace(/^http/, "ws")}/bridge`, ["gdbridge", key]);
  let alive = true, beat;
  const again = () => { clearInterval(beat); setTimeout(connect, 5000); };
  ws.addEventListener("open", () => {
    console.log(`${stamp()} connected: online levels are live`);
    beat = setInterval(() => {
      if (!alive) { ws.close(); return; }
      alive = false;
      try { ws.send("ping"); } catch { /* closing */ }
    }, 30000);
  });
  ws.addEventListener("message", async (e) => {
    if (e.data === "pong") { alive = true; return; }
    let job;
    try { job = JSON.parse(e.data); } catch { return; }
    try {
      if (!BRIDGE_ENDPOINTS.has(job.endpoint)) throw new Error("unknown question");
      const body = await post(job.endpoint, job.fields ?? {});
      for (const part of answerParts(job.id, body)) ws.send(JSON.stringify(part));
      if (++served % 25 === 0) console.log(`${stamp()} ${served} questions answered`);
    } catch (err) {
      ws.send(JSON.stringify({ id: job.id, error: String(err.message ?? err).slice(0, 200) }));
    }
  });
  let closed = false;
  const down = () => { if (closed) return; closed = true; console.log(`${stamp()} disconnected, trying again`); again(); };
  ws.addEventListener("close", down);
  ws.addEventListener("error", down);
}
connect();

// the leaderboard checker, alongside
const checker = spawn(process.execPath, [fileURLToPath(new URL("./verify-pending.mjs", import.meta.url)), "--watch", "60"], { stdio: "inherit" });
checker.on("exit", (code) => { console.error(`the checker stopped (${code})`); process.exit(1); });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { checker.kill(); process.exit(0); });
