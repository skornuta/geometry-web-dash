// Cloudflare Worker entry: the online-levels relay (relay.js) and, when a D1
// database is bound as DB, accounts and the leaderboard (accounts.js).
//
// Variables: ALLOWED_ORIGINS (comma-separated sites that may call this),
// SITE_URL (where the game is served; main levels are read from it),
// VERIFY_INLINE ("1" to replay runs inside the request, which needs a plan
// with more CPU time than the free one; otherwise runs wait for
// scripts/verify-pending.mjs). Secrets: PEPPER, ADMIN_KEY, RESEND_API_KEY,
// MAIL_FROM.
import { handleAccounts } from "./accounts.js";
import { makeGlue, resendMailer } from "./glue.ts";
import { handle } from "./relay.js";
import { Bridge, bridgedUpstream, bridgeKeyOk } from "./bridge.js";
import sizes from "./frame-sizes.json";

const frameSize = (id) => { const s = sizes[id]; return s ? { w: s[0], h: s[1] } : null; };

export { Bridge };

export default {
  async fetch(request, env) {
    // the level server refuses Cloudflare, so questions for it go through a connected host (bridge.js)
    const bridge = env.BRIDGE.get(env.BRIDGE.idFromName("host"));
    if (new URL(request.url).pathname === "/bridge") {
      if (request.headers.get("Upgrade") !== "websocket" || !bridgeKeyOk(request, env.ADMIN_KEY)) return new Response("forbidden", { status: 403 });
      return bridge.fetch(request);
    }
    const upstream = bridgedUpstream({ db: env.DB, bridge });
    const fetchLevelText = (id) => upstream("downloadGJLevel22.php", { levelID: String(id) });
    const glue = makeGlue({ siteUrl: env.SITE_URL ?? "https://geometryweb.me", fetchLevelText, frameSize });
    const answer = await handleAccounts(request, env, {
      levelMeta: glue.levelMeta,
      verify: env.VERIFY_INLINE === "1" ? glue.verify : undefined,
      sendEmail: resendMailer(env.RESEND_API_KEY, env.MAIL_FROM),
    });
    if (answer) return answer;
    const allowedOrigins = (env?.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    return handle(request, { allowedOrigins, upstream });
  },
};
