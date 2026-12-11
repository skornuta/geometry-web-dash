#!/bin/sh
# Rebuild the site for GitHub Pages and push it to the public demo repo.
#   sh scripts/deploy-demo.sh            (run from web-port/, needs ../../geometry-web-dash-demo cloned)
set -e
DEMO="${DEMO_DIR:-$(cd .. && cd .. && pwd)/geometry-web-dash-demo}"
[ -d "$DEMO/.git" ] || { echo "no demo repo at $DEMO (set DEMO_DIR)"; exit 1; }
# relative base: the build works under any repo name, so forks need no changes
# the relay's address, written by scripts/deploy-relay.sh; without it the site has no online levels or accounts
if [ -z "$VITE_GD_PROXY" ] && [ -f .relay.env ]; then
  VITE_GD_PROXY=$(grep '^RELAY=' .relay.env | cut -d= -f2-)
fi
[ -n "$VITE_GD_PROXY" ] || echo "warning: no relay address (run scripts/deploy-relay.sh): online levels and accounts will not work on the site"
GD_BASE=./ VITE_GD_PROXY="$VITE_GD_PROXY" npm run build
# levels 9000+ are local test copies of online levels (the autopilot loads them
# from public/assets/levels); they are never part of the site
rm -f dist/assets/levels/9[0-9][0-9][0-9].txt
# replace everything but the repo's own files
find "$DEMO" -mindepth 1 -maxdepth 1 ! -name .git ! -name README.md ! -name .nojekyll ! -name CNAME -exec rm -rf {} +
cp -R dist/. "$DEMO"/
cd "$DEMO"
for i in 1 2 3 4 5; do
  if git add -A 2>/dev/null; then
    break
  fi
  sleep 0.2
done
git add -A
if git diff --cached --quiet; then
  echo "Demo build is already up to date."
else
  git commit -m "Update demo build" && git push
fi
