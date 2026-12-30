#!/usr/bin/env bash
# Install the CKNE CRDs, label nodes, and apply the broken lab state.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/local-common.sh"
ckne_parse_provider "$@"
ROOT="$(ckne_root)"

ckne_need kubectl
ckne_need node

node --experimental-strip-types "${ROOT}/src/lib/exam/local/materialize.ts"

CRDS=(
  ippools.crd.projectcalico.org
  network-attachment-definitions.k8s.cni.cncf.io
  ciliumnodes.cilium.io
  ciliumbgpclusterconfigs.cilium.io
  ciliumloadbalancerippools.cilium.io
  ciliumegressgatewaypolicies.cilium.io
  ciliumnetworkpolicies.cilium.io
  gatewayclasses.gateway.networking.k8s.io
  gateways.gateway.networking.k8s.io
  httproutes.gateway.networking.k8s.io
  inferencepools.inference.networking.k8s.io
  peerauthentications.security.istio.io
  authorizationpolicies.security.istio.io
  serviceexports.multicluster.x-k8s.io
)

reset_cluster_scoped() {
  local ctx="$1"
  local resource
  for resource in \
    ciliumbgpclusterconfigs.cilium.io \
    ciliumloadbalancerippools.cilium.io \
    ciliumegressgatewaypolicies.cilium.io
  do
    kubectl --context "$ctx" delete "$resource" --all --ignore-not-found >/dev/null
  done
  kubectl --context "$ctx" -n kube-system delete service hubble-metrics --ignore-not-found >/dev/null
}

seed_cluster() {
  local ctx="$1"
  local crd
  kubectl --context "$ctx" apply --server-side --force-conflicts -f "${ROOT}/local/crds/ckne.yaml" >/dev/null
  for crd in "${CRDS[@]}"; do
    kubectl --context "$ctx" wait --for=condition=Established "crd/${crd}" --timeout=90s >/dev/null
  done

  local namespaces
  namespaces="$(node --experimental-strip-types "${ROOT}/src/lib/exam/local/emit-seed.ts" "$ctx" --namespaces)"
  if [[ -n "$namespaces" ]]; then
    # One call, so the namespaces terminate side by side instead of one by one.
    # shellcheck disable=SC2086
    kubectl --context "$ctx" delete namespace $namespaces --ignore-not-found --wait=true >/dev/null
  fi

  reset_cluster_scoped "$ctx"
  ckne_label_nodes "$ctx"
  node --experimental-strip-types "${ROOT}/src/lib/exam/local/emit-seed.ts" "$ctx" \
    | kubectl --context "$ctx" apply --server-side --force-conflicts -f - >/dev/null
  echo "seeded ${ctx}"
}

for ctx in cluster1 cluster2; do
  if ! ckne_context_ready "$ctx"; then
    echo "context ${ctx} is missing. Run npm run local:up first." >&2
    exit 1
  fi
done

marker="$(ckne_seeding_marker)"
touch "$marker"

# Without job control bash starts background jobs with Ctrl-C ignored, and an
# orphaned seeder would delete namespaces under the next run. With it, each job
# leads its own process group, which the trap can stop as a whole.
first="" second=""
stop_seeding() {
  local job
  for job in $first $second; do
    kill -TERM -- "-${job}" 2>/dev/null || true
  done
  wait
  echo "seeding interrupted; run it again to finish" >&2
  exit 130
}
trap stop_seeding INT TERM
set -m

# Called as plain background jobs: set -e is ignored inside a function used in `if` or `||`.
seed_cluster cluster1 &
first=$!
seed_cluster cluster2 &
second=$!
failed=0
wait "$first" || failed=1
wait "$second" || failed=1
if [[ "$failed" -ne 0 ]]; then
  echo "seeding failed; see the errors above" >&2
  exit 1
fi
rm -f "$marker"

echo "Evidence files: ${ROOT}/local/workspace/opt/course"
