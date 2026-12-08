// Cloudflare Worker entry for the online-levels relay (see relay.js, README.md).
// Set the ALLOWED_ORIGINS variable to a comma-separated list of the sites that
// may use it, e.g. "https://geometryweb.me"; unset, anyone may.
import { handle } from "./relay.js";

export default {
  fetch(request, env) {
    const allowedOrigins = (env?.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    return handle(request, { allowedOrigins });
  },
};
