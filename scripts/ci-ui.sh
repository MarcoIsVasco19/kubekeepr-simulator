#!/usr/bin/env bash
# Browser checks that need no cluster: the simulator, and a production server
# refusing local grading. Run `npm run build` first.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
mkdir -p artifacts/e2e

SERVER_PID=""
cleanup() {
  local status=$?
  if [[ -n "$SERVER_PID" ]]; then
    kill "$SERVER_PID" >/dev/null 2>&1 || true
    wait "$SERVER_PID" >/dev/null 2>&1 || true
  fi
  exit "$status"
}
trap cleanup EXIT

port="$(node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")"
url="http://127.0.0.1:${port}"
log="artifacts/e2e/ui-preview.log"

# A planted state file proves the gate, not a missing file, keeps the password back.
printf '{"port":6901,"password":"leaktest"}' > artifacts/e2e/planted-desktop.json
env -u CKNE_LOCAL NODE_ENV=production CKNE_EXAM_STATE="${ROOT}/artifacts/e2e/planted-desktop.json" \
  PATH="${ROOT}/node_modules/.bin:${PATH}" \
  node scripts/with-app-env.mjs vite preview --host 127.0.0.1 --port "$port" --strictPort > "$log" 2>&1 &
SERVER_PID=$!
if ! curl -sf -o /dev/null --max-time 60 --retry 60 --retry-delay 1 --retry-all-errors "${url}/"; then
  echo "the production preview did not answer on ${url}" >&2
  cat "$log" >&2
  exit 1
fi

pids=()
for suite in sim prod-off; do
  PLAYWRIGHT_SUITE="$suite" BASE_URL="$url" node scripts/e2e-playwright.mjs &
  pids+=("$!")
done
failed=0
for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
exit "$failed"
