#!/usr/bin/env bash
# CI/local entrypoint: clusters, grader, Playwright, production gate, teardown.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
mkdir -p artifacts/e2e

PROVIDER="${CKNE_PROVIDER:-kind}"
PROVIDER_ARGS=()
if [[ "$PROVIDER" != "kind" ]]; then
  PROVIDER_ARGS=(--provider "$PROVIDER")
fi

STARTED_PREVIEW_PIDS=()

tree_pids() {
  local parent="$1"
  local child
  # ps works on the Mac runner. macOS pgrep requires a pattern, so pgrep -P is not portable.
  for child in $(ps -ax -o pid=,ppid= | awk -v parent="$parent" '$2 == parent { print $1 }'); do
    tree_pids "$child"
    echo "$child"
  done
}

stop_tree() {
  local root="${1:-}"
  local pid
  [[ -z "$root" ]] && return 0
  for pid in $(tree_pids "$root") "$root"; do
    kill "$pid" >/dev/null 2>&1 || true
  done
  sleep 0.2
  for pid in $(tree_pids "$root") "$root"; do
    if kill -0 "$pid" >/dev/null 2>&1; then
      kill -9 "$pid" >/dev/null 2>&1 || true
    fi
  done
  wait "$root" >/dev/null 2>&1 || true
}

stop_pid() {
  stop_tree "${1:-}"
}

cleanup() {
  local status=$?
  npm run exam:down || true
  npm run local:down -- "${PROVIDER_ARGS[@]}" || true
  stop_pid "${DEV_PID:-}"
  stop_preview || true
  exit "$status"
}
trap cleanup EXIT

wait_http() {
  local url="$1"
  local i
  for i in $(seq 1 60); do
    if curl -sf -o /dev/null --max-time 2 "$url"; then
      return 0
    fi
    sleep 1
  done
  echo "timed out waiting for ${url}" >&2
  return 1
}

choose_port() {
  node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"
}

vite_bin_path() {
  PATH="${ROOT}/node_modules/.bin:${PATH}"
  export PATH
}

listen_pids() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -ti "tcp:${port}" -sTCP:LISTEN 2>/dev/null || true
  fi
}

pid_in_tree() {
  local pid="$1"
  local root="$2"
  local child
  [[ -z "$root" ]] && return 1
  [[ "$pid" == "$root" ]] && return 0
  for child in $(tree_pids "$root"); do
    [[ "$pid" == "$child" ]] && return 0
  done
  return 1
}

pid_is_ours() {
  local pid="$1"
  local root
  if pid_in_tree "$pid" "${DEV_PID:-}"; then
    return 0
  fi
  for root in "${STARTED_PREVIEW_PIDS[@]:-}"; do
    if pid_in_tree "$pid" "$root"; then
      return 0
    fi
  done
  return 1
}

describe_pid() {
  local pid="$1"
  ps -o pid=,command= -p "$pid" 2>/dev/null || echo "$pid"
}

# Refuse to kill a listener this script did not start. A leftover preview from
# this job is stopped through its recorded process tree instead.
require_port_free_or_ours() {
  local port="$1"
  local pid
  if ! command -v lsof >/dev/null 2>&1; then
    if curl -sf -o /dev/null --max-time 1 "http://127.0.0.1:${port}/"; then
      echo "port ${port} is in use, and lsof is unavailable to identify the listener" >&2
      return 1
    fi
    return 0
  fi
  for pid in $(listen_pids "$port"); do
    if ! pid_is_ours "$pid"; then
      echo "port ${port} is held by a process this job did not start:" >&2
      describe_pid "$pid" >&2
      return 1
    fi
  done
}

wait_port_free() {
  local port="$1"
  local i
  for i in $(seq 1 25); do
    if [[ -z "$(listen_pids "$port")" ]] && ! curl -sf -o /dev/null --max-time 1 "http://127.0.0.1:${port}/"; then
      return 0
    fi
    sleep 0.2
  done
  echo "port ${port} is still in use" >&2
  require_port_free_or_ours "$port" || true
  return 1
}

assert_bound_by_us() {
  local port="$1"
  local root="$2"
  local log="$3"
  local pid
  if ! kill -0 "$root" >/dev/null 2>&1; then
    echo "server exited before it became ready; see ${log}" >&2
    cat "$log" >&2
    return 1
  fi
  if grep -q "already in use" "$log"; then
    echo "server did not bind ${port}; see ${log}" >&2
    cat "$log" >&2
    return 1
  fi
  if ! command -v lsof >/dev/null 2>&1; then
    return 0
  fi
  local found=0
  for pid in $(listen_pids "$port"); do
    found=1
    if ! pid_in_tree "$pid" "$root"; then
      echo "port ${port} answered, but the listener is not the server this job started:" >&2
      describe_pid "$pid" >&2
      return 1
    fi
  done
  if [[ "$found" -ne 1 ]]; then
    echo "server answered on ${port}, but no listener pid was found" >&2
    return 1
  fi
}

