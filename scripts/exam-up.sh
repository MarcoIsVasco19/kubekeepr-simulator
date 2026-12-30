#!/usr/bin/env bash
# Start the exam desktop: kind clusters, seeded lab state, and the two containers.
# Safe to re-run: when both clusters are there and seeded, their state and the
# secrets are kept, and only the CRDs are updated. If one is missing, both are
# seeded again.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/exam-common.sh"
if [[ $# -gt 0 ]]; then
  echo "usage: exam-up.sh (set CKNE_DESKTOP_PORT to change the port)" >&2
  exit 2
fi
exam_preflight

mkdir -p "$STATE"
chmod 700 "$STATE"
build_log="${STATE}/build.log"
seeding="$(ckne_seeding_marker)"

previous_context="$(kubectl config current-context 2>/dev/null || true)"
build_pid=""
cleanup() {
  if [[ -n "$build_pid" ]]; then
    kill "$build_pid" 2>/dev/null || true
  fi
  # Creating a kind cluster switches the caller's current context.
  if [[ -n "$previous_context" ]] && ckne_context_ready "$previous_context"; then
    kubectl config use-context "$previous_context" >/dev/null
  fi
}
trap cleanup EXIT

echo "Building the desktop images (log: ${build_log})"
# Not through exam_compose: $! must be docker itself for cleanup to stop the build.
docker compose -f "${ROOT}/exam/compose.yaml" build >"$build_log" 2>&1 &
build_pid=$!

ready=true
for name in cluster1 cluster2; do
  exam_cluster_exists "$name" || ready=false
done
if [[ "$ready" == true && ! -e "$seeding" ]]; then
  echo "Clusters already exist; keeping their state"
  for name in cluster1 cluster2; do
    kubectl --context "$name" wait --for=condition=Ready nodes --all --timeout=120s >/dev/null
    ckne_apply_crds "$name"
  done
  # Rewrites the evidence files only; does not touch the clusters.
  node --experimental-strip-types "${ROOT}/src/lib/exam/local/materialize.ts" >/dev/null
else
  # local-seed.sh removes the marker once both clusters are seeded.
  touch "$seeding"
  echo "Creating and seeding the clusters. Lab state in an existing cluster is reset too."
  bash "${ROOT}/scripts/local-up.sh" --provider kind
fi

build_status=0
wait "$build_pid" || build_status=$?
build_pid=""
if [[ "$build_status" -ne 0 ]]; then
  tail -n 40 "$build_log" >&2
  echo "building the desktop images failed; full log: ${build_log}" >&2
  exit 1
fi

if [[ ! -s "${STATE}/vnc-password" || ! -s "${STATE}/ssh/host_ed25519" ]]; then
  exam_new_secrets
fi
exam_write_kubeconfig
exam_start

echo
echo "The exam desktop is ready."
echo "Next: run npm run dev, open http://localhost:8080 and choose Exam desktop."
