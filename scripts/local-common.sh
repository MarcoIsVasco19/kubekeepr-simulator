#!/usr/bin/env bash
# Shared helpers for the local CKNE clusters. Source this from the other local-*.sh scripts.

ckne_root() {
  cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd
}

ckne_parse_provider() {
  CKNE_PROVIDER="${CKNE_PROVIDER:-kind}"
  local i=0
  local args=("$@")
  while [[ $i -lt ${#args[@]} ]]; do
    local arg="${args[$i]}"
    case "$arg" in
      --provider)
        i=$((i + 1))
        CKNE_PROVIDER="${args[$i]:?--provider needs kind or minikube}"
        ;;
      --provider=*)
        CKNE_PROVIDER="${arg#*=}"
        ;;
      *)
        echo "unknown argument: $arg" >&2
        return 2
        ;;
    esac
    i=$((i + 1))
  done
  case "$CKNE_PROVIDER" in
    kind|minikube) ;;
    *)
      echo "provider must be kind or minikube (got ${CKNE_PROVIDER})" >&2
      return 2
      ;;
  esac
}

ckne_need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "missing required command: $1" >&2
    return 1
  fi
}

ckne_context_ready() {
  local ctx="$1"
  local contexts
  # grep -q closes the pipe early. With pipefail, kubectl can then exit 141
  # and an existing context looks missing.
  contexts="$(kubectl config get-contexts -o name 2>/dev/null || true)"
  grep -qx "$ctx" <<<"$contexts"
}

# Label nodes node1, node2, node3 in sorted name order. node2 is the egress node.
ckne_label_nodes() {
  local ctx="$1"
  local names
  names="$(kubectl --context "$ctx" get nodes -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}' | LC_ALL=C sort)"
  local i=1
  local name
  while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    local node_alias="node${i}"
    local role="worker"
    if [[ "$node_alias" == "node2" ]]; then
      role="egress"
    fi
    kubectl --context "$ctx" label node "$name" \
      "ckne.lab/node=${node_alias}" \
      "role=${role}" \
      --overwrite >/dev/null
    i=$((i + 1))
  done <<<"$names"
  if [[ "$i" -lt 4 ]]; then
    echo "context ${ctx} has fewer than 3 nodes; tasks expect node1, node2, and node3" >&2
    return 1
  fi
}

CKNE_CRDS=(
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

# Install the lab's CRDs on context $1. Safe on a cluster that already has them.
ckne_apply_crds() {
  local ctx="$1"
  local pools="inferencepools.inference.networking.k8s.io"
  local stored crd
  # Labs created before task 10 moved to v1 store InferencePool as v1alpha2, and
  # Kubernetes refuses to drop a stored version. Recreating the CRD deletes the
  # old pools, which task 10 no longer accepts.
  stored="$(kubectl --context "$ctx" get crd "$pools" --ignore-not-found -o jsonpath='{.status.storedVersions[*]}')"
  if [[ " $stored " == *" v1alpha2 "* ]]; then
    echo "${ctx}: replacing the v1alpha2 InferencePool CRD with v1; task 10 has to be solved again"
    kubectl --context "$ctx" delete crd "$pools" --wait=true >/dev/null
  fi
  kubectl --context "$ctx" apply --server-side --force-conflicts -f "$(ckne_root)/local/crds/ckne.yaml" >/dev/null
  for crd in "${CKNE_CRDS[@]}"; do
    kubectl --context "$ctx" wait --for=condition=Established "crd/${crd}" --timeout=90s >/dev/null
  done
}

# Present while the lab is being created or seeded. exam-up.sh reseeds when it
# finds one, so an interrupted run is never taken for a finished lab. It lives
# outside local/exam because exam:down deletes that folder.
ckne_seeding_marker() {
  mkdir -p "$(ckne_root)/local/workspace"
  echo "$(ckne_root)/local/workspace/.seeding"
}
