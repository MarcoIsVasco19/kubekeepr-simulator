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

for ctx in cluster1 cluster2; do
  if ! ckne_context_ready "$ctx"; then
    echo "context ${ctx} is missing. Run npm run local:up first." >&2
    exit 1
  fi
  kubectl --context "$ctx" apply --server-side --force-conflicts -f "${ROOT}/local/crds/ckne.yaml" >/dev/null
  for crd in "${CRDS[@]}"; do
    kubectl --context "$ctx" wait --for=condition=Established "crd/${crd}" --timeout=90s >/dev/null
  done

  while IFS= read -r ns; do
    [[ -z "$ns" ]] && continue
    kubectl --context "$ctx" delete namespace "$ns" --ignore-not-found --wait=true >/dev/null
  done < <(node --experimental-strip-types "${ROOT}/src/lib/exam/local/emit-seed.ts" "$ctx" --namespaces)

  reset_cluster_scoped "$ctx"
  ckne_label_nodes "$ctx"
  node --experimental-strip-types "${ROOT}/src/lib/exam/local/emit-seed.ts" "$ctx" \
    | kubectl --context "$ctx" apply --server-side --force-conflicts -f - >/dev/null
  echo "seeded ${ctx}"
done

echo "Evidence files: ${ROOT}/local/workspace/opt/course"
