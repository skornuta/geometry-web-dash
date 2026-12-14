import { defineConfig, type Plugin } from "vite";
// @ts-expect-error plain JS module shared with the Cloudflare Worker
import { fetchLevelText, handle } from "./proxy/relay.js";

/**
 * D1's interface over a local SQLite file, so accounts and the leaderboard
 * work against the dev server exactly as they do on the Worker.
 */
async function devAccounts() {
  const { DatabaseSync } = await import("node:sqlite");
  // @ts-expect-error plain JS module shared with the Cloudflare Worker
  const { SCHEMA, MIGRATIONS, handleAccounts } = await import("./proxy/accounts.js");
  const { makeGlue } = await import("./proxy/glue.ts");
  // @ts-expect-error plain JS module
  const { frameSize } = await import("./scripts/headless.mjs");
  const { readFile } = await import("node:fs/promises");
  const db = new DatabaseSync(".dev-accounts.sqlite");
  db.exec(SCHEMA);
  for (const m of MIGRATIONS) { try { db.exec(m); } catch { /* already applied */ } }
  const DB = {
    prepare: (sql: string) => ({
      bind: (...a: unknown[]) => {
        const st = db.prepare(sql);
        return {
          first: async () => st.get(...(a as never[])) ?? null,
          all: async () => ({ results: st.all(...(a as never[])) }),
          run: async () => { const r = st.run(...(a as never[])); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
        };
      },
    }),
  };
  const glue = makeGlue({
    siteUrl: "http://localhost:3222", fetchLevelText, frameSize,
    readMainLevel: (id) => readFile(`public/assets/levels/${id}.txt`, "utf8"),
  });
  const env = { DB, PEPPER: "dev-pepper", ADMIN_KEY: "dev-admin", SITE_URL: "http://localhost:3222" };
  const deps = {
    levelMeta: glue.levelMeta, verify: glue.verify,
    // no mail leaves the dev server: the reset link is printed instead
    sendEmail: async (m: { to: string; text: string }) => { console.log(`[accounts] mail to ${m.to}:\n${m.text}`); },
  };
  return (request: Request): Promise<Response | null> => handleAccounts(request, env, deps);
}

/** serves the relay (online levels, accounts, leaderboard) at /gdproxy during development (proxy/README.md) */
const gdRelay = (): Plugin => ({
  name: "gd-relay",
  configureServer(server) {
    let accounts: Promise<(r: Request) => Promise<Response | null>> | null = null;
    server.middlewares.use("/gdproxy", async (req, res) => {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = req.method === "POST" ? Buffer.concat(chunks) : undefined;
      const request = new Request(`http://localhost${req.url ?? "/"}`, { method: req.method, headers, body });
      let out: Response | null = null;
      try { out = await (await (accounts ??= devAccounts()))(request.clone()); }
      catch (e) { console.error("[accounts]", e); }
      // (an upstream that drops mid-download rejects here; unanswered, that
      // rejection took the whole dev server down with it)
      try {
        out ??= await handle(request);
        const data = Buffer.from(await out.arrayBuffer());
        res.statusCode = out.status;
        out.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(data);
      } catch (e) {
        console.error("[relay]", e);
        if (!res.headersSent) res.statusCode = 502;
        res.end();
      }
    });
  },
});


// `GD_BASE=./ npm run build` for a GitHub Pages project site that works under any
// repo name (what `scripts/deploy-demo.sh` uses); "/" otherwise.
/**
 * Each production build gets an id, baked into the page and written to
 * `version.json`: an open page polls the file and offers a refresh once the
 * live id is no longer its own (src/updates.ts). The dev server stays "dev".
 */
const BUILD_ID = process.env.npm_lifecycle_event === "build" || process.argv.includes("build")
  ? new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14) : "dev";
const versionFile = (): Plugin => ({
  name: "version-file",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD_ID }) });
  },
});

export default defineConfig({
  base: process.env.GD_BASE ?? "/",
  // no hot reload: a saved source file must not restart a level someone is
  // in the middle of playing on the dev server; reload the page to pick it up
  server: { port: 3222, hmr: false },
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [gdRelay(), versionFile()],
});
