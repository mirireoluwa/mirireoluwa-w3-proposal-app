#!/usr/bin/env bash
# Rebuilds the app and restarts the local test server on port 3000.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f /tmp/w3-next.pid ] && kill "$(cat /tmp/w3-next.pid)" 2>/dev/null || true
npx next build >/tmp/w3-build.log 2>&1 || { tail -40 /tmp/w3-build.log; exit 1; }
# Always the stand-in for Claude, never a real account, whatever this shell has set.
export ANTHROPIC_BASE_URL=http://127.0.0.1:54330 ANTHROPIC_API_KEY=local-fake-not-a-key
unset ANTHROPIC_AUTH_TOKEN CLAUDE_MODEL
nohup node node_modules/next/dist/bin/next start >/tmp/w3-next.log 2>&1 &
echo $! >/tmp/w3-next.pid
for _ in $(seq 40); do curl -fs http://localhost:3000/api/health >/dev/null && exit 0; sleep .25; done
echo "The app didn't start"; tail /tmp/w3-next.log; exit 1
