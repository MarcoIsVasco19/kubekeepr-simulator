#!/usr/bin/env bash
# Exam desktop E2E: seed 0 → solve every task from the desktop over ssh → 100 →
# drive the UI → reset 0. Reuses cluster1 and cluster2 when they are already up.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
mkdir -p artifacts/e2e

in_desktop() { docker compose -p ckne-exam exec -T -u candidate desktop "$@"; }
grade() { node --experimental-strip-types scripts/e2e-grade.ts "$@"; }

APP_PID=""
cleanup() {
  local status=$?
  if [[ "$status" -ne 0 ]]; then
    docker compose -p ckne-exam logs --no-color > artifacts/e2e/exam-containers.log 2>&1 || true
  fi
  if [[ -n "$APP_PID" ]]; then kill "$APP_PID" >/dev/null 2>&1 || true; fi
  exit "$status"
}
trap cleanup EXIT

echo "== bring the exam desktop up =="
npm run exam:up

echo "== fresh seed is 0/100 =="
grade --score 0 --all-fail --out artifacts/e2e/exam-grade-seed.txt

echo "== the desktop is loopback-only and has no path to the clusters =="
port="$(node -p 'require("./local/exam/desktop.json").port')"
published="$(docker compose -p ckne-exam port desktop 6901)"
if [[ "$published" != "127.0.0.1:${port}" ]]; then
  echo "desktop is published on '${published}', expected 127.0.0.1:${port}" >&2
  exit 1
fi
api_ip="$(docker inspect -f '{{.NetworkSettings.Networks.kind.IPAddress}}' cluster1-control-plane)"
in_desktop python3 -c 'import urllib.request as u; u.urlopen("https://kubernetes.io/docs/", timeout=15)'
for target in cluster1-control-plane "$api_ip"; do
  if in_desktop timeout 3 bash -c "exec 3<>/dev/tcp/${target}/6443" 2>/dev/null; then
    echo "the desktop can reach the cluster API at ${target}:6443" >&2
    exit 1
  fi
done

echo "== solve every task from the desktop over ssh =="
node --experimental-strip-types scripts/apply-solutions.ts --via-desktop
grade --score 100 --out artifacts/e2e/exam-grade-solved.txt

echo "== drive the exam UI =="
app_port="$(node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")"
PATH="${ROOT}/node_modules/.bin:${PATH}" node scripts/with-app-env.mjs \
  vite dev --host 127.0.0.1 --port "$app_port" --strictPort > artifacts/e2e/exam-dev.log 2>&1 &
APP_PID=$!
curl -sf -o /dev/null --retry 60 --retry-delay 1 --retry-all-errors "http://127.0.0.1:${app_port}/"
for file in kubeconfig desktop.json ssh/id_ed25519; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${app_port}/local/exam/${file}")"
  if [[ "$code" != "403" ]]; then
    echo "the dev server answered ${code} for local/exam/${file}, expected 403" >&2
    exit 1
  fi
done
PLAYWRIGHT_SUITE=desktop BASE_URL="http://127.0.0.1:${app_port}" node scripts/e2e-playwright.mjs

echo "== reset returns to 0/100 =="
npm run exam:reset
grade --score 0 --all-fail --out artifacts/e2e/exam-grade-reset.txt

echo "exam desktop e2e ok"
