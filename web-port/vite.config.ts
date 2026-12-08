import { defineConfig, type Plugin } from "vite";
// @ts-expect-error plain JS module shared with the Cloudflare Worker
import { handle } from "./proxy/relay.js";

/** serves the online-levels relay at /gdproxy during development (proxy/README.md) */
const gdRelay = (): Plugin => ({
  name: "gd-relay",
  configureServer(server) {
    server.middlewares.use("/gdproxy", async (req, res) => {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
      const out: Response = await handle(
        new Request(`http://localhost${req.url ?? "/"}`, { method: req.method, headers }));
      res.statusCode = out.status;
      out.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await out.arrayBuffer()));
    });
  },
});


// `GD_BASE=./ npm run build` for a GitHub Pages project site that works under any
// repo name (what `scripts/deploy-demo.sh` uses); "/" otherwise.
export default defineConfig({
  base: process.env.GD_BASE ?? "/",
  server: { port: 3222 },
  plugins: [gdRelay()],
});