start_preview() {
  local log="$1"
  shift
  # Stop only a preview this script started. A foreign listener is reported, not killed.
  if [[ -n "${PREVIEW_PID:-}" || ${#STARTED_PREVIEW_PIDS[@]} -gt 0 ]]; then
    stop_preview
  fi
  PREVIEW_PORT="$(choose_port)"
  PREVIEW_URL="http://127.0.0.1:${PREVIEW_PORT}"
  echo "preview port ${PREVIEW_PORT}"
  vite_bin_path
  env "$@" node scripts/with-app-env.mjs vite preview --host 127.0.0.1 --port "$PREVIEW_PORT" --strictPort > "$log" 2>&1 &
  PREVIEW_PID=$!
  STARTED_PREVIEW_PIDS+=("$PREVIEW_PID")
  wait_http "${PREVIEW_URL}/"
  assert_bound_by_us "$PREVIEW_PORT" "$PREVIEW_PID" "$log"
}

stop_preview() {
  local root
  local port="${PREVIEW_PORT:-}"
  stop_tree "${PREVIEW_PID:-}"
  PREVIEW_PID=""
  for root in "${STARTED_PREVIEW_PIDS[@]:-}"; do
    stop_tree "$root"
  done
  STARTED_PREVIEW_PIDS=()
  if [[ -n "$port" ]]; then
    wait_port_free "$port"
  fi
}

echo "== node =="
node -v
node -e 'if (!process.versions.node.startsWith("22.")) { console.error("Node 22 is required"); process.exit(1); }'

echo "== remove leftover clusters =="
bash scripts/ci-clean-clusters.sh

echo "== bring clusters up =="
npm run local:up -- "${PROVIDER_ARGS[@]}"

# Keep the solved state for the UI checks, then reset afterwards.
E2E_SKIP_RESET=1 E2E_SKIP_FAILURES=1 bash scripts/e2e-local.sh "${PROVIDER_ARGS[@]}"

echo "== playwright against the solved cluster =="
npm run build
DEV_PORT="$(choose_port)"
DEV_URL="http://127.0.0.1:${DEV_PORT}"
echo "dev server port ${DEV_PORT}"
vite_bin_path
node scripts/with-app-env.mjs vite dev --host 127.0.0.1 --port "$DEV_PORT" --strictPort > artifacts/e2e/dev.log 2>&1 &
DEV_PID=$!
wait_http "${DEV_URL}/"
assert_bound_by_us "$DEV_PORT" "$DEV_PID" artifacts/e2e/dev.log
PLAYWRIGHT_SUITE=app BASE_URL="$DEV_URL" node scripts/e2e-playwright.mjs
stop_tree "$DEV_PID"
DEV_PID=""

echo "== production server refuses grading without CKNE_LOCAL =="
# A planted state file proves the gate, not a missing file, keeps the password back.
printf '{"port":6901,"password":"leaktest"}' > artifacts/e2e/planted-desktop.json
start_preview artifacts/e2e/preview-off.log NODE_ENV=production CKNE_EXAM_STATE="${ROOT}/artifacts/e2e/planted-desktop.json"
PLAYWRIGHT_SUITE=prod-off BASE_URL="$PREVIEW_URL" node scripts/e2e-playwright.mjs
stop_preview

echo "== production server with CKNE_LOCAL=1 returns score and checks only =="
start_preview artifacts/e2e/preview-on.log NODE_ENV=production CKNE_LOCAL=1
PLAYWRIGHT_SUITE=prod-on BASE_URL="$PREVIEW_URL" node scripts/e2e-playwright.mjs
stop_preview

echo "== reset and failure paths =="
npm run local:seed -- "${PROVIDER_ARGS[@]}"
node --experimental-strip-types scripts/e2e-grade.ts --score 0 --all-fail --out artifacts/e2e/grade-reset.txt
if [[ "$PROVIDER" == "kind" ]]; then
  echo "== exam desktop =="
  bash scripts/e2e-exam.sh
fi
bash scripts/e2e-failures.sh "${PROVIDER_ARGS[@]}"

echo "e2e ci ok"
