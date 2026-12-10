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
import { fetchLevelText, handle } from "./relay.js";
import sizes from "./frame-sizes.json";

const frameSize = (id) => { const s = sizes[id]; return s ? { w: s[0], h: s[1] } : null; };

export default {
  async fetch(request, env) {
    const glue = makeGlue({ siteUrl: env.SITE_URL ?? "https://geometryweb.me", fetchLevelText, frameSize });
    const answer = await handleAccounts(request, env, {
      levelMeta: glue.levelMeta,
      verify: env.VERIFY_INLINE === "1" ? glue.verify : undefined,
      sendEmail: resendMailer(env.RESEND_API_KEY, env.MAIL_FROM),
    });
    if (answer) return answer;
    const allowedOrigins = (env?.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    return handle(request, { allowedOrigins });
  },
};
