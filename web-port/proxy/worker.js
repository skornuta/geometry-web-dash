// Cloudflare Worker entry: the online-levels relay (relay.js) and, when a D1
// database is bound as DB, accounts and the leaderboard (accounts.js).
//
// Variables: ALLOWED_ORIGINS (comma-separated sites that may call this),
// SITE_URL (where the game is served; main levels are read from it),
// VERIFY_INLINE ("1" to replay runs inside the request, which needs a plan
// with more CPU time than the free one; otherwise runs wait for
// scripts/verify-pending.mjs). Secrets: PEPPER, ADMIN_KEY, RESEND_API_KEY,
// MAIL_FROM.
import { edgeAudio, edgeLevels } from "./edge.js";
import { handleAccounts } from "./accounts.js";
import { makeGlue, resendMailer } from "./glue.ts";
import { cors, handle } from "./relay.js";
import { Bridge, bridgedUpstream, bridgeKeyOk } from "./bridge.js";
import { ONLINE_LEVELS } from "../src/gd/online.ts";
import { levelHosts } from "./levelHosts.js";
import sizes from "./frame-sizes.json";

const frameSize = (id) => { const s = sizes[id]; return s ? { w: s[0], h: s[1] } : null; };

export { Bridge };

const pending = new Map();

export default {
  async fetch(request, env, ctx) {
    // the level server refuses Cloudflare, so questions for it go through a connected host (bridge.js)
    const bridge = env.BRIDGE.get(env.BRIDGE.idFromName("host"));
    if (new URL(request.url).pathname === "/bridge") {
      if (request.headers.get("Upgrade") !== "websocket" || !bridgeKeyOk(request, env.ADMIN_KEY)) return new Response("forbidden", { status: 403 });
      return bridge.fetch(request);
    }
    // with a helper on another host (proxy/helper/, scripts/deploy-helper.sh) the
    // questions go there; without one, to a machine connected over /bridge
    const helper = ONLINE_LEVELS ? levelHosts(env) : null;
    // level downloads are kept in Cloudflare's cache (edge.js), search answers and song lookups in the database
    const later = (p) => ctx.waitUntil(p);
    const upstream = edgeLevels(
      bridgedUpstream({ db: env.DB, bridge: helper ?? bridge, skip: new Set(["downloadGJLevel22.php"]) }),
      { cache: caches.default, later, pending },
    );
    const fetchLevelText = (id) => upstream("downloadGJLevel22.php", { levelID: String(id) });
    const inline = env.VERIFY_INLINE === "1";
    const glue = makeGlue({
      siteUrl: env.SITE_URL ?? "https://geometryweb.me", fetchLevelText, frameSize,
      readMainLevel: inline ? undefined : async () => "",
    });
    const answer = await handleAccounts(request, env, {
      levelMeta: glue.levelMeta,
      verify: inline ? glue.verify : undefined,
      sendEmail: resendMailer(env.RESEND_API_KEY, env.MAIL_FROM),
    });
    if (answer) return answer;
    const allowedOrigins = (env?.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const allowed = allowedOrigins.length ? allowedOrigins : ["*"];
    const origin = request.headers.get("Origin");
    // songs and sounds: from the cache when it has them (the same callers as `handle` lets in)
    if (allowed.includes("*") || !origin || allowed.includes(origin)) {
      const audio = await edgeAudio(request, {
        cache: caches.default, later,
        make: () => handle(request, { allowedOrigins, upstream }),
        withCors: (h) => { for (const [k, v] of Object.entries(cors(origin, allowed))) h.set(k, v); },
      });
      if (audio) return audio;
    }
    return handle(request, { allowedOrigins, upstream });
  },
};
