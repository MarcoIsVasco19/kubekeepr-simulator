#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/local-common.sh"
ckne_parse_provider "$@"
ROOT="$(ckne_root)"

ckne_need kubectl

start_kind() {
  local name="$1"
  ckne_need kind
  ckne_need docker
  if ckne_context_ready "$name"; then
    echo "context ${name} already exists"
    return
  fi
  if ckne_context_ready "kind-${name}"; then
    kubectl config rename-context "kind-${name}" "$name"
    return
  fi
  kind create cluster --name "$name" --config "${ROOT}/local/kind/${name}.yaml"
  kubectl config rename-context "kind-${name}" "$name"
}

start_minikube() {
  local name="$1"
  ckne_need minikube
  if ckne_context_ready "$name"; then
    echo "context ${name} already exists"
    return
  fi
  local extra=()
  [[ -n "${CKNE_MINIKUBE_CPUS:-}" ]] && extra+=(--cpus="${CKNE_MINIKUBE_CPUS}")
  [[ -n "${CKNE_MINIKUBE_MEMORY:-}" ]] && extra+=(--memory="${CKNE_MINIKUBE_MEMORY}")
  # macOS bash 3.2 treats an empty array as unset under set -u.
  minikube start --profile="$name" --nodes=3 --driver="${CKNE_MINIKUBE_DRIVER:-docker}" ${extra[@]+"${extra[@]}"}
}

for name in cluster1 cluster2; do
  if [[ "$CKNE_PROVIDER" == "kind" ]]; then
    start_kind "$name"
  else
    start_minikube "$name"
  fi
  kubectl --context "$name" wait --for=condition=Ready nodes --all --timeout=240s
done

bash "${ROOT}/scripts/local-seed.sh"
