#!/bin/sh
# Deploy the relay (online levels, accounts, leaderboard) to Cloudflare.
#   sh scripts/deploy-relay.sh        (run from web-port/, after `npx wrangler login`)
#
# The first run creates the database and the secrets; later runs only deploy.
# What it writes locally, in .relay.env (not committed): the relay's address
# and the admin key, which scripts/verify-pending.mjs and deploy-demo.sh read.
set -e
cd proxy
W="npx --yes wrangler"
$W whoami >/dev/null 2>&1 || { echo "Log in first: npx wrangler login"; exit 1; }

if grep -q REPLACE_WITH_THE_ID wrangler.toml; then
  echo "Creating the database..."
  ID=$($W d1 create geometry-web-dash 2>&1 | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1)
  [ -n "$ID" ] || ID=$($W d1 list --json | grep -B2 -A2 '"geometry-web-dash"' | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1)
  [ -n "$ID" ] || { echo "could not create or find the database"; exit 1; }
  sed -i.bak "s/REPLACE_WITH_THE_ID_WRANGLER_PRINTS/$ID/" wrangler.toml && rm -f wrangler.toml.bak
fi
$W d1 execute geometry-web-dash --remote --yes --file=schema.sql >/dev/null
# changes to tables made before they had them; one that is already applied fails, which is fine
node -e "import('./accounts.js').then(m => console.log(m.MIGRATIONS.join('\\n')))" | while read -r M; do
  $W d1 execute geometry-web-dash --remote --yes --command "$M" >/dev/null 2>&1 || true
done
echo "Tables are in place."

(cd .. && node scripts/gen-frame-sizes.mjs)

ENV=../.relay.env
touch "$ENV"
if ! grep -q '^ADMIN_KEY=' "$ENV"; then
  KEY=$(openssl rand -hex 32)
  echo "ADMIN_KEY=$KEY" >> "$ENV"
  printf '%s' "$KEY" | $W secret put ADMIN_KEY >/dev/null
  openssl rand -hex 32 | tr -d '\n' | $W secret put PEPPER >/dev/null
  echo "Admin key and pepper set."
fi

OUT=$($W deploy 2>&1) || { echo "$OUT"; exit 1; }
URL=$(echo "$OUT" | grep -oE 'https://[a-z0-9.-]+\.workers\.dev' | head -1)
echo "$OUT" | tail -3
if [ -n "$URL" ]; then
  grep -v '^RELAY=' "$ENV" > "$ENV.tmp" || true
  echo "RELAY=$URL" >> "$ENV.tmp" && mv "$ENV.tmp" "$ENV"
  echo "Relay is at $URL"
fi
echo "Reset e-mails need two more secrets (from a Resend account with the domain verified):"
echo "  npx wrangler secret put RESEND_API_KEY     and     npx wrangler secret put MAIL_FROM"
