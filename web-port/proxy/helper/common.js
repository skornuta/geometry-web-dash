// shared by the Vercel functions: the relay's key, and the request body
export function keyOk(req) {
  const key = process.env.HELPER_KEY ?? "", given = String(req.headers["x-relay-key"] ?? "");
  if (!key || given.length !== key.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= given.charCodeAt(i) ^ key.charCodeAt(i);
  return diff === 0;
}
export async function readBody(req) {
  if (typeof req.body === "string") return req.body;
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return JSON.stringify(req.body);
  const parts = [];
  for await (const c of req) parts.push(c);
  return Buffer.concat(parts).toString("utf8");
}
