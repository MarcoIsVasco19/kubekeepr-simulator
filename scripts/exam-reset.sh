#!/usr/bin/env bash
# Start over: reseed the clusters and recreate the containers with new secrets.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/exam-common.sh"
if [[ $# -gt 0 ]]; then
  echo "usage: exam-reset.sh" >&2
  exit 2
fi
exam_preflight

for name in cluster1 cluster2; do
  if ! exam_cluster_exists "$name"; then
    echo "kind cluster ${name} is missing. Run npm run exam:up first." >&2
    exit 1
  fi
done

mkdir -p "$STATE"
bash "${ROOT}/scripts/local-seed.sh" --provider kind

exam_new_secrets
exam_write_kubeconfig
exam_start
echo "The exam desktop is reset. Reload the exam page to reconnect."
