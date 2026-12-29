#!/usr/bin/env bash
# Full local-cluster E2E: seed 0 → solve 100 → parity → reset 0 → failure paths.
# Provider flags match local-up: --provider kind|minikube
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
mkdir -p artifacts/e2e

PROVIDER_ARGS=("$@")

echo "== node labels =="
bash scripts/e2e-nodes.sh

echo "== fresh seed is 0/100 =="
node --experimental-strip-types scripts/e2e-grade.ts --score 0 --all-fail --out artifacts/e2e/grade-seed.txt

echo "== apply official solutions =="
node --experimental-strip-types scripts/apply-solutions.ts

echo "== solved cluster is 100/100 =="
node --experimental-strip-types scripts/e2e-grade.ts --score 100 --out artifacts/e2e/grade-solved.txt

echo "== pod CIDR lives on CiliumNode =="
cidr="$(kubectl --context cluster1 get ciliumnode node2 -o jsonpath='{.spec.ipam.podCIDRs[0]}')"
if [[ "$cidr" != "10.244.2.0/24" ]]; then
  echo "CiliumNode node2 podCIDR is '${cidr}', expected 10.244.2.0/24" >&2
  exit 1
fi
node_cidr="$(kubectl --context cluster1 get nodes -l ckne.lab/node=node2 -o jsonpath='{.items[0].spec.podCIDR}')"
echo "Node.spec.podCIDR on node2 is ${node_cidr:-<empty>} (left unchanged; task patches CiliumNode)"

echo "== simulator / live parity =="
node --experimental-strip-types scripts/e2e-parity.ts --out artifacts/e2e/parity.json

if [[ "${E2E_SKIP_RESET:-}" != "1" ]]; then
  echo "== reset returns to 0/100 =="
  npm run local:seed -- "${PROVIDER_ARGS[@]}"
  node --experimental-strip-types scripts/e2e-grade.ts --score 0 --all-fail --out artifacts/e2e/grade-reset.txt
fi

if [[ "${E2E_SKIP_FAILURES:-}" != "1" ]]; then
  echo "== failure paths =="
  bash scripts/e2e-failures.sh "${PROVIDER_ARGS[@]}"
fi

echo "local cluster e2e ok"
