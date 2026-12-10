#!/bin/sh
# Deploy the relay's helper (proxy/helper/: the level-server fetcher and the run
# checker) to Vercel's free plan, and point the relay at it.
#   sh scripts/deploy-helper.sh      (run from web-port/, after `npx vercel login`)
set -e
OUT=.helper-build
rm -rf "$OUT" && mkdir -p "$OUT/api"
[ -f proxy/frame-sizes.json ] || node scripts/gen-frame-sizes.mjs
# one file per function, with the game's simulation bundled in
for f in gd verify; do
  npx --yes esbuild "proxy/helper/$f.js" --bundle --platform=node --format=esm --target=node20 \
    --outfile="$OUT/api/$f.mjs" --log-level=warning
done
cat > "$OUT/vercel.json" <<'JSON'
{ "functions": { "api/*.mjs": { "maxDuration": 60, "memory": 1024 } } }
JSON
echo '{ "name": "gd-relay-helper", "private": true, "type": "module" }' > "$OUT/package.json"

touch .relay.env
if ! grep -q '^HELPER_KEY=' .relay.env; then echo "HELPER_KEY=$(openssl rand -hex 32)" >> .relay.env; fi
KEY=$(grep '^HELPER_KEY=' .relay.env | cut -d= -f2)

cd "$OUT"
npx --yes vercel link --yes --project gd-relay-helper >/dev/null 2>&1 || true
printf '%s' "$KEY" | npx --yes vercel env rm HELPER_KEY production --yes >/dev/null 2>&1 || true
printf '%s' "$KEY" | npx --yes vercel env add HELPER_KEY production >/dev/null
URL=$(npx --yes vercel deploy --prod --yes 2>/dev/null | grep -oE 'https://[^ ]+\.vercel\.app' | tail -1)
cd ..
[ -n "$URL" ] || { echo "the deploy did not print an address"; exit 1; }
# the project's stable address, not this one deploy's
ALIAS=$(cd "$OUT" && npx --yes vercel inspect "$URL" 2>&1 | grep -oE 'https://gd-relay-helper[a-z0-9-]*\.vercel\.app' | head -1)
[ -n "$ALIAS" ] && URL="$ALIAS"
grep -v '^HELPER_URL=' .relay.env > .relay.env.tmp || true
echo "HELPER_URL=$URL" >> .relay.env.tmp && mv .relay.env.tmp .relay.env
echo "Helper is at $URL"

# tell the relay where it is
cd proxy
printf '%s' "$KEY" | npx --yes wrangler secret put HELPER_KEY >/dev/null
printf '%s' "$URL" | npx --yes wrangler secret put HELPER_URL >/dev/null
echo "Relay now uses the helper."
