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

/** the helper's two functions, as the relay calls them */
function helperClient(url, key) {
  const base = url.replace(/\/+$/, "");
  const call = (path, body) => fetch(`${base}/api/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Relay-Key": key ?? "" }, body,
  });
  return {
    // shaped like the bridge object, so the kept-answer store works the same
    bridge: { fetch: async (request) => call("gd.mjs", await request.text()) },
    verify: async (meta, events, steps) => {
      const res = await call("verify.mjs", JSON.stringify({ meta, events, steps }));
      if (!res.ok) throw new Error(`the checker answered ${res.status}`);
      return res.json();
    },
  };
}

export default {
  async fetch(request, env) {
    // the level server refuses Cloudflare, so questions for it go through a connected host (bridge.js)
    const bridge = env.BRIDGE.get(env.BRIDGE.idFromName("host"));
    if (new URL(request.url).pathname === "/bridge") {
      if (request.headers.get("Upgrade") !== "websocket" || !bridgeKeyOk(request, env.ADMIN_KEY)) return new Response("forbidden", { status: 403 });
      return bridge.fetch(request);
    }
    // with a helper on another host (proxy/helper/, scripts/deploy-helper.sh) the
    // questions go there; without one, to a machine connected over /bridge
    const helper = env.HELPER_URL ? helperClient(env.HELPER_URL, env.HELPER_KEY) : null;
    const upstream = bridgedUpstream({ db: env.DB, bridge: helper?.bridge ?? bridge });
    const fetchLevelText = (id) => upstream("downloadGJLevel22.php", { levelID: String(id) });
    const glue = makeGlue({ siteUrl: env.SITE_URL ?? "https://geometryweb.me", fetchLevelText, frameSize });
    const answer = await handleAccounts(request, env, {
      levelMeta: glue.levelMeta,
      verify: helper ? helper.verify : env.VERIFY_INLINE === "1" ? glue.verify : undefined,
      sendEmail: resendMailer(env.RESEND_API_KEY, env.MAIL_FROM),
    });
    if (answer) return answer;
    const allowedOrigins = (env?.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    return handle(request, { allowedOrigins, upstream });
  },
};
