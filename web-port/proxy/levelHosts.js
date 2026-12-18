const retryAt = new Map();

export function levelHosts(env, send = fetch) {
  const hosts = [
    [env.LEVEL_URL, env.RENDER_KEY],
    [env.HELPER_URL && `${env.HELPER_URL.replace(/\/+$/, "")}/api/gd.mjs`, env.HELPER_KEY],
  ].filter(([url, key]) => url && key);
  if (!hosts.length) return null;
  return {
    async fetch(request) {
      const body = await request.text();
      for (const [url, key] of hosts) {
        if (retryAt.get(url) > Date.now()) continue;
        try {
          const res = await send(url, {
            method: "POST", headers: { "Content-Type": "application/json", "X-Relay-Key": key },
            body, redirect: "manual", signal: AbortSignal.timeout(6500),
          });
          if (res.ok) {
            const text = await res.text();
            if (text && !text.trimStart().startsWith("<")) return new Response(text);
          } else {
            await res.body?.cancel();
          }
        } catch {}
        retryAt.set(url, Date.now() + 30000);
      }
      return new Response("offline", { status: 503 });
    },
  };
}
