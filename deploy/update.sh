#!/bin/bash
# Deploy the latest main on the server: pull, install, build, restart.
# Run on the server:  bash /opt/octo/deploy/update.sh
set -euo pipefail
cd /opt/octo

echo "== Pull =="
git fetch --quiet origin
git reset --hard origin/main   # the server never has local edits; .env and data/ are untracked and kept
git log --oneline -1

echo "== Install + build =="
npm ci --no-audit --no-fund
npm run build

echo "== Check settings =="
# Stops here (the running server stays up) if .env has a value OCTO would refuse.
NODE_ENV=production node apps/api/dist/config.js

echo "== Restart =="
sudo systemctl restart octo
sleep 4
if curl -sf -o /dev/null http://127.0.0.1:3000/; then
  echo "OCTO is up."
else
  echo "OCTO did not answer. Recent logs:"; sudo journalctl -u octo -n 40 --no-pager; exit 1
fi
