#!/usr/bin/env bash
# Missing context must fail with a clear error. A missing CRD must not abort the
# grade: cluster2 may lack some CRDs, and the affected tasks simply score 0.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

grade_capture() {
  local out status
  set +e
  out="$(npm run grade 2>&1)"
  status=$?
  set -e
  printf '%s\n' "$out"
  return "$status"
}

echo "== missing context =="
kubectl config rename-context cluster1 cluster1-e2e-hidden
set +e
missing_ctx="$(grade_capture)"
missing_ctx_status=$?
set -e
kubectl config rename-context cluster1-e2e-hidden cluster1
echo "$missing_ctx"
if [[ "$missing_ctx_status" -eq 0 ]]; then
  echo "expected grade to fail when context cluster1 is missing" >&2
  exit 1
fi
grep -q "missing context cluster1" <<<"$missing_ctx" || {
  echo "missing context did not produce a clear error" >&2
  exit 1
}

echo "== missing CRD is tolerated =="
kubectl --context cluster1 delete crd ciliumnodes.cilium.io --wait=true
set +e
missing_crd="$(grade_capture)"
missing_crd_status=$?
set -e
echo "$missing_crd"
# Restore CRDs and seed so later steps still have a usable lab if this script is reused.
bash scripts/local-seed.sh "$@"
if [[ "$missing_crd_status" -eq 2 ]]; then
  echo "missing CRD aborted the cluster read; grading should treat absent resources as empty" >&2
  exit 1
fi
grep -q "Score " <<<"$missing_crd" || {
  echo "missing CRD did not produce a grade report" >&2
  exit 1
}
grep -q "Cilium pod CIDR" <<<"$missing_crd" || {
  echo "missing CiliumNode CRD did not leave the pod CIDR checks visible" >&2
  exit 1
}

echo "failure-path checks ok"
